// 자사 투찰 대장 — 파서·저장 계획·거르기 (스펙 .scratch/my-bid-ledger/spec.md §3.1, §6.1~6.3)
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  MYRES_HEADER, SEED_HEADER, ledgerFileKind, parseLedgerRows, planLedgerSave,
  isG2bNotice, firstNum, firstPlaceRate, isCostFloor, filterLedger,
} from "../src/lib/myLedger.js";

const MY = ["인포나의투찰성향목록"];
const row = [1, "R26BK01875905-000", "벌원초 냉난방개선 전기공사(계속비)", "경기도교육청 경기도광주하남교육지원청", "전기", "26-12-11 13:00", 215507000, 11611510, 214504400, 181377018, "", "99.5347 (-0.4652)", "102.2112 (2.2112)", "-2.6765", "89.745", "92.2819", 198874128, 193700832, 5173296, 193697735, 5176393, 1782, "재원전기", "1340808465", "99.5363 (-0.4636)"];
const mk = (pn, od, over = {}) => { const r = [...row]; r[1] = pn; r[5] = od; for (const [i, v] of Object.entries(over)) r[i] = v; return r; };

test("머리글은 25열", () => { assert.equal(MYRES_HEADER.length, 25); assert.equal(SEED_HEADER.length, 25); assert.equal(SEED_HEADER[10], "1등투찰율"); assert.equal(SEED_HEADER[12], ""); });
test("myres 파일을 알아본다", () => assert.equal(ledgerFileKind([MY, MYRES_HEADER, row]), "myres"));
test("제목 줄이 없어도 알아본다", () => assert.equal(ledgerFileKind([MYRES_HEADER, row]), "myres"));
test("기초자료 양식을 알아본다", () => assert.equal(ledgerFileKind([SEED_HEADER]), "seed"));
test("입찰서류함·낙찰정보리스트·빈 파일은 대장이 아니다", () => {
  assert.equal(ledgerFileKind([["공고명", "공고번호", "기초금액", "추정가격", "A값"]]), null);
  assert.equal(ledgerFileKind([["번호", "공고명", "공고번호", "발주기관", "낙찰업체", "1순위금액", "예정가격"]]), null);
  assert.equal(ledgerFileKind([]), null);
  assert.equal(ledgerFileKind([["공고명"], [], ["공고번호"]]), null);
});

test("myres 한 행", () => {
  const [r] = parseLedgerRows([MY, MYRES_HEADER, row], "myres");
  assert.deepEqual([r.pn_no, r.od, r.od_date, r.ba, r.ar1_text, r.fr_text, r.own_rank, r.co, r.co_no, r.source, r.seq_no],
    ["R26BK01875905-000", "26-12-11 13:00", "2026-12-11", 215507000, "99.5347 (-0.4652)", "89.745", 1782, "재원전기", "1340808465", "myres", null]);
  assert.deepEqual([r.av, r.xp, r.raw_cost, r.own_bid, r.bp, r.bp_diff, r.floor_price, r.floor_diff, r.win_adj_text],
    [11611510, 214504400, 181377018, 198874128, 193700832, 5173296, 193697735, 5176393, "99.5363 (-0.4636)"]);
  assert.equal(firstPlaceRate(r).toFixed(4), "99.5364");
});
test("제목 줄 없는 myres도 같은 행을 낸다", () => {
  assert.deepEqual(parseLedgerRows([MYRES_HEADER, row], "myres"), parseLedgerRows([MY, MYRES_HEADER, row], "myres"));
});
test("seed 행은 L·M을 원문으로 합친다", () => {
  const s = [15409, "R26BK01875905-000", "벌원초", "교육청", "전기", "26-12-11 13:00", "215,507,000", 11611510, 214504400, "", 99.5364, 99.5347, "-0.4652)", "102.2112 (2.2112)", "-2.6765", "89.745", "92.2819", 198874128, 193700832, 5173296, 193697735, 5176393, 1782, "재원전기", "1340808465"];
  const junk = ["", "", "", "", "", ""];
  const noRate = [7, "R26BK00000000-000", "머리글 반복", "x", "전기", "개찰일", "", "", "", "", "", "발주처사정율", "", "", "", "", "", "", "", "", "", "", "", "", ""];
  const out = parseLedgerRows([SEED_HEADER, s, junk, noRate], "seed");
  assert.equal(out.length, 1);
  const r = out[0];
  assert.deepEqual([r.seq_no, r.ba, r.raw_cost, r.ar1_text, r.source, r.win_adj_text, r.od_date], [15409, 215507000, null, "99.5347 (-0.4652)", "seed_xlsx", null, "2026-12-11"]);
});
test("seed의 숫자 글자 칸은 글자로 둔다", () => {
  const s = [9340, "20170301234-00", "옛 행", "기관", "전기", "17.03.15 11:00", "301,372,000", "14,050,733", "302,367,325", "255,267,950", 100.2348, 100.2345, "0.2345)", "100.1465 (0.1465)", 0.088, 86.745, 87.8227, "265,307,440", "267,034,247", "-1,726,807", "267,034,127", "265,307,440", -192, "광성전기", 1098135727];
  const [r] = parseLedgerRows([SEED_HEADER, s], "seed");
  assert.deepEqual([r.fr_text, r.dev_text, r.own_ratio_text, r.co_no, r.av, r.bp_diff, r.own_rank, r.od_date], ["86.745", "0.088", "87.8227", "1098135727", 14050733, -1726807, -192, "2017-03-15"]);
});
test("머리글이 다르면 어느 열인지 알린다", () => {
  const bad = [...MYRES_HEADER]; bad[6] = "기초금액";
  assert.throws(() => parseLedgerRows([bad, row], "myres"), /7번째 열 '기초금액'/);
  assert.throws(() => parseLedgerRows([SEED_HEADER.slice(0, 20), []], "seed"), /머리글이 다릅니다/);
});
test("음수 순위·빈 A값·이상한 개찰일", () => {
  const [r] = parseLedgerRows([MYRES_HEADER, mk("R26BK00000001-000", "개찰일", { 7: "", 21: -1761 })], "myres");
  assert.deepEqual([r.own_rank, r.av, r.od_date], [-1761, null, null]);
  assert.ok(Number.isFinite(firstPlaceRate(r)));
});
test("공고번호 없는 행은 버린다", () => assert.equal(parseLedgerRows([MYRES_HEADER, mk("", "26-12-01 11:00"), row], "myres").length, 1));

