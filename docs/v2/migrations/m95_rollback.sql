-- m95 되돌리기 (2026-12-01): 결과 수집을 한 번의 호출로 되돌린다. 함수 v5는 옵션이 없으면 v4와 같이 두 PASS를 모두 돈다.
SELECT cron.unschedule('collect_results_final_0605kst');
SELECT cron.alter_job(
  (SELECT jobid FROM cron.job WHERE jobname = 'collect_results_daily_06kst'),
  command := $c$
  SELECT public.invoke_edge_function(
    'fn-collect-results',
    jsonb_build_object('days', 6, 'fetch_details', true, 'detail_limit', 80, 'max_pages', 10)
  );
  $c$
);
