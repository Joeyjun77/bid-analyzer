-- m104 되돌리기: 아침 실행 07:00, 13:10·21:10 실행은 재시도 포함(m102 상태)
SELECT cron.schedule('g2b_auto_daily_07kst', '0 22 * * *', $cmd$ SELECT public.invoke_edge_function('fn-collect-g2b-sheet', jsonb_build_object('mode','daily','max_calls',300), 140000); $cmd$);

SELECT cron.schedule('g2b_auto_daily_1310kst', '10 4 * * *', $cmd$
  SELECT public.invoke_edge_function('fn-collect-g2b-sheet', jsonb_build_object('mode','daily','max_calls',150), 140000);
  $cmd$);

SELECT cron.schedule('g2b_auto_daily_2110kst', '10 12 * * *', $cmd$
  SELECT public.invoke_edge_function('fn-collect-g2b-sheet', jsonb_build_object('mode','daily','max_calls',150,'reserve',550), 140000);
  $cmd$);