test("나라장터 공고번호", () => {
  for (const [pn, ok] of [["R26BK01875905-000", true], ["20230809206-00", true], ["20241240565-000", true], ["UMM1646-1", false], ["LMH0269-1", false], ["E142600022-1", false], ["", false], [null, false]]) assert.equal(isG2bNotice(pn), ok, String(pn));
});
test("firstNum", () => {
  assert.deepEqual([firstNum("99.5347 (-0.4652)"), firstNum("-2.6765"), firstNum(89.745), firstNum("1,112.0144 (1,012.0144)"), firstNum(""), firstNum(null), firstNum("None (None)")], [99.5347, -2.6765, 89.745, 1112.0144, null, null, null]);
});
test("firstPlaceRate는 재료가 없으면 null", () => {
  const [r] = parseLedgerRows([MYRES_HEADER, row], "myres");
  assert.equal(firstPlaceRate({ ...r, ba: 0 }), null);
  assert.equal(firstPlaceRate({ ...r, bp: null }), null);
  assert.equal(firstPlaceRate({ ...r, fr_text: null }), null);
});

// 순공사원가의 98%가 하한가보다 높은 공고는 그 선이 낙찰 하한이다. 인포21이 준 값: R26BK01876152-000 → 99.1712, UMM1790-1 → 99.8484 (2026-12-19)
test("1등투찰율: 순공사원가 98% 선이 하한가보다 높으면 그 선으로 계산한다", () => {
  const [r] = parseLedgerRows([MYRES_HEADER, row], "myres");
  const high = { ...r, raw_cost: 200000000, bp: 195000000 };
  assert.equal(isCostFloor(high), true);
  assert.equal(firstPlaceRate(high).toFixed(4), (195000000 / (200000000 * 0.98) * 100).toFixed(4));
  assert.equal(isCostFloor(r), false); // 순공사원가가 작으면 하한율 계산 그대로
  for (const raw_cost of [null, 0]) { assert.equal(isCostFloor({ ...high, raw_cost }), false); assert.ok(firstPlaceRate({ ...high, raw_cost }) > 100); }
});

