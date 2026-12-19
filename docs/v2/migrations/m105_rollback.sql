-- m105 되돌리기: 함수를 m96 정의로, 인덱스 삭제
CREATE OR REPLACE FUNCTION public.get_win_monitor()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  WITH q AS (
    SELECT (date_trunc('quarter', CURRENT_DATE) - (i || ' months')::interval)::date AS q0 FROM generate_series(0, 15, 3) i
  ), up AS (
    SELECT date_trunc('quarter', p.open_date)::date AS q0, count(*) AS uploads,
           sum(CASE WHEN a.key IS NOT NULL THEN CASE WHEN a.excluded THEN 0 ELSE a.win_anchor_pct END
                    WHEN t.key IS NOT NULL AND NOT t.excluded THEN t.win_anchor_pct ELSE 0 END) / 100 AS expected
    FROM bid_predictions p
    LEFT JOIN agency_win_prob a ON a.grain = 'AG' AND a.key = COALESCE(p.canonical_ag, p.ag)
    LEFT JOIN agency_win_prob t ON t.grain = 'AT' AND t.key = classify_agency_type(COALESCE(p.canonical_ag, p.ag))
    WHERE p.source = 'file_upload' AND NOT COALESCE(p.is_cancelled, false)
      AND p.open_date >= (SELECT min(q0) FROM q) AND p.open_date <= CURRENT_DATE  -- 아직 개찰하지 않은 공고는 기대에 넣지 않는다(실제와 같은 기간)
      AND (p.created_at AT TIME ZONE 'Asia/Seoul')::date <= p.open_date
    GROUP BY 1
  ), won AS (
    SELECT date_trunc('quarter', r.od)::date AS q0, count(DISTINCT (r.od, r.bp)) AS actual
    FROM bid_records r
    WHERE r.od >= (SELECT min(q0) FROM q) AND EXISTS (SELECT 1 FROM own_companies o WHERE r.co LIKE '%' || o.name || '%')
    GROUP BY 1
  )
  SELECT jsonb_build_object(
    'updated_at', (SELECT max(updated_at) FROM agency_win_prob),
    'agencies', COALESCE((SELECT jsonb_agg(to_jsonb(a) - 'updated_at') FROM agency_win_prob a), '[]'::jsonb),
    'quarters', (SELECT jsonb_agg(jsonb_build_object('q', q.q0, 'uploads', COALESCE(up.uploads, 0),
                   'expected', round(COALESCE(up.expected, 0)::numeric, 2), 'actual', COALESCE(won.actual, 0)) ORDER BY q.q0 DESC)
                 FROM q LEFT JOIN up USING (q0) LEFT JOIN won USING (q0))
  );
$$;
DROP INDEX IF EXISTS public.idx_br_own_win;
COMMENT ON TABLE public.own_companies IS NULL;
