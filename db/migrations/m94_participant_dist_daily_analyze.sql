-- m94: 일배치 refresh_participant_dist()도 임시 표 ANALYZE
-- 원인: m93과 같음. 통계 없는 임시 표 tmp_pn으로 bid_participants(약 200만 행)와 조인해 플랜이 나빠짐.
--       2026-11-30 수동 실행 93초(이전 밤까지 1초 미만). cron은 시간 제한이 없어 실패는 안 하지만 데이터가 늘면 더 느려짐.
-- 조치: 임시 표 생성 직후 ANALYZE 한 줄(93초 → 75초). 실제 병목은 meta의 공고별 상관 서브쿼리 2개(63초)라
--       한 번의 GROUP BY 집계로 바꿈(6.8초, 711건 n·win_rate 기존 값과 차이 0). 나머지 로직은 그대로.
CREATE OR REPLACE FUNCTION public.refresh_participant_dist()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_pnnos int;
BEGIN
  CREATE TEMP TABLE tmp_pn ON COMMIT DROP AS
    SELECT DISTINCT pn_no FROM bid_participants;
  ANALYZE tmp_pn;  -- m94: 통계 없으면 큰 표와의 조인 플랜이 나빠짐 (m93과 같은 원인)
  SELECT COUNT(*) INTO v_pnnos FROM tmp_pn;

  -- m90: 공고당 1행 배열로 저장
  DELETE FROM participant_dist_packed d USING tmp_pn t WHERE d.pn_no = t.pn_no;
  INSERT INTO participant_dist_packed (pn_no, buckets, cnts)
    SELECT g.pn_no, array_agg(g.bucket ORDER BY g.bucket), array_agg(g.cnt ORDER BY g.bucket)
    FROM (
      SELECT bp.pn_no, floor(bp.adj_rate / 0.01) * 0.01 AS bucket, COUNT(*)::int AS cnt
      FROM bid_participants bp JOIN tmp_pn t ON t.pn_no = bp.pn_no
      WHERE bp.adj_rate IS NOT NULL AND bp.adj_rate BETWEEN 80 AND 120
      GROUP BY bp.pn_no, floor(bp.adj_rate / 0.01) * 0.01
    ) g
    GROUP BY g.pn_no;

  DELETE FROM participant_dist_meta m USING tmp_pn t WHERE m.pn_no = t.pn_no;
  -- m94: 공고별 서브쿼리 2개 대신 한 번의 집계 (tmp_pn은 bid_participants에서 뽑았으니 모든 공고가 그룹에 나옴)
  INSERT INTO participant_dist_meta (pn_no, n, win_rate)
    SELECT bp.pn_no,
      COUNT(*) FILTER (WHERE bp.adj_rate BETWEEN 80 AND 120),
      MIN(bp.adj_rate) FILTER (WHERE bp.rank = 1)
    FROM bid_participants bp JOIN tmp_pn t ON t.pn_no = bp.pn_no
    GROUP BY bp.pn_no;
  RETURN v_pnnos;
END;
$function$;
