// 발주처별 실측 1순위율(m96 agency_win_prob) 해석 — 표시 전용. 추천값 계산에 쓰지 않는다.
// 과거 기록을 금액 공간(실제 하한가 이상·1순위 금액 미만)으로 판정한 집계 — 모형 예측이 아니므로 화면에서는 "실측 1순위율"로만 부른다.

export function buildWinProbMap(agencies) {
  const map = { ag: {}, at: {} };
  for (const r of agencies || []) (r.grain === "AG" ? map.ag : map.at)[r.key] = r;
  return map;
}

// 발주처 행 → 없으면 기관유형 평균. 숨김(excluded) 행은 낙찰 방식이 다를 수 있어 수치를 내지 않고, 유형 평균으로 대신하지도 않는다.
export function resolveWinProb(map, { at, canonicalAg }) {
  if (!map) return null;
  const row = map.ag[canonicalAg] || map.at[at];
  return row && !row.excluded ? row : null;
}

// 안착안 자리(win_anchor_pct) 기준 — 2026-12-01부터 업로드 예측의 메인 추천 자리(1위 평균)와는 다르다
export function winProbLabel(row) {
  if (!row) return null;
  const n = (v) => Number(v).toLocaleString("en-US");
  return `건당 약 ${Number(row.win_anchor_pct).toFixed(2)}% (최근 3년 ${n(row.n)}건 · 참가 중앙값 ${n(row.pc_med)}곳${row.grain === "AT" ? " · 기관유형 평균" : ""})`;
}

// 성과 탭 표 — 발주처 행만, 숨김 제외, 연 기대 건수(최근 1년 공고 × 추천 자리 1순위율) 내림차순
export function agencyRows(agencies, { mineOnly }) {
  return (agencies || [])
    .filter((r) => r.grain === "AG" && !r.excluded && (!mineOnly || r.n_my_12m > 0))
    .map((r) => ({ ...r, exp_year: Math.round(r.n_12m * r.win_anchor_pct) / 100 }))
    .sort((a, b) => b.exp_year - a.exp_year);
}
