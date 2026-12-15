-- m104 (2026-12-15) G2B 양식 수집: 재시도는 아침 한 번만, 아침 실행은 07:05로
--
-- 원인 (12/15 점검)
--   · 밀린 건이 줄지 않음(428건, 처리 249/일 ≈ 유입 240/일). 13:10·21:10(150회) 실행이 재시도 행에 먹혔다
--     (12/14 13:10: 재시도 약 57행 + 새 공고 2건). 하루 3번 재시도라 대기 행이 약 14시간 만에 포기됐다.
--   · 12/15 07:00 실행은 공고 수집(jobid 1, 매 30분)과 같은 순간에 시작해 후보 조회가 8초 제한에 걸려 0건.
--
-- 수정 (함수 fn-collect-g2b-sheet v6과 함께)
--   · 함수가 새 공고를 먼저 처리하고, 재시도 행은 retry=false가 아니면 맨 뒤에 붙인다. 후보 조회 실패 시 5초 뒤 한 번 더.
--   · 13:10·21:10 실행에 retry=false — 재시도는 아침 실행에서만(예전처럼 하루 한 번).
--   · 아침 실행을 07:00 → 07:05 KST로(공고 수집과 겹치지 않게). 감시 뷰의 07:00~08:30 창 안이다.
-- 되돌리기: m104_rollback.sql (함수도 v5로 다시 배포해야 완전히 되돌아간다 — retry 값은 v5가 무시한다)

SELECT cron.schedule('g2b_auto_daily_07kst', '5 22 * * *', $cmd$ SELECT public.invoke_edge_function('fn-collect-g2b-sheet', jsonb_build_object('mode','daily','max_calls',300), 140000); $cmd$);

SELECT cron.schedule('g2b_auto_daily_1310kst', '10 4 * * *', $cmd$
  SELECT public.invoke_edge_function('fn-collect-g2b-sheet', jsonb_build_object('mode','daily','max_calls',150,'retry',false), 140000);
  $cmd$);

SELECT cron.schedule('g2b_auto_daily_2110kst', '10 12 * * *', $cmd$
  SELECT public.invoke_edge_function('fn-collect-g2b-sheet', jsonb_build_object('mode','daily','max_calls',150,'reserve',550,'retry',false), 140000);
  $cmd$);
