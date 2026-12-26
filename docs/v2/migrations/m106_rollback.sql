-- m106 되돌리기: get_win_strategy()를 조회 중 재계산하는 이전 정의로 돌린다.
-- 주의: 되돌리면 로그인 권한에서 다시 8초 제한(57014)에 걸린다.

CREATE OR REPLACE FUNCTION public.get_win_strategy()
 RETURNS TABLE(pred_id integer, pn_no text, ag text, at text, ba numeric, av numeric, open_date date, pn text, cat text, work_cat text, score numeric, tier text, recommend_split integer, s_volatility numeric, s_data_qty numeric, s_predictor numeric, s_amount numeric, s_competition_real numeric, s_competitor_signal numeric, band_aggressive_adj numeric, band_default_adj numeric, band_safe_adj numeric, band_aggressive_bid bigint, band_default_bid bigint, band_safe_bid bigint, v6_2_adj numeric, current_recommended_bid bigint, floor_rate numeric, dispersion_pct numeric, competitor3_recent integer, competitor_warning text, priority_rank integer, cache_age_seconds integer)
 LANGUAGE plpgsql
 VOLATILE
AS $function$
DECLARE
  cache_last_updated TIMESTAMPTZ;
  age_seconds INT;
BEGIN
  -- 캐시 나이 확인
  SELECT MAX(computed_at) INTO cache_last_updated FROM win_strategy_cache;

  -- 캐시가 없거나 5분 이상 오래되었으면 갱신
  IF cache_last_updated IS NULL OR cache_last_updated < NOW() - INTERVAL '5 minutes' THEN
    PERFORM refresh_win_strategy_cache();
  END IF;

  -- 현재 캐시 나이 재계산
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
