-- m101 (2026-12-12 운영 적용) — 주간 품질 리포트 "전체" 행이 전주와 비교되지 않던 버그
--
-- 증상: weekly_quality_report 의 scope='overall' 행은 mae_prev_week·mae_delta·ma7_baseline 이
--       항상 NULL 이고 drift_flag 가 항상 false 였다 (전 기간 0건). 발주유형·경로 행은 정상.
-- 원인: generate_weekly_quality_report 가 전주 집계를 USING(scope, dimension_value) 로 붙이는데
--       overall 행은 dimension_value 가 NULL 이라 NULL = NULL 이 성립하지 않아 조인에서 빠졌다.
-- 수정: 조인 조건을 IS NOT DISTINCT FROM 으로 바꾼다 (그 한 줄만). 나머지 정의는 그대로.
-- 적용 뒤: SELECT refresh_weekly_quality_recent(5, 'v6.2'); 로 11/9~12/7 주를 다시 만들었다.
--          11/2 주 이전 행은 다시 만들지 않아 전주 값이 빈 채로 남아 있다.
-- 분류: Evaluator(측정 인프라). 예측 값·게이트 판정(gate_status) 산식은 바뀌지 않는다.

DO $m101$
DECLARE
  v_old constant text := 'LEFT JOIN prev_agg p USING(scope, dimension_value) LEFT JOIN ma7 m USING(scope, dimension_value)';
  v_new constant text := 'LEFT JOIN prev_agg p ON p.scope = w.scope AND p.dimension_value IS NOT DISTINCT FROM w.dimension_value LEFT JOIN ma7 m ON m.scope = w.scope AND m.dimension_value IS NOT DISTINCT FROM w.dimension_value';
  v_def text := pg_get_functiondef('public.generate_weekly_quality_report(date, text)'::regprocedure);
BEGIN
  IF (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 THEN
    RAISE EXCEPTION 'm101: expected join text exactly once in generate_weekly_quality_report';
  END IF;
  EXECUTE replace(v_def, v_old, v_new);
END
$m101$;
