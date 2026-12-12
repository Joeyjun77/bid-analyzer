-- m100 (2026-12-12) 일일 분석 갱신(cron jobid 7 'refresh-analysis-assets-daily') 3일 연속 실패 수정
--
-- 원인
--   15개 갱신을 한 명령으로 묶어 실행 → 한 단계가 실패하면 앞 단계까지 전부 취소된다.
--   ① refresh_win_strategy_cache(): 개찰 30일 내 대기 예측마다 win_score_v2 → predict_v6_2 호출(행당 약 2초).
--      12/9 대량 업로드로 대상 6 → 515행, statement_timeout 120초 초과. 이 캐시를 읽는 화면(WinStrategyDashboard.jsx)은 앱에 연결돼 있지 않다.
--   ② re_predict_null_pending(): 자동 수집 예측(g2b_auto)의 약 80%는 만들 때 값이 비어 있고 이 단계가 매일 밤 채운다(행당 약 0.8초).
--      작업이 3일 실패하는 동안 대상이 208행으로 쌓여 이 단계도 120초를 넘겼다(실패 → 누적 → 더 실패).
--
-- 수정
--   A. jobid 7 에서 ①을 뺀다(함수·표는 그대로 둔다).
--   B. ②를 별도 작업으로 떼어 제한 시간을 15분으로 준다. 순서 유지를 위해 jobid 7(18:00 UTC) 뒤인 18:10 UTC 에 실행.
--      → ②가 실패해도 나머지 13개 갱신은 영향을 받지 않고, 며칠 밀려도 따라잡을 수 있다.
-- 되돌리기: m100_rollback.sql

SELECT cron.alter_job(
  job_id := (SELECT jobid FROM cron.job WHERE jobname = 'refresh-analysis-assets-daily'),
  command := $cmd$
  SELECT refresh_agency_predictor();
  SELECT refresh_agency_environment_profile();
  SELECT refresh_company_strategy_profile();
  SELECT refresh_prediction_bias();
  SELECT refresh_amount_band_correction();

  SELECT refresh_bias_profile();
  SELECT refresh_win_rate_calibration();
  SELECT expand_strategy_log_backtest(NULL);
  SELECT update_strategy_log_outcomes(NULL::bigint, (CURRENT_DATE - INTERVAL '60 days')::date);
  SELECT refresh_pwin_calibration_by_strategy(30);
  SELECT record_watchlist_snapshot();
  SELECT refresh_floor_rate_distribution();
  SELECT refresh_participant_count_distribution();
  $cmd$);

SELECT cron.schedule('re_predict_null_pending_daily', '10 18 * * *', $cmd$
  SET statement_timeout = '15min';
  SELECT re_predict_null_pending();
  $cmd$);
