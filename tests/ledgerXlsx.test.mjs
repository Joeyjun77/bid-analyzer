// 자사 투찰 대장 → 사용자 엑셀에 이어 쓰기 (스펙 .scratch/my-bid-ledger/spec.md §3.3, §6.4)
import test from "node:test";
import assert from "node:assert/strict";
import * as XLSX from "xlsx/xlsx.mjs";
import { fontSizeFor, rateBucket3, appendLedgerRows, appendMilitaryRows } from "../src/lib/ledgerXlsx.js";
import { firstPlaceRate, SEED_HEADER } from "../src/lib/myLedger.js";
import { makeFakeXlsx, YEAR_SHEETS, readSheet, ptOf, fillOf, fillRgbOf, fontColorOf, numFmtOf, XF_YELLOW, XF_BLUE, XF_ORANGE, XF_ODD, XF_COMMA, entryNames, entryText, sheetFile, styleCounts } from "./helpers/fakeLedgerXlsx.mjs";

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
// 1등투찰율은 수식 값이라 소수점 뒤가 길다. 화면(0.0000)에 보이는 4자리로 반올림한 뒤 버린다(2026-12-16, 사용자 파일은 화면 값으로 셌다)
test("구간은 화면에 보이는 4자리로 반올림한 값의 버림", () => assert.deepEqual([100.4719999, 100.47194, 100.472, 99.9999, 100.471].map(rateBucket3), [100472, 100471, 100472, 99999, 100471]));

// 시트의 모든 1등투찰율 칸 글자 크기가 "시트 전체에서 같은 구간 건수" 규칙과 같은지
const kOff = (bytes, name) => {
  const rows = [...readSheet(bytes, name).values()].filter(r => typeof r.A?.v === "number" && typeof r.K?.v === "number");
  const cnt = new Map();
  for (const r of rows) cnt.set(rateBucket3(r.K.v), (cnt.get(rateBucket3(r.K.v)) || 0) + 1);
  return rows.filter(r => ptOf(bytes, r.K.s) !== fontSizeFor(cnt.get(rateBucket3(r.K.v)))).map(r => r.A.v);
};
const kChanged = (bytes, src, name) => { const s = readSheet(bytes, name), o = readSheet(src, name); return [...o.keys()].filter(r => o.get(r).K?.v != null && s.get(r)?.K?.s !== o.get(r).K.s).length; };
test("1등투찰율 글자 크기는 시트 전체를 건수대로 맞춘다(새 행이 없는 구간·예전 번호도)", async () => {
  assert.notDeepEqual(kOff(base, MAIN), [], "준비: 원본에는 규칙과 다른 칸이 있다");
  const { bytes } = await appendLedgerRows(base, [L]);
  for (const name of [MAIN, SUB]) assert.deepEqual(kOff(bytes, name), [], name);
});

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

test("새 행의 서식은 최근 행에서 가장 많이 쓰인 모양을, 같으면 번호가 가장 큰 행을 따른다(색 규칙이 있는 칸의 색은 따로 정한다)", async () => {
  const { bytes } = await appendLedgerRows(base, [L]);
  const s = readSheet(bytes, MAIN), o = readSheet(base, MAIN);
  for (const c of ["A", "B", "E", "F", "H", "W", "X"]) assert.equal(s.get(4)[c].s, o.get(3)[c].s, c);
  assert.match(entryText(bytes, sheetFile(bytes, MAIN)), /<row r="4" spans="1:25" ht="20.25" customHeight="1">/);
});

test("같은 구간의 기존 칸도 새 크기, 채움색은 그대로, 발주처사정율의 다른 구간은 그대로", async () => {
  const { bytes, report } = await appendLedgerRows(base, [L]);
  const s = readSheet(bytes, MAIN), o = readSheet(base, MAIN);
  // L 구간 100.471: 기존 2건 + 새 1건 = 3건 → 9pt
  assert.deepEqual([2, 3, 4].map(r => ptOf(bytes, s.get(r).L.s)), [9, 9, 9]);
  assert.deepEqual([2, 3].map(r => fillOf(bytes, s.get(r).L.s)), [2, 3].map(r => fillOf(base, o.get(r).L.s)));
  // K 구간 100.472: 기존 1건 + 새 1건 = 2건 → 8pt. 99.100 구간도 1건 → 8pt(1등투찰율은 시트 전체를 맞춘다)
  assert.deepEqual([2, 3, 4].map(r => ptOf(bytes, s.get(r).K.s)), [8, 8, 8]);
  assert.equal(report.sheets[0].bumped, 4); // L2, L3, K2, K3
});

// 2026-12-16 실제 파일: 번호가 가장 큰 행만 발주처사정율 숫자 형식이 "일반"·업체명이 가운데 정렬이라, 새 행 152건이 모두 그 예외를 따라갔다
test("번호가 가장 큰 행 한 줄만 서식이 달라도 새 행은 최근 행 대부분의 서식을 따른다", async () => {
  const rows = [1, 2, 3].map(seq => ({ seq, pn: `R26BK0000000${seq}-000`, k: 99.1 + seq / 100, l: 99.2 + seq / 100 }));
  rows.push({ seq: 4, pn: "R26BK00000004-000", k: 99.5, l: 99.6, lXf: XF_ODD, xXf: XF_ODD });
  const src = makeFakeXlsx({ rows });
  const { bytes } = await appendLedgerRows(src, [L]);
  for (const name of [MAIN, SUB]) {
    const r = readSheet(bytes, name).get(6);
    assert.equal(r.B.v, "R26BK00000009-000", name + " 준비: 새 행");
    assert.equal(r.X.s, 0, name + ": 업체명은 대부분의 행 서식(0)");
    assert.equal(numFmtOf(bytes, r.L.s), 0, name + ": 발주처사정율 숫자 형식은 대부분의 행(0)");
  }
});

// 사용자 파일의 색 규칙: 사정율 칸 채움색은 소수 첫째 자리가 짝수냐 홀수냐로 갈린다(K 파랑/주황, 최근 1,405행 전부)
const BAND = [
  { seq: 1, pn: "R26BK00000001-000", k: 100.4129, l: 100.2311, kXf: XF_BLUE, lXf: XF_BLUE, ag: "경기도 고양시" },
  { seq: 2, pn: "R26BK00000002-000", k: 100.6708, l: 99.8911, kXf: XF_BLUE, lXf: XF_BLUE, ag: "서울교통공사" },
  { seq: 3, pn: "R26BK00000003-000", k: 99.9371, l: 100.4712, kXf: XF_ORANGE, lXf: XF_BLUE, ag: "경기도교육청" },
  { seq: 4, pn: "R26BK00000004-000", k: 99.5364, l: 99.5347, kXf: XF_ORANGE, lXf: XF_ORANGE, ag: "경기도 고양시" }, // 번호가 가장 큰 행 = 주황
];
const band = makeFakeXlsx({ rows: BAND });
const BLUE = "FFDCE6F2", ORANGE = "FFFDEADB";

