-- m101 롤백 — generate_weekly_quality_report 의 전주 조인을 원래(USING) 대로 되돌린다.
-- 되돌리면 overall 행의 전주 값·드리프트 판정이 다시 비게 된다. 이미 만들어진 행은 그대로 남는다.

DO $m101r$
DECLARE
  v_new constant text := 'LEFT JOIN prev_agg p ON p.scope = w.scope AND p.dimension_value IS NOT DISTINCT FROM w.dimension_value LEFT JOIN ma7 m ON m.scope = w.scope AND m.dimension_value IS NOT DISTINCT FROM w.dimension_value';
  v_old constant text := 'LEFT JOIN prev_agg p USING(scope, dimension_value) LEFT JOIN ma7 m USING(scope, dimension_value)';
  v_def text := pg_get_functiondef('public.generate_weekly_quality_report(date, text)'::regprocedure);
BEGIN
  IF (length(v_def) - length(replace(v_def, v_new, ''))) / length(v_new) <> 1 THEN
    RAISE EXCEPTION 'm101 rollback: expected m101 join text exactly once';
  END IF;
  EXECUTE replace(v_def, v_new, v_old);
END
$m101r$;
