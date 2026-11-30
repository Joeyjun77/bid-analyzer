-- m92: record_prediction_snapshot 403 해소
-- 원인: enable_rls_internal_tables(2026-07-09)가 prediction_snapshot에 SELECT 정책만 남겼는데
--       이 함수는 SECURITY INVOKER라 로그인 사용자 권한으로 INSERT → 42501(PostgREST 403).
--       strategy_log도 UPDATE 정책이 없어 ON CONFLICT DO UPDATE가 막힘. 2026-07-09 12:33 이후 스냅샷 0건.
-- 조치: 그 마이그레이션의 전제(쓰기는 SECURITY DEFINER)대로 함수를 SECURITY DEFINER로.
--       RLS를 우회하므로 bid_predictions 소유 조건(pred_select_own과 같은 규칙)을 함수 안에서 지키고,
--       비로그인(anon) 실행 권한은 회수. 본문 계산 로직은 그대로.
CREATE OR REPLACE FUNCTION public.record_prediction_snapshot(p_pred_id bigint, p_model_version text DEFAULT 'v7.0'::text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = public
AS $function$
DECLARE
  v_pred   RECORD;
  v_bias   NUMERIC := 0;
  v_conf   TEXT := 'none';
  v_shrink NUMERIC := 1.0;
  v_bucket TEXT;
  v_sigma  NUMERIC := 0.65;
  v_final  NUMERIC;
  v_agg    RECORD;
  v_bal    RECORD;
  v_saf    RECORD;
BEGIN
  SELECT id, at, canonical_ag, ba, av, opt_adj, pred_adj_rate, pred_floor_rate, open_date
    INTO v_pred
  FROM bid_predictions
  WHERE id = p_pred_id
    -- SECURITY DEFINER라 RLS가 안 걸림: 로그인 사용자는 소유자 없는 예측·자기 예측만 (cron·service는 auth.uid() NULL)
    AND (auth.uid() IS NULL OR user_id IS NULL OR user_id = auth.uid());

  IF NOT FOUND THEN
    RAISE EXCEPTION 'pred_id % not found', p_pred_id;
  END IF;

  v_bucket := CASE
    WHEN v_pred.ba < 3e8  THEN 'under3'
    WHEN v_pred.ba < 1e9  THEN '3to10'
    WHEN v_pred.ba < 5e9  THEN '10to50'
    ELSE 'over50' END;

  SELECT bp.bias_mean, bp.confidence INTO v_bias, v_conf
  FROM bias_profile bp
  WHERE bp.at = v_pred.at AND bp.canonical_ag = v_pred.canonical_ag AND bp.amount_bucket = v_bucket;
  IF v_bias IS NULL THEN
    SELECT bp.bias_mean, bp.confidence INTO v_bias, v_conf
    FROM bias_profile bp
    WHERE bp.at = v_pred.at AND bp.canonical_ag IS NULL AND bp.amount_bucket = v_bucket;
  END IF;
  v_bias := COALESCE(v_bias, 0);
  v_conf := COALESCE(v_conf, 'none');
  v_shrink := CASE v_conf WHEN 'high' THEN 1.0 WHEN 'medium' THEN 0.7 WHEN 'low' THEN 0.4 ELSE 0.0 END;
  v_bias := GREATEST(LEAST(v_bias * v_shrink, 1.0), -1.0);

  v_final := COALESCE(v_pred.opt_adj, v_pred.pred_adj_rate, 0) + v_bias;

  SELECT COALESCE(aep.stddev_br0, 0.65) INTO v_sigma
  FROM agency_environment_profile aep
  WHERE aep.canonical_ag = v_pred.canonical_ag AND aep.at = v_pred.at
  LIMIT 1;
  IF v_sigma IS NULL THEN
    SELECT COALESCE(AVG(aep.stddev_br0), 0.65) INTO v_sigma
    FROM agency_environment_profile aep WHERE aep.at = v_pred.at;
  END IF;
  v_sigma := GREATEST(COALESCE(v_sigma, 0.65), 0.20);

  -- ★ fix: recommend_strategies는 영문 strategy명 반환(aggressive/balanced/safe). 한글 필터는 매칭 0 → NULL → strategy_log NOT NULL 위반(400).
  SELECT r.strategy, r.recommended_adj, r.win_probability, r.bid_amount
    INTO v_agg
  FROM recommend_strategies(p_pred_id) r
  WHERE r.strategy = 'aggressive';

  SELECT r.strategy, r.recommended_adj, r.win_probability, r.bid_amount
    INTO v_bal
  FROM recommend_strategies(p_pred_id) r
  WHERE r.strategy = 'balanced';

  SELECT r.strategy, r.recommended_adj, r.win_probability, r.bid_amount
    INTO v_saf
  FROM recommend_strategies(p_pred_id) r
  WHERE r.strategy = 'safe';

  INSERT INTO prediction_snapshot (
    pred_id, predicted_adj, bias_total, bias_confidence, final_estimated_rate, sigma_used,
    strategy_aggressive_adj, strategy_balanced_adj, strategy_safe_adj,
    strategy_aggressive_pwin, strategy_balanced_pwin, strategy_safe_pwin,
    model_version
  ) VALUES (
    p_pred_id, v_pred.pred_adj_rate, v_bias, v_conf, v_final, v_sigma,
    v_agg.recommended_adj, v_bal.recommended_adj, v_saf.recommended_adj,
    v_agg.win_probability, v_bal.win_probability, v_saf.win_probability,
    p_model_version
  )
  ON CONFLICT (pred_id, model_version) DO UPDATE SET
    predicted_adj = EXCLUDED.predicted_adj,
    bias_total = EXCLUDED.bias_total,
    bias_confidence = EXCLUDED.bias_confidence,
    final_estimated_rate = EXCLUDED.final_estimated_rate,
    sigma_used = EXCLUDED.sigma_used,
    strategy_aggressive_adj = EXCLUDED.strategy_aggressive_adj,
    strategy_balanced_adj = EXCLUDED.strategy_balanced_adj,
    strategy_safe_adj = EXCLUDED.strategy_safe_adj,
    strategy_aggressive_pwin = EXCLUDED.strategy_aggressive_pwin,
    strategy_balanced_pwin = EXCLUDED.strategy_balanced_pwin,
    strategy_safe_pwin = EXCLUDED.strategy_safe_pwin,
    created_at = NOW();

  -- ★ fix: recommend_strategies가 빈 결과면(데이터 부족 발주사) v_agg.* NULL → INSERT 스킵해 NOT NULL 위반 방지
  IF v_agg.recommended_adj IS NOT NULL THEN
    INSERT INTO strategy_log (pred_id, strategy_type, recommended_adj, estimated_pwin, bid_amount,
                              open_date, ag, at, ba, amount_bucket, model_version)
    VALUES
      (p_pred_id, 'aggressive', v_agg.recommended_adj, v_agg.win_probability, v_agg.bid_amount,
       v_pred.open_date, v_pred.canonical_ag, v_pred.at, v_pred.ba, v_bucket, p_model_version),
      (p_pred_id, 'balanced',   v_bal.recommended_adj, v_bal.win_probability, v_bal.bid_amount,
       v_pred.open_date, v_pred.canonical_ag, v_pred.at, v_pred.ba, v_bucket, p_model_version),
      (p_pred_id, 'safe',       v_saf.recommended_adj, v_saf.win_probability, v_saf.bid_amount,
       v_pred.open_date, v_pred.canonical_ag, v_pred.at, v_pred.ba, v_bucket, p_model_version)
    ON CONFLICT (pred_id, strategy_type, model_version) DO UPDATE SET
      recommended_adj = EXCLUDED.recommended_adj,
      estimated_pwin = EXCLUDED.estimated_pwin,
      bid_amount = EXCLUDED.bid_amount,
      created_at = NOW();
  END IF;

  RETURN 1;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.record_prediction_snapshot(bigint, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_prediction_snapshot(bigint, text) TO authenticated, service_role;
