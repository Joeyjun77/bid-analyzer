-- m95: 결과 수집 cron을 두 호출로 분리 (2026-12-01)
-- 증상: fn-collect-results가 150초 한도에 걸려 PASS B(최종낙찰자)가 7쪽에서 끊김 — 11/26·11/28 KST(11/28 실행 HTTP 546·151.2초).
--       정상일도 110~148초(나라장터 응답 약 73초 + 행 단위 저장 약 52초)라 여유가 없다.
-- 수정: 함수 v5의 skip_open 옵션으로 PASS A·PASS B를 따로 호출한다. 각 50~100초.
--       cron이 넘기던 fetch_details·detail_limit은 함수가 읽지 않는 값이라 뺀다.
-- 확인(12/1): skip_open 1쪽 = PASS A 0쪽·PASS B 100건(8.2초), skip_final 1쪽 = PASS A 100건·PASS B 0쪽(10.2초).
-- 되돌리기: m95_rollback.sql

-- jobid 2 (06:00 KST): 개찰결과만
SELECT cron.alter_job(
  (SELECT jobid FROM cron.job WHERE jobname = 'collect_results_daily_06kst'),
  command := $c$ SELECT public.invoke_edge_function('fn-collect-results', jsonb_build_object('days', 6, 'max_pages', 10, 'skip_final', true)); $c$
);

-- 06:05 KST: 최종낙찰자만 (PASS A가 넣은 행을 보강하므로 뒤에 돈다)
SELECT cron.schedule('collect_results_final_0605kst', '5 21 * * *',
  $c$ SELECT public.invoke_edge_function('fn-collect-results', jsonb_build_object('days', 6, 'max_pages', 10, 'skip_open', true)); $c$);
