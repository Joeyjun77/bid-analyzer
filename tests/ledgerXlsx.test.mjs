// 자사 투찰 대장 → 사용자 엑셀에 이어 쓰기 (스펙 .scratch/my-bid-ledger/spec.md §3.3, §6.4)
import test from "node:test";
import assert from "node:assert/strict";
import * as XLSX from "xlsx/xlsx.mjs";
import { fontSizeFor, rateBucket3, appendLedgerRows } from "../src/lib/ledgerXlsx.js";
import { firstPlaceRate, SEED_HEADER } from "../src/lib/myLedger.js";
import { makeFakeXlsx, readSheet, ptOf, fillOf, entryNames, entryText, sheetFile, styleCounts } from "./helpers/fakeLedgerXlsx.mjs";

const ROWS = [
  { seq: 1, pn: "R26BK00000001-000", k: 100.4729, l: 100.4717 },
  { seq: 2, pn: "R26BK00000002-000", k: 99.1, l: 100.4712, lPt: 8, fill: 1 },
];
const base = makeFakeXlsx({ rows: ROWS });
const led = (pn_no, o = {}) => ({
  pn_no, seq_no: null, pn: "새 공사", ag: "경기도교육청", cat: "전기", od: "26-12-12 11:00", od_date: "2026-12-12",
  ba: 215507000, av: 11611510, xp: 214504400, raw_cost: 181377018, ar1_text: "100.4717 (0.4717)", own_adj_text: "102.2112 (2.2112)", dev_text: "-2.6765",
  fr_text: "89.745", own_ratio_text: "92.2819", own_bid: 198874128, bp: 195510978, bp_diff: 3363150, floor_price: 195510000, floor_diff: 3364128,
  own_rank: 1782, co: "재원전기", co_no: "1340808465", win_adj_text: "100.4723 (0.4723)", source: "myres", ...o,
});
const L = led("R26BK00000009-000");
const MAIN = "기초자료", SUB = "발주처사정율정리";

test("준비: 새 행의 1등투찰율은 100.472 구간", () => assert.equal(rateBucket3(firstPlaceRate(L)), 100472));
test("크기 표", () => assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 40].map(fontSizeFor), [8, 8, 9, 10, 11, 12, 14, 16, 18, 20, 22, 24, 26, 28, 36, 48, 50, 50]));
test("구간은 버림", () => assert.deepEqual([100.4719999, 100.472, 99.9999, 100.471].map(rateBucket3), [100471, 100472, 99999, 100471]));

test("새 행은 마지막 값 있는 행 다음, 빈 서식 행 자리에", async () => {
  const { bytes, report } = await appendLedgerRows(base, [L]);
  for (const name of [MAIN, SUB]) {
    const s = readSheet(bytes, name), r = s.get(4);
    assert.deepEqual([r.A.v, r.B.v, r.C.v, r.D.v, r.E.v, r.F.v, r.G.v, r.H.v, r.I.v, r.J.v], [3, "R26BK00000009-000", "새 공사", "경기도교육청", "전기", "26-12-12 11:00", 215507000, 11611510, 214504400, 181377018], name);
    assert.equal(r.K.f, "(((S4-H4)/P4%+H4)/G4)*100");
    assert.equal(r.K.v, firstPlaceRate(L));
    assert.deepEqual([r.L.v, r.M.v, r.N.v, r.O.v, r.P.v, r.Q.v], [100.4717, "0.4717)", "102.2112 (2.2112)", "-2.6765", "89.745", "92.2819"]);
    assert.deepEqual([r.R.v, r.S.v, r.T.v, r.U.v, r.V.v, r.W.v, r.X.v, r.Y.v], [198874128, 195510978, 3363150, 195510000, 3364128, 1782, "재원전기", "1340808465"]);
    assert.equal(s.size, readSheet(base, name).size, "빈 행 하나를 대체했으므로 행 수 그대로");
    assert.match(entryText(bytes, sheetFile(bytes, name)), /<dimension ref="A1:Y6"\/>/);
  }
  assert.deepEqual([report.added, report.pns, report.notReady, report.notComputable], [1, ["R26BK00000009-000"], 0, []]);
  assert.deepEqual(report.sheets.map(s => [s.name, s.added, s.firstRow, s.lastRow, s.skipped]), [[MAIN, 1, 4, 4, null], [SUB, 1, 4, 4, null]]);
});

