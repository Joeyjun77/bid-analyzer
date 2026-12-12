-- m100 되돌리기 — 일일 분석 갱신을 2026-12-12 이전의 한 묶음(15단계)으로 되돌린다.
-- 주의: 되돌리면 대기 예측이 많은 날 refresh_win_strategy_cache 가 다시 120초 제한에 걸려 전체가 실패한다.

SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname = 're_predict_null_pending_daily';

SELECT cron.alter_job(
  job_id := (SELECT jobid FROM cron.job WHERE jobname = 'refresh-analysis-assets-daily'),
  command := $cmd$
  SELECT refresh_agency_predictor();
  SELECT refresh_agency_environment_profile();
  SELECT refresh_company_strategy_profile();
  SELECT refresh_prediction_bias();
  SELECT refresh_amount_band_correction();
  SELECT refresh_win_strategy_cache();
  SELECT re_predict_null_pending();

  SELECT refresh_bias_profile();
  SELECT refresh_win_rate_calibration();
  SELECT expand_strategy_log_backtest(NULL);
  SELECT update_strategy_log_outcomes(NULL::bigint, (CURRENT_DATE - INTERVAL '60 days')::date);
  SELECT refresh_pwin_calibration_by_strategy(30);
  SELECT record_watchlist_snapshot();
  SELECT refresh_floor_rate_distribution();
  SELECT refresh_participant_count_distribution();
  $cmd$);
