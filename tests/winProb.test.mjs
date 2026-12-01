import { buildWinProbMap, resolveWinProb, winProbLabel, agencyRows } from "../src/lib/winProb.js";

let bad = 0;
const eq = (got, exp, msg) => { if (got !== exp) { console.error(`XX ${msg}: got ${got} expect ${exp}`); bad++; } };

const rows = [
  { grain: "AG", key: "경기도 고양시", at: "지자체", n: 188, n_12m: 55, n_my_12m: 66, pc_med: 227, win_center_pct: 0.522, win_anchor_pct: 0.311, excluded: false },
  { grain: "AG", key: "서울교통공사", at: "지자체", n: 105, n_12m: 34, n_my_12m: 41, pc_med: 2508, win_center_pct: 5.548, win_anchor_pct: 0.862, excluded: true },
  { grain: "AG", key: "경기도 동두천시", at: "지자체", n: 100, n_12m: 15, n_my_12m: 0, pc_med: 26, win_center_pct: 3.9, win_anchor_pct: 1.5, excluded: false },
  { grain: "AG", key: "한국전력공사 경기본부", at: "한전", n: 623, n_12m: 151, n_my_12m: 118, pc_med: 314, win_center_pct: 2.474, win_anchor_pct: 0.415, excluded: false },
  { grain: "AT", key: "지자체", at: "지자체", n: 5360, n_12m: 1480, n_my_12m: 0, pc_med: 203, win_center_pct: 1.136, win_anchor_pct: 0.713, excluded: false },
  { grain: "AT", key: "LH", at: "LH", n: 73, n_12m: 27, n_my_12m: 0, pc_med: 2701, win_center_pct: 11.2, win_anchor_pct: 6.6, excluded: true },
];
const m = buildWinProbMap(rows);

// 발주처 행이 있으면 그 행
eq(resolveWinProb(m, { at: "지자체", canonicalAg: "경기도 고양시" }).key, "경기도 고양시", "AG 행");
// 숨김 발주처는 수치를 내지 않는다(기관유형으로도 대신하지 않음 — 낙찰 방식이 다를 가능성)
eq(resolveWinProb(m, { at: "지자체", canonicalAg: "서울교통공사" }), null, "숨김 AG → null");
// 발주처 행이 없으면 기관유형 평균
eq(resolveWinProb(m, { at: "지자체", canonicalAg: "어느 군" }).grain, "AT", "표본 부족 → AT");
// 기관유형도 숨김이면 null
eq(resolveWinProb(m, { at: "LH", canonicalAg: "LH 본부" }), null, "숨김 AT → null");
eq(resolveWinProb(m, { at: "없는유형", canonicalAg: "x" }), null, "유형 없음 → null");
eq(resolveWinProb(null, { at: "지자체", canonicalAg: "경기도 고양시" }), null, "표 없음(조회 실패) → null");
eq(resolveWinProb(buildWinProbMap(null), { at: "지자체", canonicalAg: "경기도 고양시" }), null, "빈 응답 → null");

// 문구: 지금 추천 자리(안착안) 기준 1순위율, 표본 수·참가 중앙값 동반
eq(winProbLabel(resolveWinProb(m, { at: "지자체", canonicalAg: "경기도 고양시" })), "건당 약 0.31% (최근 3년 188건 · 참가 중앙값 227곳)", "AG 문구");
eq(winProbLabel(resolveWinProb(m, { at: "지자체", canonicalAg: "어느 군" })), "건당 약 0.71% (최근 3년 5,360건 · 참가 중앙값 203곳 · 기관유형 평균)", "AT 문구");
eq(winProbLabel(null), null, "행 없음 → null");

// 성과 탭 표: 기본은 예측을 올린 적 있는 발주처만, 숨김 제외, 연 기대 건수 내림차순
const mine = agencyRows(rows, { mineOnly: true });
eq(mine.map(r => r.key).join(","), "한국전력공사 경기본부,경기도 고양시", "mineOnly 정렬·숨김 제외");
eq(mine[0].exp_year, Math.round(151 * 0.415) / 100, "연 기대 건수 = 최근 1년 공고 × 안착안 자리 1순위율");
const all = agencyRows(rows, { mineOnly: false });
eq(all.length, 3, "전체 보기 — 발주처 3곳(숨김 제외, 기관유형 행 제외)");
eq(agencyRows(null, { mineOnly: true }).length, 0, "빈 입력");

console.log(bad === 0 ? "OK winProb all cases" : `FAIL ${bad}`);
process.exit(bad === 0 ? 0 : 1);