test("새 행의 사정율 칸 채움색은 본보기 행이 아니라 소수 첫째 자리 짝/홀을 따른다", async () => {
  const odd = led("R26BK00000010-000", { ar1_text: "99.1700 (-0.8300)", bp: 217300000, ag: "한국철도공사" }); // 1등투찰율 102.5…, 발주처사정율 99.17
  const { bytes } = await appendLedgerRows(band, [L, odd]);
  for (const name of [MAIN, SUB]) {
    const s = readSheet(bytes, name);
    const [a, b] = [6, 7].map(r => s.get(r));
    assert.deepEqual([a.B.v, Math.floor(a.K.v * 10) % 2, Math.floor(a.L.v * 10) % 2], ["R26BK00000009-000", 0, 0], name + " 준비: 짝수 자리");
    assert.deepEqual([fillRgbOf(bytes, a.K.s), fillRgbOf(bytes, a.L.s)], [BLUE, BLUE], name + ": 100.4…는 파랑(본보기 행은 주황)");
    assert.deepEqual([b.B.v, Math.floor(b.K.v * 10) % 2, Math.floor(b.L.v * 10) % 2], ["R26BK00000010-000", 1, 1], name + " 준비: 홀수 자리");
    assert.deepEqual([fillRgbOf(bytes, b.K.s), fillRgbOf(bytes, b.L.s)], [ORANGE, ORANGE], name + ": 홀수 자리는 주황");
    assert.equal(fillOf(bytes, a.C.s), fillOf(band, readSheet(band, name).get(5).C.s), "다른 칸은 본보기 행 그대로");
  }
});

test("같은 구간에 같은 발주처가 또 있으면 발주처사정율 글자가 빨강(기존 칸 포함)", async () => {
  // 새 행: 경기도교육청, 발주처사정율 100.4717 → 기존 3번(경기도교육청 100.4712)과 같은 구간·같은 발주처
  const { bytes, report } = await appendLedgerRows(band, [L]);
  for (const name of [MAIN, SUB]) {
    const s = readSheet(bytes, name), o = readSheet(band, name);
    assert.equal(fontColorOf(bytes, s.get(6).L.s), "FFFF0000", name + ": 새 칸");
    assert.equal(fontColorOf(bytes, s.get(4).L.s), "FFFF0000", name + ": 짝이 된 기존 칸");
    assert.deepEqual([fillRgbOf(bytes, s.get(4).L.s), ptOf(bytes, s.get(4).L.s)], [BLUE, 8], "기존 칸의 채움은 그대로, 크기는 2건 → 8pt");
    assert.equal(fontColorOf(bytes, s.get(6).K.s), "theme1", "1등투찰율 칸은 색을 바꾸지 않는다");
    for (const r of [2, 3, 5]) assert.equal(s.get(r).L.s, o.get(r).L.s, name + ": 다른 구간의 칸 " + r + "행");
  }
  assert.equal(report.sheets[0].bumped, 1 + kChanged(bytes, band, MAIN)); // L4(크기·색) + 시트 전체를 맞춘 1등투찰율 칸
});

test("같은 구간이어도 발주처가 다르거나 비어 있으면 빨강이 아니다", async () => {
  const other = await appendLedgerRows(band, [led("R26BK00000009-000", { ag: "경기도 시흥시" })]);
  const s = readSheet(other.bytes, MAIN);
  assert.deepEqual([4, 6].map(r => fontColorOf(other.bytes, s.get(r).L.s)), ["theme1", "theme1"]);
  const blank = await appendLedgerRows(base, [led("R26BK00000009-000", { ag: "" })]); // base의 기존 행은 발주처 칸이 비어 있다
  const t = readSheet(blank.bytes, MAIN);
  assert.deepEqual([2, 3, 4].map(r => fontColorOf(blank.bytes, t.get(r).L.s)), ["theme1", "theme1", "theme1"]);
});

test("본보기 행의 글자가 빨강이어도 새 행은 짝이 없으면 빨강이 아니다", async () => {
  // 한 번 이어 쓴 파일(마지막 행이 빨강)에 다시 이어 쓴다
  const once = (await appendLedgerRows(band, [L])).bytes;
  const { bytes } = await appendLedgerRows(once, [led("R26BK00000011-000", { ar1_text: "101.3000 (1.3000)", ag: "한국전력공사" })]);
  const s = readSheet(bytes, MAIN);
  assert.equal(fontColorOf(once, readSheet(once, MAIN).get(6).L.s), "FFFF0000", "준비: 본보기 행이 빨강");
  assert.deepEqual([s.get(7).B.v, fontColorOf(bytes, s.get(7).L.s)], ["R26BK00000011-000", "theme1"]);
});

// 사용자 파일의 색 규칙(번호~예비기초금액 열): 발주처마다 정해진 색(99.2%), 공고명 끝 꼬리말 //(고양시), 예비기초금액 10억 이상
const TINT = [
  { seq: 1, pn: "R26BK00000001-000", k: 100.4129, l: 100.2311, ag: "경기도 고양시", dXf: XF_BLUE, pnm: "가로등 공사 //(고양시)", cXf: XF_BLUE, ba: 250000000 },
  { seq: 2, pn: "R26BK00000002-000", k: 100.6708, l: 99.8911, ag: "경기도 고양시", dXf: XF_BLUE, pnm: "신호등 공사 //(고양시)", cXf: XF_BLUE, ba: 1200000000, gXf: XF_ORANGE },
  { seq: 3, pn: "R26BK00000003-000", k: 99.9371, l: 100.9712, ag: "경기도 고양시", pnm: "아직 안 칠한 행 //(고양시)", ba: 300000000 },
  { seq: 4, pn: "R26BK00000004-000", k: 99.2364, l: 99.2347, ag: "서울교통공사", pnm: "변전소 공사", ba: 1500000000, gXf: XF_ORANGE },
  { seq: 5, pn: "R26BK00000005-000", k: 99.5364, l: 99.5347, ag: "서울교통공사", pnm: "역사 조명", ba: 100000000 },
  // 번호가 가장 큰 행: 세 칸 모두 색이 있다(공고명은 손으로 칠한 것)
  { seq: 6, pn: "R26BK00000006-000", k: 99.7364, l: 99.7347, ag: "조달청 인천지방조달청", dXf: XF_YELLOW, pnm: "청사 전기공사", cXf: XF_YELLOW, ba: 2000000000, gXf: XF_ORANGE },
];
const tint = makeFakeXlsx({ rows: TINT });

