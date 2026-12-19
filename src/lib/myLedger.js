// 자사 투찰 대장 — 인포21C "나의투찰성향" 엑셀과 사용자 "기초자료" 시트를 같은 행 모양으로 읽는다.
// 표시·엑셀 이어 쓰기 전용. 예측 엔진·bid_records와 무관 (스펙 .scratch/my-bid-ledger/spec.md).

export const COMPANY = "태찬산업공사";

const HEAD = ["번호", "입찰공고번호", "공고명", "발주처", "업종", "개찰일", "예비기초금액", "A값", "예정가격", "순공사원가"];
const TAIL = ["(자사) 사정율", "사정율편차", "투찰율", "(자사) 입찰가/기초가", "(자사) 입찰금액", "1순위금액", "1순위금액차", "낙찰하한가", "낙찰하한금액차", "자사순위", "1순위업체", "1순위업체 사업자번호"];
// 인포21C 원본 25열
export const MYRES_HEADER = [...HEAD, "투찰하한율", "발주처사정율", ...TAIL, "1순위 사정율"];
// 사용자 파일 25열: K를 1등투찰율 수식으로 쓰고, 발주처사정율을 L(숫자)+M(괄호 뒤 글자)로 나눠 뒤 열이 한 칸 밀린다
export const SEED_HEADER = [...HEAD, "1등투찰율", "발주처사정율", "", ...TAIL];

const cellStr = v => (v == null ? "" : String(v).trim());
const headerOf = r => (r || []).map(cellStr);

// rows = sheet_to_json(header:1). 머리글은 0~1행만, 칸 값이 정확히 같은지로 본다.
// seed 머리글에도 "(자사) 입찰금액"이 있으므로 seed를 먼저 가린다.
export function ledgerFileKind(rows) {
  if (!Array.isArray(rows) || !rows.length) return null;
  const h0 = headerOf(rows[0]), h1 = headerOf(rows[1]);
  for (const h of [h0, h1]) {
    if (!h.includes("(자사) 입찰금액")) continue;
    return h.includes("1등투찰율") ? "seed" : "myres";
  }
  return h0[0] === "인포나의투찰성향목록" ? "myres" : null;
}

const num = v => {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const s = cellStr(v).replace(/,/g, "");
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
};
const int = v => { const n = num(v); return n == null ? null : Math.trunc(n); };
const txt = v => { const s = cellStr(v); return s === "" ? null : s; };

// "99.5347 (-0.4652)" → 99.5347
export function firstNum(text) {
  if (typeof text === "number") return Number.isFinite(text) ? text : null;
  const m = cellStr(text).replace(/,/g, "").match(/^-?\d+(?:\.\d+)?/);
  return m ? Number(m[0]) : null;
}

const odDate = od => {
  const m = cellStr(od).match(/^(\d\d)[-.](\d\d)[-.](\d\d)/);
  if (!m || +m[2] < 1 || +m[2] > 12 || +m[3] < 1 || +m[3] > 31) return null;
  return `20${m[1]}-${m[2]}-${m[3]}`;
};

function checkHeader(got, expect) {
  for (let i = 0; i < expect.length; i++) {
    if ((got[i] ?? "") !== expect[i]) throw new Error(`대장 파일 머리글이 다릅니다: ${i + 1}번째 열 '${got[i] ?? ""}' (기대 '${expect[i]}')`);
  }
}

export function parseLedgerRows(rows, kind) {
  const seed = kind === "seed";
  const hi = !seed && headerOf(rows[0])[0] === "인포나의투찰성향목록" ? 1 : 0;
  checkHeader(headerOf(rows[hi]), seed ? SEED_HEADER : MYRES_HEADER);
  const o = seed ? 1 : 0; // 발주처사정율 뒤 열부터 seed는 한 칸 밀린다
  const out = [];
  for (const r of rows.slice(hi + 1)) {
    const pn_no = txt(r?.[1]);
    if (!pn_no) continue;
    let ar1_text;
    if (seed) {
      if (typeof r[11] !== "number" || !Number.isFinite(r[11])) continue; // 머리글 반복·메모 행
      const rest = cellStr(r[12]);
      ar1_text = r[11].toFixed(4) + (rest ? " (" + rest : "");
    } else ar1_text = txt(r[11]);
    const od = txt(r[5]);
    out.push({
      pn_no, seq_no: seed ? int(r[0]) : null,
      pn: txt(r[2]), ag: txt(r[3]), cat: txt(r[4]), od, od_date: odDate(od),
      ba: num(r[6]), av: num(r[7]), xp: num(r[8]), raw_cost: num(r[9]),
      ar1_text,
      own_adj_text: txt(r[12 + o]), dev_text: txt(r[13 + o]), fr_text: txt(r[14 + o]), own_ratio_text: txt(r[15 + o]),
      own_bid: num(r[16 + o]), bp: num(r[17 + o]), bp_diff: num(r[18 + o]), floor_price: num(r[19 + o]), floor_diff: num(r[20 + o]),
      own_rank: int(r[21 + o]), co: txt(r[22 + o]), co_no: txt(r[23 + o]),
      win_adj_text: seed ? null : txt(r[24]),
      source: seed ? "seed_xlsx" : "myres",
    });
  }
  return out;
}

