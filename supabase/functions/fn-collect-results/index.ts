// fn-collect-results v5 (2026-12-01) — v4 + skip_open: 최종낙찰자(PASS B)만 따로 돌릴 수 있게 한다.
//   이유: 두 PASS를 한 번에 돌리면 110~148초가 걸려 150초 한도에 걸린다(11/26·11/28 KST 546, PASS B 7쪽에서 종료).
//   cron을 PASS A(06:00, skip_final)·PASS B(06:05, skip_open) 두 개로 나눈다 — m95.
//   소스는 v4까지 배포본에만 있었다. 공용 모듈은 fn-collect-g2b-sheet/_shared를 같이 쓴다(내용 동일).
// 2단계 수집:
//   PASS A: getOpengResultListInfoCnstwk (개찰결과 목록) -> bid_records insert (기본)
//   PASS B: getScsbidListSttusCnstwk    (최종낙찰자 리스트)   -> bid_records update (낙찰사/금액/낙찰률 보강)
// 두 API 모두 날짜범위 기반(inqryDiv=1).

import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { buildUrl, fetchG2B, kstNow, yyyymmddhhmm } from '../fn-collect-g2b-sheet/_shared/g2b.ts';
import { getApiKey, incrementApiCall, upsertBidRecord, logApiIngestion } from '../fn-collect-g2b-sheet/_shared/db.ts';

const SERVICE = 'ScsbidInfoService';
const KEY_NAME = 'prod_scsbid_info';
const OP_OPENG = 'getOpengResultListInfoCnstwk';   // 개찰결과
const OP_FINAL = 'getScsbidListSttusCnstwk';       // 최종낙찰자

interface Body {
  days?: number; dry_run?: boolean;
  max_pages?: number; page_size?: number;
  skip_final?: boolean;  // 최종낙찰자(PASS B) 건너뛰기
  skip_open?: boolean;   // 개찰결과(PASS A) 건너뛰기
}

