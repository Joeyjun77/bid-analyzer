import test from "node:test";
import assert from "node:assert/strict";
import { bucketDecimals, cellBucket, matrixLevel, MATRIX_RATIO_THRESHOLDS, buildMatrix, buildCompanyOverlay, nearWin, groupDist, heatAlpha } from "../src/lib/participantMatrix.js";

let bad = 0;
const eq = (got, exp, msg) => { if (got !== exp) { console.error(`XX ${msg}: got ${JSON.stringify(got)} expect ${JSON.stringify(exp)}`); bad++; } };

// 1. bucketDecimals — p_bucket 그래뉼래러티
eq(bucketDecimals(0.1), 1, 'bucketDecimals 0.1 → 1');
eq(bucketDecimals(0.05), 2, 'bucketDecimals 0.05 → 2');
eq(bucketDecimals(0.01), 2, 'bucketDecimals 0.01 → 2');
eq(bucketDecimals(0.001), 3, 'bucketDecimals 0.001 → 3');
eq(bucketDecimals(0.0001), 4, 'bucketDecimals 0.0001 → 4');

// 2. cellBucket — 정수스케일 절삭(Postgres floor(adj/p)*p 동일, 부동소수 오차 없음)
eq(cellBucket(99.8611, 0.01), 99.86, 'cellBucket 99.8611/0.01 → 99.86');
eq(cellBucket(100.004, 0.01), 100.00, 'cellBucket 100.004/0.01 → 100.00');
eq(cellBucket(99.87, 0.05), 99.85, 'cellBucket 99.87/0.05 → 99.85');
eq(cellBucket(99.84, 0.1), 99.8, 'cellBucket 99.84/0.1 → 99.8');
eq(cellBucket(99.8611, 0.0001), 99.8611, 'cellBucket 99.8611/0.0001 → 99.8611 (부동소수 오차 없음)');
eq(cellBucket(99.8615, 0.001), 99.861, 'cellBucket 99.8615/0.001 → 99.861');
eq(cellBucket(100.0000, 0.0001), 100.00, 'cellBucket 100.0/0.0001 → 100');
eq(cellBucket(null, 0.01), null, 'cellBucket null');

// 3. matrixLevel — 컬럼 최대 대비 비율 (0 최강 ~ 7 약)
eq(matrixLevel(0, 100), 7, 'cnt 0 → 7');
eq(matrixLevel(100, 100), 0, 'ratio 1.0 → 0');
eq(matrixLevel(85, 100), 0, 'ratio 0.85 → 0');
eq(matrixLevel(65, 100), 1, 'ratio 0.65 → 1');
eq(matrixLevel(10, 100), 5, 'ratio 0.10 → 5');
eq(matrixLevel(4, 100), 6, 'ratio 0.04 → 6');
eq(matrixLevel(3, 100), 7, 'ratio 0.03 → 7');
eq(MATRIX_RATIO_THRESHOLDS.length, 7, 'thresholds 7 경계 (8단계)');