test("새 행의 발주처·공고명·예비기초금액 칸 색은 본보기 행이 아니라 그 파일의 규칙을 따른다", async () => {
  const goyang = led("R26BK00000009-000", { ag: "경기도  고양시 ", pn: "새 가로등 공사 //(고양시)" }); // 공백이 달라도 같은 발주처. 2억대
  const metro = led("R26BK00000010-000", { ag: "서울교통공사", pn: "새 변전소 공사", ba: 1100000000, bp: 988385760 }); // 11억
  const fresh = led("R26BK00000011-000", { ag: "주식회사 처음", pn: "처음 보는 발주처 공사" });
  const { bytes, report } = await appendLedgerRows(tint, [goyang, metro, fresh]);
  assert.deepEqual([report.added, report.notComputable], [3, []]);
  for (const name of [MAIN, SUB]) {
    const s = readSheet(bytes, name), o = readSheet(tint, name);
    const [a, b, c] = [8, 9, 10].map(r => s.get(r));
    assert.deepEqual([a.B.v, b.B.v, c.B.v], ["R26BK00000009-000", "R26BK00000010-000", "R26BK00000011-000"], name + " 준비");
    assert.deepEqual([fillRgbOf(tint, o.get(7).C.s), fillRgbOf(tint, o.get(7).D.s), fillRgbOf(tint, o.get(7).G.s)], ["FFFFFF00", "FFFFFF00", ORANGE], name + " 준비: 본보기 행은 노랑·노랑·주황");
    assert.deepEqual(["C", "D", "G"].map(x => fillRgbOf(bytes, a[x].s)), [BLUE, BLUE, null], name + ": 고양시 = 그 발주처의 색, //(고양시) 꼬리말 색, 10억 미만은 색 없음");
    assert.deepEqual(["C", "D", "G"].map(x => fillRgbOf(bytes, b[x].s)), [null, null, ORANGE], name + ": 색 없는 발주처, 꼬리말 없음, 10억 이상");
    assert.deepEqual(["C", "D", "G"].map(x => fillRgbOf(bytes, c[x].s)), [null, null, null], name + ": 처음 보는 발주처는 색 없음");
    assert.deepEqual(["C", "D", "G"].map(x => ptOf(bytes, a[x].s)), [14, 14, 14], name + ": 글자 크기는 그대로");
    assert.equal(a.E.s, o.get(7).E.s, name + ": 규칙이 없는 칸은 본보기 행 그대로");
    for (let r = 2; r <= 7; r++) for (const x of ["C", "D", "G"]) assert.equal(s.get(r)[x].s, o.get(r)[x].s, name + ": 기존 칸 " + x + r);
  }
});

test("밀린 기존 사정율 칸(1등투찰율 13800번·발주처사정율 14931번부터)은 이어 쓸 때 짝/홀 색으로 칠하고, 그 앞은 그대로 둔다", async () => {
  const late = [[13799, 100.4], [13800, 100.4], [14930, 99.3], [14931, 99.3]].map(([seq, v]) => ({ seq, pn: "R26BK0001" + seq, k: v + 0.0129, l: v + 0.0211, kXf: XF_YELLOW, lXf: XF_YELLOW, kPt: 14 }));
  const src = makeFakeXlsx({ rows: [...BAND, ...BAND.map(r => ({ ...r, seq: r.seq + 4, pn: r.pn.replace("R26", "R25") })), ...late] });
  const { bytes } = await appendLedgerRows(src, [led("R26BK00000011-000", { ar1_text: "101.3000 (1.3000)", ag: "한국전력공사" })]);
  for (const name of [MAIN, SUB]) {
    const s = readSheet(bytes, name), o = readSheet(src, name), YELLOW = "FFFFFF00";
    const got = [10, 11, 12, 13].map(r => [s.get(r).A.v, fillRgbOf(bytes, s.get(r).K.s), fillRgbOf(bytes, s.get(r).L.s)]);
    assert.deepEqual(got, [[13799, YELLOW, YELLOW], [13800, BLUE, YELLOW], [14930, ORANGE, YELLOW], [14931, ORANGE, ORANGE]], name);
    assert.deepEqual([ptOf(bytes, s.get(13).K.s), ptOf(bytes, s.get(13).L.s)], [8, 14], name + ": 1등투찰율은 시트 전체 건수대로(99.312 구간 2건 → 8pt), 발주처사정율은 새 행이 없는 구간이라 그대로");
    for (const r of [2, 5, 10]) assert.equal(s.get(r).L.s, o.get(r).L.s, name + ": L" + r);
    for (const r of [2, 5, 10]) assert.equal(fillOf(bytes, s.get(r).K.s), fillOf(src, o.get(r).K.s), name + ": 13800번 앞 1등투찰율 채움은 그대로 " + r + "행");
    assert.deepEqual(kOff(bytes, name), [], name + ": 1등투찰율 크기는 모두 건수대로");
  }
});