Deno.serve(async (req: Request) => {
  const started = Date.now();
  if (req.method !== 'POST' && req.method !== 'GET') return json({ ok: false, error: 'method not allowed' }, 405);
  let body: Body = {};
  if (req.method === 'POST') { try { body = (await req.json()) as Body; } catch { body = {}; } }
  const days = Math.max(Number(body.days ?? 3), 1);
  const dryRun = Boolean(body.dry_run);
  const pageSize = Math.min(Math.max(Number(body.page_size ?? 100), 1), 100);
  const maxPages = Math.min(Math.max(Number(body.max_pages ?? 10), 1), 30);
  const skipFinal = Boolean(body.skip_final);
  const skipOpen = Boolean(body.skip_open);

  const now = kstNow();
  const from = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
  const inqryBgnDt = yyyymmddhhmm(new Date(from.getFullYear(), from.getMonth(), from.getDate(), 0, 0));
  const inqryEndDt = yyyymmddhhmm(new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59));

  let key: Awaited<ReturnType<typeof getApiKey>>;
  try { key = await getApiKey(KEY_NAME); }
  catch (e) { return json({ ok: false, stage: 'key', error: String(e) }, 500); }

  if (!dryRun && key.calls_today >= key.daily_limit)
    return json({ ok: false, stage: 'rate_limit', error: `daily limit ${key.calls_today}/${key.daily_limit}` }, 429);

  const stats = {
    opengResults: { pages: 0, received: 0, saved: 0, totalCount: 0, errors: [] as string[] },
    finalResults: { pages: 0, received: 0, updated: 0, totalCount: 0, errors: [] as string[] },
  };

  // =========================================================================
  // PASS A: 개찰결과 목록 (getOpengResultListInfoCnstwk)
  // =========================================================================
  if (!skipOpen) {
    try {
      for (let page = 1; page <= maxPages; page++) {
        const url = buildUrl(SERVICE, OP_OPENG, key.decrypted_secret, {
          inqryDiv: 1, inqryBgnDt, inqryEndDt, pageNo: page, numOfRows: pageSize,
        });
        const t0 = Date.now();
        const resp = await fetchG2B(url);
        const dur = Date.now() - t0;
        if (!dryRun) await incrementApiCall(KEY_NAME, 1).catch(() => 0);

        if (!resp.ok) {
          const errStr = `opengList p${page} [${resp.status}] rc=${resp.resultCode ?? ''} msg=${resp.resultMsg ?? ''} ${resp.error ?? ''}`;
          stats.opengResults.errors.push(errStr);
          await logApiIngestion({
            operation: OP_OPENG, service: SERVICE,
            params: { inqryBgnDt, inqryEndDt, pageNo: page, numOfRows: pageSize },
            page_no: page, rows_requested: pageSize, rows_received: resp.items.length,
            total_count: resp.totalCount ?? null, rows_saved: 0, status: 'error',
            result_code: resp.resultCode ?? null, result_msg: resp.resultMsg ?? null,
            error_detail: errStr, duration_ms: dur,
          }).catch(() => {});
          break;
        }

        stats.opengResults.totalCount = resp.totalCount || stats.opengResults.totalCount;
        stats.opengResults.pages++;
        stats.opengResults.received += resp.items.length;

        let saved = 0;
        if (!dryRun) {
          for (const it of resp.items) {
            try {
              const res = await upsertBidRecord(it as Record<string, unknown>);
              if (Array.isArray(res) && res[0]) saved++;
            } catch (e) { stats.opengResults.errors.push(`upsert: ${(e as Error).message}`); }
          }
          stats.opengResults.saved += saved;
        }

        await logApiIngestion({
          operation: OP_OPENG, service: SERVICE,
          params: { inqryBgnDt, inqryEndDt, pageNo: page, numOfRows: pageSize },
          page_no: page, rows_requested: pageSize, rows_received: resp.items.length,
          total_count: resp.totalCount ?? null, rows_saved: saved,
          status: stats.opengResults.errors.length ? 'partial' : 'ok',
          result_code: resp.resultCode ?? null, result_msg: resp.resultMsg ?? null,
          error_detail: null, duration_ms: dur,
        }).catch(() => {});

        if (resp.items.length < pageSize) break;
        if (page * pageSize >= stats.opengResults.totalCount && stats.opengResults.totalCount > 0) break;
      }
    } catch (e) { stats.opengResults.errors.push(`pass A: ${String(e)}`); }
  }

  // =========================================================================
  // PASS B: 최종낙찰자 리스트 (getScsbidListSttusCnstwk)
  // bid_records UPDATE 목적. upsert_bid_record가 COALESCE로 기존값 보강.
  // =========================================================================
  if (!skipFinal && !dryRun) {
    try {
      for (let page = 1; page <= maxPages; page++) {
        if (key.calls_today >= key.daily_limit) {
          stats.finalResults.errors.push(`rate limit reached at page ${page}`);
          break;
        }
        const url = buildUrl(SERVICE, OP_FINAL, key.decrypted_secret, {
          inqryDiv: 1, inqryBgnDt, inqryEndDt, pageNo: page, numOfRows: pageSize,
        });
        const t0 = Date.now();
        const resp = await fetchG2B(url);
        const dur = Date.now() - t0;
        await incrementApiCall(KEY_NAME, 1).catch(() => 0);

        if (!resp.ok) {
          const errStr = `finalList p${page} [${resp.status}] rc=${resp.resultCode ?? ''} msg=${resp.resultMsg ?? ''} ${resp.error ?? ''}`;
          stats.finalResults.errors.push(errStr);
          await logApiIngestion({
            operation: OP_FINAL, service: SERVICE,
            params: { inqryBgnDt, inqryEndDt, pageNo: page, numOfRows: pageSize },
            page_no: page, rows_requested: pageSize, rows_received: resp.items.length,
            total_count: resp.totalCount ?? null, rows_saved: 0, status: 'error',
            result_code: resp.resultCode ?? null, result_msg: resp.resultMsg ?? null,
            error_detail: errStr, duration_ms: dur,
          }).catch(() => {});
          break;
        }

        stats.finalResults.totalCount = resp.totalCount || stats.finalResults.totalCount;
        stats.finalResults.pages++;
        stats.finalResults.received += resp.items.length;

        let updated = 0;
        for (const it of resp.items) {
          try {
            const res = await upsertBidRecord(it as Record<string, unknown>);
            if (Array.isArray(res) && res[0]) updated++;
          } catch (e) { stats.finalResults.errors.push(`upd: ${(e as Error).message}`); }
        }
        stats.finalResults.updated += updated;

        await logApiIngestion({
          operation: OP_FINAL, service: SERVICE,
          params: { inqryBgnDt, inqryEndDt, pageNo: page, numOfRows: pageSize },
          page_no: page, rows_requested: pageSize, rows_received: resp.items.length,
          total_count: resp.totalCount ?? null, rows_saved: updated,
          status: stats.finalResults.errors.length ? 'partial' : 'ok',
          result_code: resp.resultCode ?? null, result_msg: resp.resultMsg ?? null,
          error_detail: null, duration_ms: dur,
        }).catch(() => {});

        if (resp.items.length < pageSize) break;
        if (page * pageSize >= stats.finalResults.totalCount && stats.finalResults.totalCount > 0) break;
      }
    } catch (e) { stats.finalResults.errors.push(`pass B: ${String(e)}`); }
  }

  return json({
    ok: stats.opengResults.errors.length === 0 && stats.finalResults.errors.length === 0,
    dry_run: dryRun,
    window: { from: inqryBgnDt, to: inqryEndDt, days },
    stats,
    duration_ms: Date.now() - started,
  });
});

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data, null, 2), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } });
}