// 4. buildMatrix — 구조/셀/★/참여합/버킷 내림차순
{
  const dist = {
    ag: "테스트", bucket: 0.01,
    columns: [
      { pn_no: "A", od: "2026-06-01", pn: "공고A", n: 5, win_rate: 99.86 },
      { pn_no: "B", od: "2026-05-01", pn: "공고B", n: 3, win_rate: 100.01 },
    ],
    cells: [
      { pn_no: "A", bucket: 99.86, cnt: 3, is_win: true },
      { pn_no: "A", bucket: 99.85, cnt: 2, is_win: false },
      { pn_no: "B", bucket: 100.01, cnt: 1, is_win: true },
      { pn_no: "B", bucket: 100.00, cnt: 2, is_win: false },
    ],
  };
  const m = buildMatrix(dist);
  eq(m.pBucket, 0.01, 'pBucket');
  eq(m.decimals, 2, 'decimals 2');
  eq(m.columns.length, 2, 'columns 2');
  // 버킷 내림차순 union: 100.01,100.00,99.86,99.85
  eq(JSON.stringify(m.buckets), JSON.stringify([100.01, 100.00, 99.86, 99.85]), 'buckets desc union');
  eq(m.cell("A", 99.86).cnt, 3, 'cell A/99.86 cnt 3');
  eq(m.cell("A", 99.86).is_win, true, 'cell A/99.86 is_win');
  eq(m.cell("A", 100.00), null, 'cell A/100.00 없음 → null');
  eq(m.colMax("A"), 3, 'colMax A 3');
  eq(m.colTotal("A"), 5, 'colTotal A 5 (== n)');
  eq(m.colTotal("B"), 3, 'colTotal B 3 (== n)');
  eq(m.isWinCell("A", 99.86), true, 'isWinCell A/99.86 ★');
  eq(m.isWinCell("A", 99.85), false, 'isWinCell A/99.85 아님');
  eq(m.winBucketKey("B"), "100.0100", 'winBucketKey B');
  // bucketTotalOf — 전 컬럼 합 (세밀 버킷 선별용)
  eq(m.bucketTotalOf(99.86), 3, 'bucketTotalOf 99.86 = 3 (A만)');
  eq(m.bucketTotalOf(100.00), 2, 'bucketTotalOf 100.00 = 2 (B만)');
  eq(m.bucketTotalOf(99.85), 2, 'bucketTotalOf 99.85 = 2');
  eq(m.bucketTotalOf(123.45), 0, 'bucketTotalOf 없는 버킷 = 0');
}

// 5. buildMatrix — 빈 입력 방어
{
  const m = buildMatrix({ ag: "x", bucket: 0.01, columns: [], cells: [] });
  eq(m.buckets.length, 0, '빈 cells → buckets 0');
  eq(m.cell("X", 100), null, '빈 cell 조회 null');
  const m2 = buildMatrix(null);
  eq(m2.columns.length, 0, 'null dist → columns 0');
  eq(m2.pBucket, 0.01, 'null dist → pBucket 기본 0.01');
}

// 6. buildCompanyOverlay — pn_no → adj_rate + 버킷키
{
  const trace = [
    { pn_no: "A", adj_rate: 99.8611 },
    { pn_no: "B", adj_rate: 100.004 },
    { pn_no: "C", adj_rate: null },
  ];
  const ov = buildCompanyOverlay(trace, 0.01);
  eq(ov.get("A").bucketKey, "99.8600", 'overlay A bucketKey');
  eq(ov.get("A").adj_rate, 99.8611, 'overlay A adj_rate');
  eq(ov.get("B").bucketKey, "100.0000", 'overlay B bucketKey');
  eq(ov.has("C"), false, 'overlay C(null adj) 제외');
}

// nearWin — 한 건의 구간을 높은 순으로 놓고 1순위 구간 위·아래 k개
{
  const dist = { bucket: 0.01, cells: [
    { pn_no: "A", bucket: 100.5, cnt: 1 }, { pn_no: "A", bucket: 100.1, cnt: 2 }, { pn_no: "A", bucket: 99.78, cnt: 4 },
    { pn_no: "A", bucket: 99.77, cnt: 3, is_win: true }, { pn_no: "A", bucket: 99.76, cnt: 5 },
    { pn_no: "A", bucket: 99.5, cnt: 1 }, { pn_no: "B", bucket: 99.9, cnt: 5 },
  ] };
  const r = nearWin(dist, "A", 1);
  eq(r.total, 16, 'nearWin 참여 수(다른 건 제외)');
  eq(JSON.stringify(r.rows.map(x => [x.rate, x.cnt])), JSON.stringify([[99.78, 4], [99.77, 3], [99.76, 5]]), 'nearWin 위 1·아래 1');
  eq(r.winIndex, 1, 'nearWin 1순위 위치');
  eq(nearWin(dist, "B", 2).winIndex, -1, 'nearWin 1순위 없는 건');
  eq(nearWin(null, "A").total, 0, 'nearWin null 안전');
}

if (bad) { console.error(`\n${bad} test(s) FAILED`); process.exit(1); }
else console.log("participantMatrix: all tests passed");

