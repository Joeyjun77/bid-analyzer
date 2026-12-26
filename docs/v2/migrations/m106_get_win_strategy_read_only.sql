-- m106 (2026-12-23) get_win_strategy(): 조회 중 재계산을 빼고 캐시를 읽기만 한다
--
-- 원인
--   캐시가 5분 넘게 오래되면 조회 안에서 refresh_win_strategy_cache()를 불렀다.
--   재계산은 대기 예측 약 180건 × 건당 2~5초(win_score_v2 → predict_v6_2)라 로그인 권한 8초 제한 안에 끝날 수 없다.
--   m100에서 밤 갱신을 뺀 뒤로 캐시가 항상 오래된 상태라 호출할 때마다 실패했다(57014).
--   이 캐시를 읽는 화면(WinStrategyDashboard.jsx)은 앱에 연결돼 있지 않다.
--
-- 수정
--   재계산 분기만 지운다. 반환 열·정렬은 그대로다. 캐시 나이는 cache_age_seconds로 계속 알려 준다.
--   refresh_win_strategy_cache()·win_score_v2·predict_v6_2·표는 건드리지 않는다(캐시는 갱신되지 않는 채로 남는다).
-- 되돌리기: m106_rollback.sql

CREATE OR REPLACE FUNCTION public.get_win_strategy()
 RETURNS TABLE(pred_id integer, pn_no text, ag text, at text, ba numeric, av numeric, open_date date, pn text, cat text, work_cat text, score numeric, tier text, recommend_split integer, s_volatility numeric, s_data_qty numeric, s_predictor numeric, s_amount numeric, s_competition_real numeric, s_competitor_signal numeric, band_aggressive_adj numeric, band_default_adj numeric, band_safe_adj numeric, band_aggressive_bid bigint, band_default_bid bigint, band_safe_bid bigint, v6_2_adj numeric, current_recommended_bid bigint, floor_rate numeric, dispersion_pct numeric, competitor3_recent integer, competitor_warning text, priority_rank integer, cache_age_seconds integer)
 LANGUAGE plpgsql
 STABLE
AS $function$
DECLARE
  age_seconds INT;
BEGIN
  SELECT EXTRACT(EPOCH FROM (NOW() - MAX(computed_at)))::int INTO age_seconds
  FROM win_strategy_cache;

  RETURN QUERY
  SELECT
    c.pred_id, c.pn_no, c.ag, c.at, c.ba, c.av,
    c.open_date, c.pn, c.cat, c.work_cat,
    c.score, c.tier, c.recommend_split,
    c.s_volatility, c.s_data_qty, c.s_predictor,
    c.s_amount, c.s_competition_real, c.s_competitor_signal,
    c.band_aggressive_adj, c.band_default_adj, c.band_safe_adj,
    c.band_aggressive_bid, c.band_default_bid, c.band_safe_bid,
    c.v6_2_adj, c.current_recommended_bid, c.floor_rate,
    c.dispersion_pct, c.competitor3_recent, c.competitor_warning,
    c.priority_rank,
    age_seconds
  FROM win_strategy_cache c
  ORDER BY c.priority_rank ASC;
END;
$function$;
