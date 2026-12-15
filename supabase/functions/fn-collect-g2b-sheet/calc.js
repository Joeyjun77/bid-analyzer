// G2B 양식 자동 수집 — 계산 순수 모듈. Deno(edge function)와 node --test 양쪽에서 import 한다(외부 의존 없음).
// 스펙: docs/superpowers/specs/2026-10-23-g2b-auto-collect-design.md §4

const n = (v) => { const x = Number(v); return Number.isFinite(x) ? x : 0; };

// A값 = 아래 항목 합. 확인 표본 2건(2026-10-23). 환경보전비·하도급대금지급보증수수료는 합에 넣지 않고 대조용으로만 보존 — 포함 여부는 엑셀 대조로 확정.
const A_KEYS = ["npnInsrprm", "mrfnHealthInsrprm", "rtrfundNon", "odsnLngtrmrcprInsrprm", "sftyMngcst", "sftyChckMngcst"];
const KEEP_KEYS = [...A_KEYS, "qltyMngcst", "envCnsrvcst", "scontrctPayprcePayGrntyFee"];

export function sumAValue(item) {
  const it = item || {};
  const items = Object.fromEntries(KEEP_KEYS.map((k) => [k, n(it[k])]));
  const aApplies = it.bidPrceCalclAYn !== "N";
  if (!aApplies) return { av: 0, aApplies, items };
  const av = A_KEYS.reduce((s, k) => s + items[k], 0) + (it.qltyMngcstAObjYn === "Y" ? items.qltyMngcst : 0);
  return { av, aApplies, items };
}

const pos = (v) => v != null && Number.isFinite(Number(v)) && Number(v) > 0;
// 사정률은 소수 4자리 절사(엑셀 실측: 100.57399 → 100.5739). 1e-7은 부동소수 오차로 정확한 값이 한 칸 내려가는 것을 막는다.
const trunc4 = (x) => Math.floor(x * 1e4 + 1e-7) / 1e4;

// 하한가는 올림(엑셀 2건 실측: 209,453,416.98 → 209,453,417). 부동소수 오차로 정수가 올라가지 않게 1e-6 뺀다.
export function computeSheet({ ba, av, xp, fr, bp }) {
  const missing = [];
  if (!pos(ba)) missing.push("ba");
  if (av == null || !Number.isFinite(Number(av))) missing.push("av");
  if (!pos(xp)) missing.push("xp");
  if (!pos(fr)) missing.push("fr");
  if (!pos(bp)) missing.push("bp");
  const has = (k) => !missing.includes(k);
  const A = Number(av), F = Number(fr) / 100;
  const ar1 = has("ba") && has("xp") ? trunc4(Number(xp) / Number(ba) * 100) : null;
  const floor_price = has("av") && has("xp") && has("fr") ? Math.ceil(A + (Number(xp) - A) * F - 1e-6) : null;
  const br1 = has("ba") && has("av") && has("fr") && has("bp") ? trunc4((A + (Number(bp) - A) / F) / Number(ba) * 100) : null;
  return { ar1, br1, floor_price, missing };
}

// 개찰결과 opengCorpInfo = '업체^사업자번호^대표^투찰금액^투찰률'. 기존 적재(upsert_bid_record)는 투찰금액을 버려 API 행 bp가 비어 있다.
export function parseOpengCorpInfo(s) {
  const p = s ? String(s).split("^") : [];
  const num = (v) => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
  return { co: p[0] || null, co_no: p[1] || null, bp: p.length >= 4 ? num(p[3]) : null, rate: p.length >= 5 ? num(p[4]) : null };
}

// 상태 전이. 포기 = 3회 시도, 또는 개찰 14일이 지난 공고의 재료 부족(유찰 등 — 기다려도 안 온다). API 오류는 횟수까지 재시도.
const MAX_ATTEMPTS = 3, STALE_DAYS = 14;
export function sheetStatus({ missing, attempts, od, today }) {
  if (!missing || !missing.length) return "complete";
  if (attempts >= MAX_ATTEMPTS) return "gave_up";
  const stale = od && Date.parse(od) + STALE_DAYS * 86400000 < Date.parse(today);
  return stale && !missing.includes("api_error") ? "gave_up" : "pending";
}

// 처리 순서: 새 공고(attempts 0) 먼저, 재시도 행은 withRetry일 때만 뒤에(하루 한 번 07:05 실행).
// 후보는 개찰일 오래된 순이라 재시도 행이 앞에 몰려, 느린 날·150회 실행이 재시도만 하다 끝나던 문제(2026-12-15). 묶음 안 순서는 유지.
export function orderCandidates(cands, withRetry) {
  const isRetry = (c) => Number(c.attempts) > 0;
  return [...cands.filter((c) => !isRetry(c)), ...(withRetry ? cands.filter(isRetry) : [])];
}

// 같은 공고의 여러 차수 중 요청 차수, 없으면 최대 차수(정정공고 값이 섞이지 않게)
export function pickOrd(items, ord) {
  if (!items || !items.length) return null;
  return items.find((it) => it.bidNtceOrd === ord) ?? [...items].sort((a, b) => String(b.bidNtceOrd).localeCompare(String(a.bidNtceOrd)))[0];
}

// 업종: 공고 필드에 '전기공사'가 있으면 전기. 값이 하나라도 있는데 없으면 아님. 전부 비면 모름(null) — 공고명 추정은 하지 않는다.
export function classifyTrade({ cat, mainCnsttyNm, licenseNames } = {}) {
  const fields = [["cat", cat], ["mainCnsttyNm", mainCnsttyNm], ["licenseNames", (licenseNames || []).join(",")]];
  const filled = fields.filter(([, v]) => v != null && String(v).trim() !== "");
  const hit = filled.find(([, v]) => /전기공사/.test(String(v)));
  if (hit) return { elec: true, source: hit[0] };
  return filled.length ? { elec: false, source: filled[0][0] } : { elec: null, source: null };
}