test("새 행의 서식은 번호가 가장 큰 행을 따른다", async () => {
  const { bytes } = await appendLedgerRows(base, [L]);
  const s = readSheet(bytes, MAIN), o = readSheet(base, MAIN);
  assert.equal(s.get(4).C.s, o.get(3).C.s);
  assert.equal(fillOf(bytes, s.get(4).K.s), fillOf(base, o.get(3).K.s));
  assert.match(entryText(bytes, sheetFile(bytes, MAIN)), /<row r="4" spans="1:25" ht="20.25" customHeight="1">/);
});

test("같은 구간의 기존 칸도 새 크기, 채움색은 그대로, 다른 구간은 그대로", async () => {
  const { bytes, report } = await appendLedgerRows(base, [L]);
  const s = readSheet(bytes, MAIN), o = readSheet(base, MAIN);
  // L 구간 100.471: 기존 2건 + 새 1건 = 3건 → 9pt
  assert.deepEqual([2, 3, 4].map(r => ptOf(bytes, s.get(r).L.s)), [9, 9, 9]);
  assert.deepEqual([2, 3].map(r => fillOf(bytes, s.get(r).L.s)), [2, 3].map(r => fillOf(base, o.get(r).L.s)));
  // K 구간 100.472: 기존 1건 + 새 1건 = 2건 → 8pt. 99.100 구간은 새 행이 없어 14pt 그대로
  assert.deepEqual([2, 3, 4].map(r => ptOf(bytes, s.get(r).K.s)), [8, 14, 8]);
  assert.equal(s.get(3).K.s, o.get(3).K.s);
  assert.equal(report.sheets[0].bumped, 3); // L2, L3, K2
});

test("없는 크기의 서식은 추가되고 개수 표기도 맞다", async () => {
  const before = styleCounts(base), after = styleCounts((await appendLedgerRows(base, [L])).bytes);
  assert.deepEqual([before.fonts, before.xfs], [3, 6]);
  assert.equal(after.fonts, 4); // 9pt 하나
  assert.ok(after.xfs > before.xfs);
  assert.deepEqual([after.fontsAttr, after.xfsAttr], [after.fonts, after.xfs]);
});

test("두 시트와 서식 표 말고는 한 글자도 안 바뀐다", async () => {
  const { bytes } = await appendLedgerRows(base, [L]);
  assert.deepEqual(entryNames(bytes), entryNames(base));
  const touched = new Set([sheetFile(base, MAIN), sheetFile(base, SUB), "xl/styles.xml"]);
  for (const p of entryNames(base)) if (!touched.has(p)) assert.equal(entryText(bytes, p), entryText(base, p), p);
});

test("기존 행은 K·L 서식 번호 말고는 그대로", async () => {
  const { bytes } = await appendLedgerRows(base, [L]);
  const strip = x => x.replace(/(<c r="[KL]\d+") s="\d+"/g, "$1");
  const rowsOf = b => new Map(entryText(b, sheetFile(b, MAIN)).split("<row ").slice(1).map(x => [x.match(/^r="(\d+)"/)[1], strip(x.split("</row>")[0])]));
  const a = rowsOf(base), z = rowsOf(bytes);
  for (const r of ["1", "2", "3", "5", "6"]) assert.equal(z.get(r), a.get(r), "행 " + r);
  const tailOf = b => entryText(b, sheetFile(b, MAIN)).split("</sheetData>")[1];
  assert.equal(tailOf(bytes), tailOf(base));
});

test("SheetJS도 결과 파일을 읽는다", async () => {
  const { bytes } = await appendLedgerRows(base, [L]);
  const wb = XLSX.read(bytes, { type: "array" });
  assert.deepEqual(wb.SheetNames, [MAIN, SUB, "분석"]);
  const ws = wb.Sheets[MAIN];
  assert.deepEqual([ws.B4.v, ws.G4.v, ws.M4.v, ws.K4.f, ws.X4.v], ["R26BK00000009-000", 215507000, "0.4717)", "(((S4-H4)/P4%+H4)/G4)*100", "재원전기"]);
  assert.equal(wb.Sheets["분석"].B1.v, 42);
});

