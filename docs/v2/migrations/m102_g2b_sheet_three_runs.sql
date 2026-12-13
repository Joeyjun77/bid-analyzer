-- m102 (2026-12-13) G2B 양식 수집을 하루 1회 → 3회로
--
-- 원인 (조사 2026-12-13)
--   fn-collect-g2b-sheet 는 한 번에 100초·호출 300회까지만 일하고, 개찰일이 오래된 후보부터 처리한다.
--   나라장터 API가 느린 날(12/9~12/11 아침, 단건 조회 3.7~5.0초)은 재시도 대기 행 10~20건만 하고 끝났다.
--   빠른 날도 약 210행이 한계인데 평일 유입이 개찰일당 150~240건이라 밀린다(12/13 미처리 534건, 최신 개찰일 12/9).
--
-- 수정
--   기존 07:00 KST 실행(jobid 26)은 그대로 두고 13:10·21:10 KST 실행을 더한다.
--   prod_bid_public 한도(1,000/일, UTC 날짜 = 09:00 KST 에 초기화)를 기초금액 수집기(08:30·19:00 KST)와 나눠 쓰므로
--     · 추가 실행은 호출 150회까지
--     · 21:10 실행은 550회를 남긴다(다음 날 07:00 실행 300 + 08:30 기초금액 수집 약 190 + 공고 수집)
-- 되돌리기: m102_rollback.sql

SELECT cron.schedule('g2b_auto_daily_1310kst', '10 4 * * *', $cmd$
  SELECT public.invoke_edge_function('fn-collect-g2b-sheet', jsonb_build_object('mode','daily','max_calls',150), 140000);
  $cmd$);

SELECT cron.schedule('g2b_auto_daily_2110kst', '10 12 * * *', $cmd$
  SELECT public.invoke_edge_function('fn-collect-g2b-sheet', jsonb_build_object('mode','daily','max_calls',150,'reserve',550), 140000);
  $cmd$);