// 저장 전에 번호·중복을 정한다. existing = [{pn_no, seq_no, source}] (그 회사의 대장 전체)
// - 묶음 안에서 같은 공고가 겹치면 마지막 것만
// - 이미 있는 공고는 번호 유지(seed가 seed를 덮을 때만 파일 번호로)
// - seed는 myres로 들어온 행을 덮지 않는다
// - 새 myres 행은 개찰일 순으로 최대 번호 다음부터. 나라장터 공고만 번호를 받는다(엑셀에 들어가는 행과 번호가 같이 가도록)
export function planLedgerSave(incoming, existing) {
  const last = new Map();
  for (const r of incoming) last.set(r.pn_no, r);
  const dupes = incoming.length - last.size;
  const ex = new Map((existing || []).map(e => [e.pn_no, e]));
  let maxSeq = 0;
  for (const e of ex.values()) if (e.seq_no > maxSeq) maxSeq = e.seq_no;
  const toSave = [], fresh = [];
  let added = 0, updated = 0, skippedSeed = 0;
  for (const r of last.values()) {
    const e = ex.get(r.pn_no);
    if (r.source === "seed_xlsx") {
      if (e && e.source === "myres") { skippedSeed++; continue; }
      if (r.seq_no > maxSeq) maxSeq = r.seq_no;
      e ? updated++ : added++;
      toSave.push(r);
    } else if (e) { updated++; toSave.push({ ...r, seq_no: e.seq_no }); }
    else { added++; fresh.push(r); }
  }
  fresh.sort((a, b) => (a.od || "").localeCompare(b.od || "") || a.pn_no.localeCompare(b.pn_no));
  for (const r of fresh) toSave.push({ ...r, seq_no: isG2bNotice(r.pn_no) ? ++maxSeq : null });
  return { toSave, added, updated, dupes, skippedSeed };
}

// 사용자 파일에는 나라장터 공고만 들어간다(국방전자조달·한전 등 제외)
// 2024-12~2025-02 전환기 공고는 옛 번호에 끝자리만 세 자리다(20241240565-000) — 사용자 파일에 7건
export const isG2bNotice = pn => /^R\d{2}BK\d+-\d+$/.test(pn || "") || /^\d{11}-\d{2,3}$/.test(pn || "");
// 국방전자조달 공고(UMM1838-1, LPK0242-2) — 군부대 엑셀에는 이것만 들어간다(사용자 파일 3,265건 전부, 2026-12-16)
export const isD2bNotice = pn => /^[A-Z]{3}\d{4}-\d+$/.test(pn || "");

// 1등 투찰률 = ((1순위금액 − A값) / 투찰율% + A값) / 예비기초금액 × 100 — 사용자 엑셀 K열 수식과 같다.
// 순공사원가의 98%가 하한가보다 높은 공고는 그 선이 낙찰 하한이라 1순위금액 / (순공사원가 × 98%) × 100이다. 둘 중 높은 하한선이
// 적용되므로 작은 값이 맞다(인포21 값과 대조: 8,275건 중 일치 7,737 → 8,061건, 2026-12-19)
const floorRate = row => {
  const fr = firstNum(row.fr_text), av = row.av || 0;
  return row.ba > 0 && row.bp != null && fr > 0 ? ((row.bp - av) / (fr / 100) + av) / row.ba * 100 : null;
};
const costRate = row => (row.raw_cost > 0 ? row.bp / (row.raw_cost * 0.98) * 100 : Infinity);
export const isCostFloor = row => costRate(row) < (floorRate(row) ?? -Infinity);
export function firstPlaceRate(row) {
  const v = isCostFloor(row) ? costRate(row) : floorRate(row);
  return Number.isFinite(v) ? v : null;
}

export function filterLedger(rows, { g2bOnly = false, year = "", q = "", sort = "od_desc" } = {}) {
  const needle = q.trim().toLowerCase();
  const out = rows.filter(r =>
    (!g2bOnly || isG2bNotice(r.pn_no)) &&
    (!year || (r.od_date || "").slice(0, 4) === year) &&
    (!needle || [r.pn, r.pn_no, r.ag].some(v => (v || "").toLowerCase().includes(needle))));
  const desc = (a, b) => (a == null ? (b == null ? 0 : 1) : b == null ? -1 : a < b ? 1 : a > b ? -1 : 0); // 없는 값은 맨 뒤
  return out.sort(sort === "seq_desc"
    ? (a, b) => desc(a.seq_no, b.seq_no)
    : (a, b) => desc(a.od_date, b.od_date) || desc(a.od, b.od) || a.pn_no.localeCompare(b.pn_no));
}