test("값이 있는 꼬리 행은 덮어쓰지 않는다", async () => {
  const b2 = makeFakeXlsx({ rows: ROWS, tailNote: true });
  const { bytes, report } = await appendLedgerRows(b2, [L]);
  const s = readSheet(bytes, MAIN);
  assert.deepEqual([s.get(4).C.v, s.get(5).B.v, report.sheets[0].firstRow], ["메모", "R26BK00000009-000", 5]);
});

test("빈 서식 행이 모자라도 이어 쓴다", async () => {
  const b2 = makeFakeXlsx({ rows: ROWS, blankTail: 0 });
  const { bytes } = await appendLedgerRows(b2, [L, led("R26BK00000010-000", { od: "26-12-13 11:00" })]);
  const s = readSheet(bytes, MAIN);
  assert.deepEqual([s.size, s.get(4).B.v, s.get(5).B.v], [5, "R26BK00000009-000", "R26BK00000010-000"]);
  assert.match(entryText(bytes, sheetFile(bytes, MAIN)), /<dimension ref="A1:Y5"\/>/);
});

test("번호는 파일의 최댓값 다음, 개찰일 순", async () => {
  const { bytes } = await appendLedgerRows(base, [led("R26BK00000010-000", { od: "26-12-10 11:00" }), led("R26BK00000008-000", { od: "26-12-08 11:00" })]);
  const s = readSheet(bytes, MAIN);
  assert.deepEqual([4, 5].map(r => [s.get(r).A.v, s.get(r).B.v]), [[3, "R26BK00000008-000"], [4, "R26BK00000010-000"]]);
  assert.equal(s.get(5).K.f, "(((S5-H5)/P5%+H5)/G5)*100");
});

test("같은 묶음의 새 행끼리도 구간 건수에 들어간다", async () => {
  const { bytes } = await appendLedgerRows(base, [L, led("R26BK00000010-000"), led("R26BK00000011-000")]);
  const s = readSheet(bytes, MAIN);
  // L 100.471: 2 + 3 = 5건 → 11pt, K 100.472: 1 + 3 = 4건 → 10pt
  assert.deepEqual([2, 3, 4, 5, 6].map(r => ptOf(bytes, s.get(r).L.s)), [11, 11, 11, 11, 11]);
  assert.deepEqual([2, 4, 5, 6].map(r => ptOf(bytes, s.get(r).K.s)), [10, 10, 10, 10]);
});

test("이미 있는 공고·나라장터 밖 공고는 넣지 않고, 새 행이 없으면 파일을 그대로 돌려준다", async () => {
  const { bytes, report } = await appendLedgerRows(base, [led("R26BK00000001-000"), led("UMM1646-1")]);
  assert.equal(bytes, base);
  assert.deepEqual([report.added, report.notReady, report.sheets.map(s => s.added)], [0, 0, [0, 0]]);
});

test("발주처사정율 칸이 빈 기존 행의 공고도 이미 있는 것으로 본다", async () => {
  const b = makeFakeXlsx({ rows: [...ROWS, { seq: 3, pn: "R26BK00000003-000", k: 99.2, l: null }] });
  const { bytes, report } = await appendLedgerRows(b, [led("R26BK00000003-000")]);
  assert.deepEqual([bytes === b, report.added], [true, 0]);
});

test("예정가격·1순위금액이 0인 행도 결과를 기다린다", async () => {
  const { bytes, report } = await appendLedgerRows(base, [led("R26BK00000009-000", { xp: 0 }), led("R26BK00000010-000", { bp: 0 })]);
  assert.deepEqual([bytes === base, report.added, report.notReady], [true, 0, 2]);
});

test("본보기 행이 필터로 숨겨져 있어도 새 행은 보인다", async () => {
  const b = makeFakeXlsx({ rows: [ROWS[0], { ...ROWS[1], hidden: true }] });
  const { bytes, report } = await appendLedgerRows(b, [L]);
  assert.equal(report.added, 1);
  for (const name of [MAIN, SUB]) {
    const xml = entryText(bytes, sheetFile(bytes, name));
    assert.match(xml, /<row r="3"[^>]* hidden="1"/, "기존 행의 숨김은 그대로");
    assert.doesNotMatch(xml.match(/<row r="4"[^>]*>/)[0], /hidden/);
    assert.match(xml.match(/<row r="4"[^>]*>/)[0], /ht="20.25"/, "행 높이는 본보기대로");
  }
});