// ── 묶음 보기(년도별·전체) — 건별 셀을 같은 사정율 구간끼리 더한다. 1순위 구간은 건수로 센다.
const gDist = {
  ag: "가", bucket: 0.1,
  columns: [
    { pn_no: "A", od: "2026-12-18", pn: "a", n: 10, win_rate: 100.12 },
    { pn_no: "B", od: "2026-03-02", pn: "b", n: 6, win_rate: 99.95 },
    { pn_no: "C", od: "2025-11-04", pn: "c", n: 4, win_rate: 100.13 },
  ],
  cells: [
    { pn_no: "A", bucket: 100.1, cnt: 7, is_win: true }, { pn_no: "A", bucket: 99.9, cnt: 3, is_win: false },
    { pn_no: "B", bucket: 100.1, cnt: 2, is_win: false }, { pn_no: "B", bucket: 99.9, cnt: 4, is_win: true },
    { pn_no: "C", bucket: 100.1, cnt: 4, is_win: true },
  ],
};

test("groupDist 년도별: 해마다 한 열, 최근 해가 왼쪽, 같은 구간 참여 수를 더하고 1순위 구간을 건수로 센다", () => {
  const g = groupDist(gDist, "year");
  assert.deepEqual(g.columns.map(c => [c.pn_no, c.bids, c.n]), [["2026", 2, 16], ["2025", 1, 4]]);
  const m = buildMatrix(g);
  assert.deepEqual([m.cell("2026", 100.1), m.cell("2026", 99.9), m.cell("2025", 100.1)].map(x => [x.cnt, x.wins]), [[9, 1], [7, 1], [4, 1]]);
  assert.equal(m.cell("2025", 99.9), null);
  assert.equal(m.isWinCell("2026", 100.1), false); // 묶음 열에는 건별 ★ 칸이 없다
  assert.equal(m.colTotal("2026"), 16);
});

test("groupDist 전체: 한 열에 모두 더한다", () => {
  const m = buildMatrix(groupDist(gDist, "all"));
  assert.deepEqual(m.columns.map(c => [c.pn_no, c.bids]), [["전체", 3]]);
  assert.deepEqual([m.cell("전체", 100.1).cnt, m.cell("전체", 100.1).wins, m.cell("전체", 99.9).wins], [13, 2, 1]);
});

test("groupDist: 개찰일이 없는 건은 '미상' 열로 맨 오른쪽에 둔다", () => {
  const d = { ...gDist, columns: [...gDist.columns, { pn_no: "D", od: null, n: 1 }], cells: [...gDist.cells, { pn_no: "D", bucket: 100.1, cnt: 1, is_win: false }] };
  assert.deepEqual(groupDist(d, "year").columns.map(c => c.pn_no), ["2026", "2025", "미상"]);
});

test("groupDist: 'bid'나 빈 자료는 그대로 돌려준다", () => {
  assert.equal(groupDist(gDist, "bid"), gDist);
  assert.equal(groupDist(null, "year"), null);
});

test("heatAlpha: 빈 칸은 0, 열 최대값이면 가장 진하고, 많을수록 진하다", () => {
  assert.equal(heatAlpha(0, 10), 0);
  assert.equal(heatAlpha(3, 0), 0);
  assert.equal(heatAlpha(10, 10), 0.85);
  assert.ok(heatAlpha(1, 10) > 0 && heatAlpha(1, 10) < heatAlpha(5, 10));
});

test("winKeys: 건별 ★칸과 묶음 보기에서 1순위가 나온 칸을 모두 담는다(축 자동맞춤이 이 칸은 남긴다)", () => {
  assert.deepEqual(buildMatrix(gDist).winKeys.sort(), ["100.1000", "99.9000"]);
  assert.deepEqual(buildMatrix(groupDist(gDist, "year")).winKeys.sort(), ["100.1000", "99.9000"]);
  assert.deepEqual(buildMatrix(groupDist({ ...gDist, cells: gDist.cells.map(c => ({ ...c, is_win: false })) }, "all")).winKeys, []);
});