test("없는 크기의 서식은 추가되고 개수 표기도 맞다", async () => {
  const before = styleCounts(base), after = styleCounts((await appendLedgerRows(base, [L])).bytes);
  assert.deepEqual([before.fonts, before.xfs], [3, 11]);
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

// ── 다시 맞추기: 손으로 붙여 넣어 크기를 안 맞춘 기존 행(2026-12-14, 12/11판에 붙인 137행이 14pt 그대로였다)
const PASTED = [
  { seq: 1, pn: "R26BK00000001-000", k: 100.4129, l: 100.4491, lPt: 8, ag: "경기도부천교육지원청" },
  { seq: 2, pn: "R26BK00000002-000", k: 100.6708, l: 99.1001, lPt: 8, ag: "서울교통공사" },
  { seq: 3, pn: "R26BK00000003-000", k: 99.9371, l: 99.1005, lPt: 8, ag: "서울교통공사" }, // 예전 행끼리의 짝 — 건드리지 않는다
  { seq: 4, pn: "R26BK00000004-000", k: 99.5364, l: 100.4495, ag: "경기도부천교육지원청" }, // 붙여 넣은 행: 14pt 그대로
  { seq: 5, pn: "R26BK00000005-000", k: 99.5369, l: 98.2, ag: "경기도 고양시" }, // 붙여 넣은 행: 1건짜리 구간
  { seq: 6, pn: "R26BK00000006-000", k: 99.7361, l: 100.4493, ag: "경기도 시흥시" }, // 붙여 넣은 행: 같은 구간, 다른 발주처
];
const pasted = makeFakeXlsx({ rows: PASTED });

test("다시 맞추기: 그 번호부터의 기존 행은 발주처사정율 크기를 건수대로, 같은 구간의 예전 칸도 함께", async () => {
  const { bytes, report } = await appendLedgerRows(pasted, [], { resizeFrom: 4 });
  for (const name of [MAIN, SUB]) {
    const s = readSheet(bytes, name), o = readSheet(pasted, name);
    assert.deepEqual([2, 5, 6, 7].map(r => ptOf(bytes, s.get(r).L.s)), [9, 9, 8, 9], name + ": 100.449 구간 3건 → 9pt(예전 칸 포함), 98.200 구간 1건 → 8pt");
    for (const r of [3, 4]) assert.equal(s.get(r).L.s, o.get(r).L.s, name + ": 그 번호 앞의 다른 구간 " + r + "행");
    assert.deepEqual(kOff(bytes, name), [], name + ": 1등투찰율은 시트 전체를 건수대로");
    assert.equal(s.size, o.size, name + ": 행 수 그대로");
  }
  assert.deepEqual([report.added, report.sheets.map(x => [x.added, x.bumped, x.firstRow])], [0, [MAIN, SUB].map(n => [0, 4 + kChanged(bytes, pasted, n), null])]); // L2·L5·L6·L7 + 1등투찰율
});

test("다시 맞추기: 그 번호부터의 행이 낀 같은 발주처·같은 구간 묶음은 빨강, 예전 행끼리의 묶음은 그대로", async () => {
  const { bytes } = await appendLedgerRows(pasted, [], { resizeFrom: 4 });
  const s = readSheet(bytes, MAIN);
  assert.deepEqual([2, 5].map(r => fontColorOf(bytes, s.get(r).L.s)), ["FFFF0000", "FFFF0000"]);
  assert.deepEqual([3, 4, 6, 7].map(r => fontColorOf(bytes, s.get(r).L.s)), ["theme1", "theme1", "theme1", "theme1"]);
});

test("다시 맞추기만 할 때는 밀린 번호대의 채움색을 바꾸지 않는다", async () => {
  const late = [[14931, 99.3], [14932, 99.3]].map(([seq, v]) => ({ seq, pn: "R26BK0001" + seq, k: v + 0.0129, l: v + 0.0211, kXf: XF_YELLOW, lXf: XF_YELLOW }));
  const src = makeFakeXlsx({ rows: [...BAND, ...BAND.map(r => ({ ...r, seq: r.seq + 4, pn: r.pn.replace("R26", "R25") })), ...late] });
  const { bytes } = await appendLedgerRows(src, [], { resizeFrom: 14932 });
  const s = readSheet(bytes, MAIN), o = readSheet(src, MAIN);
  assert.deepEqual([10, 11].map(r => [ptOf(bytes, s.get(r).L.s), fillRgbOf(bytes, s.get(r).L.s)]), [[8, "FFFFFF00"], [8, "FFFFFF00"]], "크기만 2건 → 8pt, 노랑은 그대로");
  for (const r of [10, 11]) assert.equal(fillRgbOf(bytes, s.get(r).K.s), "FFFFFF00", "1등투찰율 노랑도 그대로 K" + r);
  assert.deepEqual(kOff(bytes, MAIN), [], "1등투찰율 크기는 건수대로");
});

test("다시 맞출 행이 없으면 파일을 그대로 돌려준다", async () => {
  assert.equal((await appendLedgerRows(pasted, [], { resizeFrom: 99 })).bytes, pasted);
  assert.equal((await appendLedgerRows(pasted, [])).bytes, pasted);
});

test("다시 맞추기: 이미 맞춰진 파일은 그대로 돌려준다(두 번 눌러도 같은 결과)", async () => {
  const once = await appendLedgerRows(pasted, [], { resizeFrom: 4 });
  const twice = await appendLedgerRows(once.bytes, [], { resizeFrom: 4 });
  assert.equal(twice.bytes, once.bytes);
  assert.deepEqual(twice.report.sheets.map(x => x.bumped), [0, 0]);
});

// ── 이어 쓰기에 합친 다시 맞추기(2026-12-14): 묻지 않고, 대장에서 앱으로 처음 들어온 행의 번호부터 맞춘다
const viaApp = (seq_no, pn_no) => led(pn_no, { seq_no, source: "myres" });
const APP_ERA = [viaApp(4, "R26BK00000004-000"), viaApp(5, "R26BK00000005-000"), viaApp(6, "R26BK00000006-000")];

test("이어 쓰기: 앱으로 처음 들어온 번호부터의 기존 행은 새 행을 넣으면서 크기·빨강도 함께 맞춘다", async () => {
  const { bytes, report } = await appendLedgerRows(pasted, [...APP_ERA, viaApp(7, "R26BK00000009-000")]);
  const s = readSheet(bytes, MAIN);
  assert.equal(report.added, 1);
  assert.equal(s.get(8).B.v != null || s.get(8).B.t != null, true, "새 행은 8행");
  assert.deepEqual([2, 5, 6, 7].map(r => ptOf(bytes, s.get(r).L.s)), [9, 9, 8, 9]);
  assert.deepEqual([2, 5].map(r => fontColorOf(bytes, s.get(r).L.s)), ["FFFF0000", "FFFF0000"]);
});

test("이어 쓰기: 새 행이 없어도 앱 번호대의 크기가 안 맞으면 맞춘 파일을 돌려준다", async () => {
  const { bytes, report } = await appendLedgerRows(pasted, APP_ERA);
  assert.notEqual(bytes, pasted);
  assert.deepEqual([report.added, report.sheets.map(x => x.bumped)], [0, [MAIN, SUB].map(n => 4 + kChanged(bytes, pasted, n))]);
});

test("이어 쓰기: 대장에 기준 파일에서 온 행뿐이면 기존 행의 크기를 건드리지 않는다", async () => {
  const seeded = PASTED.map(r => led(r.pn, { seq_no: r.seq, source: "seed_xlsx" }));
  assert.equal((await appendLedgerRows(pasted, seeded)).bytes, pasted);
});

// ── 예비기초금액(2026-12-16): 천 단위 콤마와 10억 이상 색. 앱이 넣은 152행이 콤마 없는 '일반'이라 최근 행 다수결이 그것을 되풀이했다
const BA = [
  { seq: 1, pn: "R26BK00000001-000", k: 100.4129, l: 100.2311, ba: 250000000, gXf: XF_COMMA },
  { seq: 2, pn: "R26BK00000002-000", k: 100.6708, l: 99.8911, ba: 1200000000, gXf: XF_ORANGE },
  { seq: 3, pn: "R26BK00000003-000", k: 99.9371, l: 100.9712, ba: 300000000 }, // 앱 번호대 앞: 일반 형식이어도 그대로
  { seq: 4, pn: "R26BK00000004-000", k: 99.2364, l: 99.2347, ba: 1500000000 }, // 앱 번호대, 10억 이상인데 색 없음
  { seq: 5, pn: "R26BK00000005-000", k: 99.5364, l: 99.5347, ba: 100000000 },
  { seq: 6, pn: "R26BK00000006-000", k: 99.7364, l: 99.7347, ba: 2000000000, gXf: XF_YELLOW }, // 10억 이상이지만 다른 색 — 그대로
];
const baFile = makeFakeXlsx({ rows: BA });

test("새 예비기초금액 칸은 최근 행이 콤마 없는 형식이어도 그 파일의 천 단위 콤마 형식", async () => {
  const { bytes } = await appendLedgerRows(baFile, [L]);
  for (const name of [MAIN, SUB]) {
    const s = readSheet(bytes, name);
    assert.equal(s.get(8).B.v, L.pn_no, name + " 준비");
    assert.equal(numFmtOf(bytes, s.get(8).G.s), 177, name);
  }
});

test("이어 쓰기: 앱 번호대의 기존 예비기초금액 칸도 콤마 형식으로, 그 앞은 그대로", async () => {
  const { bytes } = await appendLedgerRows(baFile, [viaApp(4, "R26BK00000004-000"), viaApp(5, "R26BK00000005-000"), viaApp(6, "R26BK00000006-000"), viaApp(7, L.pn_no)]);
  for (const name of [MAIN, SUB]) {
    const s = readSheet(bytes, name);
    assert.deepEqual([2, 3, 4, 5, 6, 7].map(r => numFmtOf(bytes, s.get(r).G.s)), [177, 0, 0, 177, 177, 177], name);
  }
});

test("10억 이상 예비기초금액 칸에 색이 없으면 그 파일의 10억 색으로(시트 전체), 다른 색·10억 미만은 그대로", async () => {
  const { bytes } = await appendLedgerRows(baFile, [L]);
  for (const name of [MAIN, SUB]) {
    const s = readSheet(bytes, name);
    assert.deepEqual([2, 3, 4, 5, 6, 7].map(r => fillRgbOf(bytes, s.get(r).G.s)), [null, ORANGE, null, ORANGE, null, "FFFFFF00"], name);
    assert.equal(numFmtOf(bytes, s.get(5).G.s), 0, name + ": 색만 바꾸고 형식은 그대로(앱 번호대가 아니다)");
  }
});

// ── 개찰일 칸 색 = 개찰 연도(2025 진한 빨강·2026 연한 빨강 …, 사용자 파일 2026-12-16). 앱이 넣은 181행이 가장 최근 칸의 2025년 색을 베꼈다
const OD = [
  { seq: 1, pn: "R26BK00000001-000", k: 100.4129, l: 100.2311, od: "25-11-03 11:00", fXf: XF_YELLOW },
  { seq: 2, pn: "R26BK00000002-000", k: 100.6708, l: 99.8911, od: "26-01-05 11:00", fXf: XF_ORANGE },
  { seq: 3, pn: "R26BK00000003-000", k: 99.9371, l: 100.9712, od: "26-02-02 11:00", fXf: XF_ORANGE },
  { seq: 4, pn: "R26BK00000004-000", k: 99.2364, l: 99.2347, od: "26-03-03 11:00", fXf: XF_ORANGE },
  { seq: 5, pn: "R26BK00000005-000", k: 99.5364, l: 99.5347, od: "26-12-07 11:00", fXf: XF_YELLOW }, // 앱이 넣은 행: 2025년 색이 잘못 들어감
  { seq: 6, pn: "R26BK00000006-000", k: 99.7364, l: 99.7347, od: "26-12-08 11:00", fXf: XF_YELLOW },
];
const odFile = makeFakeXlsx({ rows: OD });

test("새 행의 개찰일 칸 색은 가장 최근 칸이 아니라 같은 연도 칸에서 가장 많이 쓰인 색, 처음 보는 연도는 색 없음", async () => {
  const y27 = led("R26BK00000010-000", { od: "27-01-05 11:00", od_date: "2027-01-05" });
  const { bytes } = await appendLedgerRows(odFile, [L, y27]);
  for (const name of [MAIN, SUB]) {
    const s = readSheet(bytes, name);
    assert.deepEqual([s.get(8).B.v, s.get(9).B.v], [L.pn_no, y27.pn_no], name + " 준비");
    assert.deepEqual([8, 9].map(r => fillRgbOf(bytes, s.get(r).F.s)), [ORANGE, null], name);
    assert.deepEqual([6, 7].map(r => fillRgbOf(bytes, s.get(r).F.s)), ["FFFFFF00", "FFFFFF00"], name + ": 앱 번호대가 없으면 기존 칸은 그대로");
  }
});

test("이어 쓰기: 앱 번호대의 기존 개찰일 칸도 그 연도의 색으로, 그 앞은 그대로", async () => {
  const { bytes } = await appendLedgerRows(odFile, [viaApp(5, "R26BK00000005-000"), viaApp(6, "R26BK00000006-000"), viaApp(7, L.pn_no)]);
  for (const name of [MAIN, SUB]) {
    const s = readSheet(bytes, name);
    assert.deepEqual([2, 3, 6, 7, 8].map(r => fillRgbOf(bytes, s.get(r).F.s)), ["FFFFFF00", ORANGE, ORANGE, ORANGE, ORANGE], name);
  }
});

// ── 군부대 엑셀("군부대기초자료" 시트, 2026-12-16): 최신이 맨 위, 국방전자조달 공고만. 새 행은 2행부터 끼우고 기존 행을 민다
const MIL = "군부대기초자료";
const MROWS = [
  { seq: 3, pn: "UMM0003-1", k: 100.4729, l: 100.4717, od: "26-12-10 11:00", ag: "국군재정관리단" },
  { seq: 2, pn: "UMM0002-1", k: 99.1, l: 100.4712, od: "26-12-09 11:00", ag: "국군재정관리단", lPt: 8 },
  { seq: 1, pn: "LPK0001-1", k: 99.3, l: 99.35, od: "26-12-08 11:00", ag: "제1보병사단" },
];
const mil = makeFakeXlsx({ rows: MROWS, sheetName: MIL, sheet2: false, blankTail: 1, cf: true, calcChain: true });
const M1 = led("UMM0010-1", { ag: "국군재정관리단", od: "26-12-15 11:00", od_date: "2026-12-15" });
const M2 = led("UMM0011-1", { ag: "제9보병사단", od: "26-12-16 11:00", od_date: "2026-12-16" });

test("군부대: 새 행은 2행부터 최신이 위로, 번호는 최댓값 다음, 나라장터·이미 있는 공고는 넣지 않는다", async () => {
  const { bytes, report } = await appendMilitaryRows(mil, [M1, L, M2, led("UMM0003-1")]);
  const s = readSheet(bytes, MIL);
  assert.deepEqual([2, 3, 4, 5, 6].map(r => [s.get(r).A.v, s.get(r).B.v]), [[5, "UMM0011-1"], [4, "UMM0010-1"], [3, "UMM0003-1"], [2, "UMM0002-1"], [1, "LPK0001-1"]]);
  assert.deepEqual([s.get(2).F.v, s.get(2).D.v, s.get(2).S.v], ["26-12-16 11:00", "제9보병사단", 195510978]);
  assert.equal(s.get(2).K.f, "(((S2-H2)/P2%+H2)/G2)*100");
  assert.equal(s.get(2).K.v, firstPlaceRate(M2));
  assert.deepEqual([report.added, report.pns, report.notReady, report.notComputable], [2, ["UMM0010-1", "UMM0011-1"], 0, []]);
  assert.deepEqual(report.sheets.map(x => [x.name, x.added, x.firstRow, x.lastRow, x.skipped]), [[MIL, 2, 2, 3, null]]);
});

test("군부대: 밀린 기존 행은 행 번호 말고 그대로이고, 수식·크기 표기·필터·조건부 서식·계산 순서도 함께 밀린다", async () => {
  const { bytes } = await appendMilitaryRows(mil, [M1, M2]);
  const s = readSheet(bytes, MIL), o = readSheet(mil, MIL);
  for (const [r, cells] of o) {
    if (r === 1) { assert.deepEqual(s.get(1), cells); continue; }
    for (const [col, c] of Object.entries(cells)) {
      const n = s.get(r + 2)[col];
      const { s: ns, ...rest } = n, { s: cs, ...was } = c;
      if (col !== "K" && col !== "L") assert.equal(ns, cs, `${col}${r} 서식`); // 사정율 두 칸은 건수에 따라 크기·글자색만 바뀐다
      assert.deepEqual(rest, { ...was, f: c.f && c.f.replace(/([A-Z])(\d+)/g, (m, a, d) => a + (+d + 2)) }, `${col}${r}`);
    }
  }
  const xml = entryText(bytes, sheetFile(bytes, MIL));
  assert.match(xml, /<dimension ref="A1:Y7"\/>/);
  assert.match(xml, /<autoFilter ref="L1:L6"\/>/);
  assert.match(xml, /<conditionalFormatting sqref="X5:X1048576 X1:X4">/);
  assert.equal(entryText(bytes, "xl/calcChain.xml").match(/<c [^>]*\/>/g).join(""), '<c r="K4" i="1"/><c r="K5"/><c r="K6"/>');
  for (const name of entryNames(mil)) if (![sheetFile(mil, MIL), "xl/styles.xml", "xl/calcChain.xml"].includes(name)) assert.equal(entryText(bytes, name), entryText(mil, name), name);
});

// 실제 파일(2026-12-19 다시 잼): 1등투찰율도 2024년까지 건수대로 커져 있고, 빨강 80칸이 모두 같은 구간·같은 발주처 2건 이상이다
test("군부대: 1등투찰율도 시트 전체를 건수대로 키우고, 같은 구간에 같은 발주처가 2건 이상이면 빨강", async () => {
  const k = firstPlaceRate(M1);
  const file = makeFakeXlsx({ sheetName: MIL, sheet2: false, rows: [
    { seq: 4, pn: "UMM0004-1", k, l: 99.11, od: "26-12-11 11:00", ag: "국군재정관리단", kPt: 8, lPt: 8 },
    { seq: 3, pn: "UMM0003-1", k, l: 99.22, od: "26-12-10 11:00", ag: "제1보병사단", kPt: 8, lPt: 8 },
    { seq: 2, pn: "UMM0002-1", k: 98.5551, l: 99.33, od: "25-12-09 11:00", ag: "제2보병사단", kPt: 14, lPt: 8 },
    { seq: 1, pn: "UMM0001-1", k: 98.5552, l: 99.44, od: "25-12-08 11:00", ag: "제2보병사단", kPt: 8, lPt: 8 },
  ] });
  const { bytes } = await appendMilitaryRows(file, [M1]);
  const s = readSheet(bytes, MIL), K = r => [ptOf(bytes, s.get(r).K.s), fontColorOf(bytes, s.get(r).K.s)];
  // 새 행(국군재정관리단) + 4번 + 3번 = 3건 → 9pt. 새 행과 4번은 발주처가 같아 빨강, 3번은 혼자라 그대로
  assert.deepEqual([2, 3, 4].map(K), [[9, "FFFF0000"], [9, "FFFF0000"], [9, "theme1"]]);
  // 새 행이 끼지 않은 구간도 맞춘다: 2건 → 8pt, 같은 발주처라 빨강
  assert.deepEqual([5, 6].map(K), [[8, "FFFF0000"], [8, "FFFF0000"]]);
});

test("군부대: 새 행이 없어도 1등투찰율 크기·빨강은 맞추고, 이미 맞은 파일은 그대로 돌려준다", async () => {
  const first = await appendMilitaryRows(mil, [L, led("UMM0002-1")]);
  assert.equal(first.report.added, 0);
  assert.equal(first.report.sheets[0].bumped, 3); // 본보기 파일의 K 3칸이 14pt, 건수는 1건씩 → 8pt
  const s = readSheet(first.bytes, MIL), o = readSheet(mil, MIL);
  assert.deepEqual([2, 3, 4].map(r => [s.get(r).B.v, s.get(r).K.v, s.get(r).K.f, ptOf(first.bytes, s.get(r).K.s)]), [2, 3, 4].map(r => [o.get(r).B.v, o.get(r).K.v, o.get(r).K.f, 8]));
  assert.equal(entryText(first.bytes, "xl/calcChain.xml"), entryText(mil, "xl/calcChain.xml")); // 행을 밀지 않았다
  const again = await appendMilitaryRows(first.bytes, [L, led("UMM0002-1")]);
  assert.equal(again.bytes, first.bytes);
});

test("군부대: 발주처사정율은 새 행이 낀 구간만 맞춘다", async () => {
  const { bytes } = await appendMilitaryRows(mil, [M1]);
  const s = readSheet(bytes, MIL);
  assert.deepEqual([2, 3, 4].map(r => ptOf(bytes, s.get(r).L.s)), [9, 9, 9]); // 100.471 구간 기존 2건 + 새 1건 = 3건
});

test("군부대: SheetJS도 결과 파일을 읽는다", async () => {
  const { bytes } = await appendMilitaryRows(mil, [M1, M2]);
  const rows = XLSX.utils.sheet_to_json(XLSX.read(bytes, { type: "array" }).Sheets[MIL], { header: 1 });
  assert.deepEqual(rows.slice(1, 6).map(r => r[1]), ["UMM0011-1", "UMM0010-1", "UMM0003-1", "UMM0002-1", "LPK0001-1"]);
});

test("군부대: 시트가 없으면 거부", async () => {
  await assert.rejects(appendMilitaryRows(base, [M1]), /군부대기초자료/);
});

test("군부대: 다른 시트가 이 시트를 참조하면 밀면 어긋나므로 거부", async () => {
  await assert.rejects(appendMilitaryRows(makeFakeXlsx({ rows: MROWS, sheetName: MIL, sheet2: false, crossRef: true }), [M1]), /참조/);
});

// 실제 파일: 국방전자조달 번호는 해마다 다시 쓴다(LNG0384-1이 2021년과 2026년에 따로 있다) — 번호만 보면 2026년 공고 16건이 빠졌다
test("군부대: 공고번호가 같아도 개찰 연도가 다르면 다른 공고로 넣고, 같은 해면 이미 있는 것으로 본다", async () => {
  const old = led("LPK0001-1", { od: "21-03-02 11:00", od_date: "2021-03-02" }), same = led("LPK0001-1", { od: "26-12-30 11:00", od_date: "2026-12-30" });
  const { report } = await appendMilitaryRows(mil, [old]);
  assert.deepEqual(report.pns, ["LPK0001-1"]);
  assert.equal((await appendMilitaryRows(mil, [same])).report.added, 0);
});

// 순공사원가 98% 선으로 낙찰된 공고는 하한율 수식이 1~8%p 높게 나온다(사용자 파일 1등투찰율 102.5065 → 99.1712, 2026-12-19)
test("순공사원가 98% 선으로 낙찰된 새 행은 1등투찰율 수식도 그 선으로 쓴다", async () => {
  const high = { raw_cost: 200000000 }; // 98% = 196,000,000 → 1순위 195,510,978원은 99.7505(하한율 수식은 100.4723)
  const year = readSheet((await appendLedgerRows(base, [led("R26BK00000009-000", high)])).bytes, MAIN), y = [...year.entries()].find(([, r]) => r.B?.v === "R26BK00000009-000");
  assert.equal(y[1].K.f, `S${y[0]}/(J${y[0]}*98%)*100`);
  assert.equal(y[1].K.v.toFixed(4), "99.7505");
  const m = readSheet((await appendMilitaryRows(mil, [{ ...M1, ...high }])).bytes, MIL).get(2);
  assert.deepEqual([m.K.f, m.K.v.toFixed(4)], ["S2/(J2*98%)*100", "99.7505"]);
});

// ── 년도별 두 시트(1등투찰율_년도별·발주처사정율_년도별, 2026-12-19): 이어 쓸 때 기초자료와 함께 맞추고, 새해 공고가 오면 그 해의 열을 만든다
const [YK, YL] = YEAR_SHEETS;
const YROWS = [
  { seq: 1, pn: "R26BK00000001-000", k: 100.4729, l: 100.4717, od: "26-12-01 11:00", ag: "경기도교육청", kPt: 8, lPt: 8 },
  { seq: 2, pn: "R25BK00000002-000", k: 100.4711, l: 100.4732, od: "25-12-01 11:00", ag: "경기도교육청", kPt: 8, lPt: 8 },
];
const STEPS = [100.473, 100.472, 100.471, 100.47];
const YCELLS = { [YK]: { "B100.472": 100.4729, "C100.471": 100.4711 }, [YL]: { "B100.471": 100.4717, "C100.473": 100.4732 } };
const yearFile = (o = {}, rows = YROWS, rest = {}) => makeFakeXlsx({ rows, year: { heads: [2026, 2025], steps: STEPS, cells: YCELLS, ...o }, ...rest });
const yr = yearFile();
// { "2026|100.472": 칸 } — 머리글 연도와 A열로 찾는다
const yearGrid = (bytes, name) => {
  const s = readSheet(bytes, name), h = s.get(1), out = {};
  for (const [r, cells] of s) if (r > 1) for (const [c, x] of Object.entries(cells)) if (c !== "A" && x.v !== undefined) out[(h[c]?.v ?? c) + "|" + cells.A.v] = x;
  return out;
};
const vals = g => Object.fromEntries(Object.entries(g).map(([k, x]) => [k, x.v]));
const y27 = led("R27BK00000001-000", { od: "27-01-05 11:00", od_date: "2027-01-05" });
const K4 = firstPlaceRate(L).toFixed(4);

test("년도별: 새 공고의 두 값이 개찰 연도·0.001 구간 칸에 쉼표로 함께 들어가고, 글자 크기는 기초자료를 따른다", async () => {
  const { bytes, report } = await appendLedgerRows(yr, [L]);
  assert.deepEqual(vals(yearGrid(bytes, YK)), { "2026|100.472": [K4, "100.4729"].sort().join(", "), "2025|100.471": 100.4711 });
  assert.deepEqual(vals(yearGrid(bytes, YL)), { "2026|100.471": "100.4717, 100.4717", "2025|100.473": 100.4732 });
  const main = readSheet(bytes, MAIN);
  assert.equal(ptOf(bytes, yearGrid(bytes, YL)["2026|100.471"].s), ptOf(bytes, main.get(4).L.s));
  assert.equal(numFmtOf(bytes, yearGrid(bytes, YL)["2026|100.471"].s), 178);
  assert.deepEqual(report.years.map(y => [y.name, y.added, y.removed, y.newYears, y.skipped]), [[YK, 1, 0, [], null], [YL, 1, 0, [], null]]);
});

test("년도별: 2027년 공고가 오면 2026 앞에 2027 열이 생기고 기존 열은 오른쪽으로 밀린다", async () => {
  const { bytes, report } = await appendLedgerRows(yr, [y27]);
  const s = readSheet(bytes, YL), xml = entryText(bytes, sheetFile(bytes, YL));
  assert.deepEqual(["B", "C", "D"].map(c => [s.get(1)[c].v, s.get(1)[c].s]), [[2027, 2], [2026, 2], [2025, 2]]);
  assert.deepEqual(vals(yearGrid(bytes, YL)), { "2027|100.471": 100.4717, "2026|100.471": 100.4717, "2025|100.473": 100.4732 });
  assert.match(xml, /<dimension ref="A1:D5"\/>/);
  assert.match(xml, /<col min="2" max="4" width="24"/);
  assert.deepEqual(report.years.map(y => y.newYears), [[2027], [2027]]);
});

test("년도별: 해가 여러 번 늘어도 그때마다 열이 생기고 큰 해가 왼쪽이다", async () => {
  const y28 = led("R28BK00000001-000", { od: "28-01-05 11:00", od_date: "2028-01-05" });
  const heads = b => Object.values(readSheet(b, YK).get(1)).map(c => c.v);
  assert.deepEqual(heads((await appendLedgerRows(yr, [y27, y28])).bytes), [2028, 2027, 2026, 2025]);
  const jump = (await appendLedgerRows(yr, [y28])).bytes;
  assert.deepEqual(heads(jump), [2028, 2026, 2025]);
  assert.deepEqual(heads((await appendLedgerRows(jump, [y28, y27])).bytes), [2028, 2027, 2026, 2025]);
});

test("년도별: 이미 맞는 파일에 다시 이어 쓰면 아무것도 바뀌지 않는다", async () => {
  const once = (await appendLedgerRows(yr, [L, y27])).bytes;
  assert.equal((await appendLedgerRows(once, [L, y27])).bytes, once);
});

test("년도별: 크기·색이 다른 값이 섞인 칸은 값마다 기초자료의 크기·빨강을 쓴다", async () => {
  const other = led("R26BK00000010-000", { ag: "경기도 시흥시", ar1_text: "100.4715 (0.4715)" });
  const { bytes } = await appendLedgerRows(yearFile({}, [...YROWS, { seq: 3, pn: "R26BK00000003-000", k: 100.4701, l: 100.4703, od: "26-12-02 11:00", ag: "경기도 시흥시", kPt: 8, lPt: 8 }]), [L, other]);
  const row = entryText(bytes, sheetFile(bytes, YL)).match(/<c r="B4"[\s\S]*?<\/c>/)[0];
  assert.deepEqual([...row.matchAll(/<r>([\s\S]*?)<\/r>/g)].map(m => [m[1].match(/<t[^>]*>([^<]*)/)[1], /FFFF0000/.test(m[1])]), [["100.4715, ", false], ["100.4717, ", true], ["100.4717", true]]);
});

test("년도별: 나라장터는 발주처에 고양이 있으면 녹색, 10억 이상은 연한 빨강, 둘 다면 그라데이션", async () => {
  const at = async o => { const { bytes } = await appendLedgerRows(yr, [led("R26BK00000009-000", { ar1_text: "100.4701 (0.4701)", ...o })]); const s = yearGrid(bytes, YL)["2026|100.47"].s; return entryText(bytes, "xl/styles.xml").match(/<fills[^>]*>([\s\S]*?)<\/fills>/)[1].match(/<fill>[\s\S]*?<\/fill>/g)[fillOf(bytes, s)]; };
  assert.match(await at({ ag: "경기도 고양시" }), /solid.*FF92D050/);
  assert.match(await at({ ba: 1e9 }), /solid.*theme="5"/);
  assert.match(await at({ ag: "경기도 고양시", ba: 2e9 }), /gradientFill.*FF92D050.*theme="5"/);
  assert.match(await at({ pn: "가로등 공사//(고양시)" }), /"none"/);
});

test("년도별: 손으로 쓴 글자와 년도 밖 열은 그대로 두고, 기초자료에 없는 숫자는 빼고 알린다", async () => {
  const file = yearFile({ cells: { [YK]: { ...YCELLS[YK], "B100.47": "확인할 것", "F100.47": 7 }, [YL]: { ...YCELLS[YL], "C100.47": 100.4705 } } });
  const { bytes, report } = await appendLedgerRows(file, [y27]);
  assert.equal(yearGrid(bytes, YK)["2026|100.47"].v, "확인할 것");
  assert.equal(readSheet(bytes, YK).get(5).G.v, 7);
  assert.equal(yearGrid(bytes, YL)["2025|100.47"], undefined);
  assert.deepEqual(report.years.map(y => [y.removed, y.blocked]), [[0, []], [1, []]]);
  const onNote = await appendLedgerRows(file, [led("R26BK00000009-000", { bp: 195507500 })]); // 1등투찰율이 손글씨 칸의 구간(100.470)
  assert.equal(rateBucket3(firstPlaceRate(led("x", { bp: 195507500 }))), 100470);
  assert.equal(yearGrid(onNote.bytes, YK)["2026|100.47"].v, "확인할 것");
  assert.deepEqual(onNote.report.years[0].blocked, ["2026년 100.470"]);
});

test("년도별: 개찰일을 못 읽는 행은 시트에 이미 있으면 그 해에 두고, 없으면 알린다. 범위 밖 새 값도 알린다", async () => {
  const rows = [...YROWS, { seq: 3, pn: "UMM0387-1", k: 100.4702, l: 100.4703, od: "99" }];
  const seen = yearFile({ cells: { [YK]: { ...YCELLS[YK], "C100.47": 100.4702 }, [YL]: YCELLS[YL] } }, rows);
  const { bytes, report } = await appendLedgerRows(seen, [led("R26BK00000009-000", { ar1_text: "97.1000 (-2.9000)" })]);
  assert.equal(yearGrid(bytes, YK)["2025|100.47"].v, 100.4702);
  assert.deepEqual(report.years.map(y => [y.undated, y.outside]), [[[], []], [["UMM0387-1"], ["R26BK00000009-000"]]]);
});

test("년도별: 개찰일 오타로 먼 미래의 열을 만들지 않는다", async () => {
  const { bytes, report } = await appendLedgerRows(yearFile({}, [...YROWS, { seq: 3, pn: "R26BK00000003-000", k: 100.4702, l: 100.4703, od: "62-12-02 11:00" }]), [L]);
  assert.deepEqual(Object.values(readSheet(bytes, YK).get(1)).map(c => c.v), [2026, 2025]);
  assert.deepEqual(report.years[0].undated, ["R26BK00000003-000"]);
});

test("년도별: 열을 끼울 수 없으면 그 시트만 건너뛰고 이유를 알리며, 기초자료에는 이어 쓴다", async () => {
  const merged = await appendLedgerRows(yearFile({ tail: '<mergeCells count="1"><mergeCell ref="B2:C2"/></mergeCells>' }), [y27]);
  assert.equal(merged.report.added, 1);
  assert.match(merged.report.years[0].skipped, /2027년 열/);
  const ref = await appendLedgerRows(yearFile({}, YROWS, { crossRef: `'${YK}'!B2` }), [y27]);
  assert.deepEqual(ref.report.years.map(y => !!y.skipped), [true, false]);
  assert.deepEqual(vals(yearGrid(ref.bytes, YK)), vals(yearGrid(yr, YK)));
  // 열을 안 끼울 때는 병합·참조가 있어도 채운다
  assert.equal((await appendLedgerRows(yearFile({ tail: '<mergeCells count="1"><mergeCell ref="B2:C2"/></mergeCells>' }), [L])).report.years[0].added, 1);
});

test("년도별: 인쇄 제목 행을 정해 둔 시트에는 새해 열을 만들고, 인쇄 영역이 있으면 건너뛰고 알린다", async () => {
  const named = ref => yearFile({}, YROWS, { definedName: `<definedName name="_xlnm.Print" localSheetId="1">'${YK}'!${ref}</definedName>` });
  assert.deepEqual((await appendLedgerRows(named("$1:$1"), [y27])).report.years[0].newYears, [2027]);
  assert.match((await appendLedgerRows(named("$A$1:$C$9"), [y27])).report.years[0].skipped, /인쇄 영역/);
});

test("년도별: 오른쪽 끝까지 열 너비를 정해 둔 시트도 열 번호가 엑셀 한계(16384)를 넘지 않는다", async () => {
  const { bytes } = await appendLedgerRows(yearFile({ cols: '<col min="4" max="16383" width="9"/><col min="16384" max="16384" width="12"/>' }), [y27]);
  assert.deepEqual([...entryText(bytes, sheetFile(bytes, YK)).matchAll(/<col min="(\d+)" max="(\d+)"/g)].map(m => [+m[1], +m[2]]), [[1, 1], [2, 4], [5, 16384]]);
});

test("년도별: 시트가 없는 파일은 예전처럼 이어 쓰고 없다고 알린다", async () => {
  const { report } = await appendLedgerRows(base, [L]);
  assert.deepEqual([report.added, report.years.map(y => y.skipped)], [1, ["시트가 없습니다", "시트가 없습니다"]]);
});

test("년도별(군부대): 새해 열이 생기고, 공고명에 고양이 있어도 녹색", async () => {
  const file = makeFakeXlsx({ rows: [{ seq: 1, pn: "UMM0001-1", k: 100.4729, l: 100.4717, od: "26-12-01 11:00", ag: "제1보병사단", kPt: 8, lPt: 8 }], sheetName: MIL, sheet2: false, year: { heads: [2026], steps: STEPS, cells: { [YK]: { "B100.472": 100.4729 }, [YL]: { "B100.471": 100.4717 } } } });
  const { bytes, report } = await appendMilitaryRows(file, [led("UMM0020-1", { ag: "국군재정관리단", pn: "전기공사//(고양시)", od: "27-01-06 11:00", od_date: "2027-01-06", ar1_text: "100.4701 (0.4701)" })]);
  const g = yearGrid(bytes, YL);
  assert.deepEqual(vals(g), { "2027|100.47": 100.4701, "2026|100.471": 100.4717 });
  assert.equal(fillRgbOf(bytes, g["2027|100.47"].s), "FF92D050");
  assert.deepEqual(report.years.map(y => [y.added, y.newYears]), [[1, [2027]], [1, [2027]]]);
});