test("결과 없는 행은 기다린다", async () => {
  const { bytes, report } = await appendLedgerRows(base, [led("R26BK00000009-000", { xp: null }), led("R26BK00000010-000", { bp: null })]);
  assert.deepEqual([bytes === base, report.added, report.notReady], [true, 0, 2]);
});

test("계산할 수 없는 행은 건너뛰고 알린다", async () => {
  const { report, bytes } = await appendLedgerRows(base, [led("R26BK00000009-000", { ba: 0 }), led("R26BK00000010-000", { ar1_text: null }), led("R26BK00000011-000")]);
  assert.deepEqual([report.added, report.notComputable], [1, ["R26BK00000009-000", "R26BK00000010-000"]]);
  assert.equal(readSheet(bytes, MAIN).get(4).B.v, "R26BK00000011-000");
});

test("글자의 & < 와 앞 공백, 빈 값, 제어 문자", async () => {
  const { bytes } = await appendLedgerRows(base, [led("R26BK00000009-000", { pn: " A&B <주>\u0001", av: null, raw_cost: null, co_no: null })]);
  const r = readSheet(bytes, MAIN).get(4);
  assert.deepEqual([r.C.v, r.H.v, r.J.v, r.Y.v, r.Y.t], [" A&B <주>", undefined, undefined, undefined, undefined]);
  assert.match(entryText(bytes, sheetFile(bytes, MAIN)), /<t xml:space="preserve"> A&amp;B &lt;주&gt;<\/t>/);
  assert.equal(XLSX.read(bytes, { type: "array" }).Sheets[MAIN].C4.v, " A&B <주>");
});

test("머리글이 다르면 거부", async () => {
  const h = [...SEED_HEADER]; h[10] = "투찰하한율";
  await assert.rejects(() => appendLedgerRows(makeFakeXlsx({ rows: ROWS, header: h }), [L]), /기초자료.*머리글이 다릅니다.*11번째 열/);
});
test("xlsx가 아니면 거부", async () => {
  await assert.rejects(() => appendLedgerRows(new Uint8Array([1, 2, 3, 4]), [L]), /엑셀\(xlsx\) 파일이 아니거나/);
  await assert.rejects(() => appendLedgerRows(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0, 0, 0, 0]), [L]), /엑셀\(xlsx\) 파일이 아니거나/); // 옛 xls·암호 걸린 파일
  await assert.rejects(() => appendLedgerRows(new Uint8Array([0x50, 0x4b, 3, 4, 0, 0, 0, 0]), [L]), /엑셀\(xlsx\) 파일이 아니거나/); // 잘린 zip
});
test("기초자료 시트가 없으면 거부", async () => {
  const other = XLSX.write({ SheetNames: ["Sheet1"], Sheets: { Sheet1: XLSX.utils.aoa_to_sheet([["a"]]) } }, { type: "array", bookType: "xlsx" });
  await assert.rejects(() => appendLedgerRows(new Uint8Array(other), [L]), /'기초자료' 시트를 찾지 못했습니다/);
});
test("발주처사정율정리가 없으면 그 시트만 건너뛴다", async () => {
  const { bytes, report } = await appendLedgerRows(makeFakeXlsx({ rows: ROWS, sheet2: false }), [L]);
  assert.deepEqual(report.sheets.map(s => [s.name, s.added, !!s.skipped]), [[MAIN, 1, false], [SUB, 0, true]]);
  assert.equal(readSheet(bytes, MAIN).get(4).B.v, "R26BK00000009-000");
});
test("새 행 자리에 병합 칸이 있으면 거부", async () => {
  await assert.rejects(() => appendLedgerRows(makeFakeXlsx({ rows: ROWS, mergeTail: true }), [L]), /수식 또는 병합 칸/);
});
test("자료 행이 없는 파일은 거부", async () => {
  await assert.rejects(() => appendLedgerRows(makeFakeXlsx({ rows: [] }), [L]), /기초자료.*자료 행/);
});