test("같은 파일을 두 번 올려도 번호가 그대로다", () => {
  const a = parseLedgerRows([MY, MYRES_HEADER, row], "myres");
  const p1 = planLedgerSave(a, [{ pn_no: "X", seq_no: 15409, source: "seed_xlsx" }]);
  assert.deepEqual([p1.toSave[0].seq_no, p1.added, p1.updated], [15410, 1, 0]);
  const p2 = planLedgerSave(a, [{ pn_no: "X", seq_no: 15409, source: "seed_xlsx" }, { pn_no: a[0].pn_no, seq_no: 15410, source: "myres" }]);
  assert.deepEqual([p2.toSave[0].seq_no, p2.added, p2.updated, p2.toSave.length], [15410, 0, 1, 1]);
});
test("새 행 번호는 개찰일 순", () => {
  const a = parseLedgerRows([MYRES_HEADER, mk("R26BK00000010-000", "26-12-10 11:00"), mk("R26BK00000008-000", "26-12-08 11:00")], "myres");
  const p = planLedgerSave(a, [{ pn_no: "X", seq_no: 100, source: "seed_xlsx" }]);
  const seq = Object.fromEntries(p.toSave.map(r => [r.pn_no, r.seq_no]));
  assert.deepEqual(seq, { "R26BK00000008-000": 101, "R26BK00000010-000": 102 });
});
test("나라장터가 아닌 새 행은 번호를 받지 않는다 — 번호는 엑셀(나라장터만)과 같이 간다", () => {
  const a = parseLedgerRows([MYRES_HEADER, mk("UMM1646-1", "26-12-08 10:00"), mk("R26BK00000010-000", "26-12-10 11:00"), mk("LMH0269-1", "26-12-09 10:00"), mk("R26BK00000008-000", "26-12-08 11:00")], "myres");
  const p = planLedgerSave(a, [{ pn_no: "X", seq_no: 100, source: "seed_xlsx" }]);
  const seq = Object.fromEntries(p.toSave.map(r => [r.pn_no, r.seq_no]));
  assert.deepEqual(seq, { "UMM1646-1": null, "LMH0269-1": null, "R26BK00000008-000": 101, "R26BK00000010-000": 102 });
  assert.equal(p.added, 4);
});
test("빈 대장에 처음 올리면 1번부터", () => {
  const p = planLedgerSave(parseLedgerRows([MYRES_HEADER, row], "myres"), []);
  assert.equal(p.toSave[0].seq_no, 1);
});
test("seed는 myres 행을 덮지 않고, seed 행은 자기 번호를 쓴다", () => {
  const s = (seq, pn) => [seq, pn, "n", "a", "전기", "26-12-11 13:00", 1000, 0, 1000, "", 100, 100.1, "0.1)", "", "", "89.745", "", 900, 900, 0, 890, 10, 5, "c", "1"];
  const seed = parseLedgerRows([SEED_HEADER, s(7, "R26BK00000001-000"), s(8, "R26BK00000002-000")], "seed");
  const p = planLedgerSave(seed, [{ pn_no: "R26BK00000001-000", seq_no: 99, source: "myres" }]);
  assert.deepEqual([p.skippedSeed, p.added, p.toSave.length, p.toSave[0].pn_no, p.toSave[0].seq_no], [1, 1, 1, "R26BK00000002-000", 8]);
});
test("myres가 seed 행을 갱신할 때 번호를 지킨다", () => {
  const a = parseLedgerRows([MYRES_HEADER, row], "myres");
  const p = planLedgerSave(a, [{ pn_no: a[0].pn_no, seq_no: 15409, source: "seed_xlsx" }]);
  assert.deepEqual([p.toSave[0].seq_no, p.toSave[0].source, p.updated], [15409, "myres", 1]);
});
test("묶음 안 중복은 마지막만", () => {
  const a = parseLedgerRows([MYRES_HEADER, mk("R26BK00000001-000", "26-12-01 11:00", { 22: "먼저" }), mk("R26BK00000001-000", "26-12-01 11:00", { 22: "나중" })], "myres");
  const p = planLedgerSave(a, []);
  assert.deepEqual([p.dupes, p.toSave.length, p.toSave[0].co], [1, 1, "나중"]);
});

test("filterLedger: 나라장터만·연도·검색·정렬", () => {
  const rows = parseLedgerRows([MYRES_HEADER,
    mk("R26BK00000001-000", "26-12-01 11:00", { 2: "가 공사", 3: "고양시" }),
    mk("UMM1646-1", "26-12-10 11:00", { 2: "나 공사", 3: "국군재정관리단" }),
    mk("R25BK00000002-000", "25-03-02 11:00", { 2: "다 공사", 3: "고양시" }),
    mk("R26BK00000003-000", "개찰일", { 2: "라 공사", 3: "파주시" }),
  ], "myres").map((r, i) => ({ ...r, seq_no: [3, 4, 1, 2][i] }));
  const pns = o => filterLedger(rows, o).map(r => r.pn_no);
  assert.deepEqual(pns({}), ["UMM1646-1", "R26BK00000001-000", "R25BK00000002-000", "R26BK00000003-000"]); // 개찰일 최신순, 날짜 없는 행은 맨 뒤
  assert.deepEqual(pns({ g2bOnly: true }), ["R26BK00000001-000", "R25BK00000002-000", "R26BK00000003-000"]);
  assert.deepEqual(pns({ year: "2026" }), ["UMM1646-1", "R26BK00000001-000"]);
  assert.deepEqual(pns({ q: "고양" }), ["R26BK00000001-000", "R25BK00000002-000"]);
  assert.deepEqual(pns({ q: "umm" }), ["UMM1646-1"]);
  assert.deepEqual(pns({ q: "다 공" }), ["R25BK00000002-000"]);
  assert.deepEqual(pns({ sort: "seq_desc" }), ["UMM1646-1", "R26BK00000001-000", "R26BK00000003-000", "R25BK00000002-000"]);
});

// 대장 파일은 지금 판별식으로는 입찰서류함(예측 생성)·낙찰정보리스트(bid_records 저장)로 잘못 읽힌다 — 그 판별보다 먼저 걸러야 한다
test("App은 입찰서류함 판별보다 먼저 대장을 알아본다", () => {
  const src = fs.readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8");
  const a = src.indexOf("const loadFiles="), b = src.indexOf("const loadPredFiles=");
  assert.ok(a > 0 && b > a);
  for (const part of [src.slice(a, b), src.slice(b)]) {
    const k = part.indexOf("ledgerFileKind("), d = part.indexOf("const isBidDoc=");
    assert.ok(k > 0 && k < d, "ledgerFileKind가 isBidDoc 앞에 있어야 한다");
  }
});
