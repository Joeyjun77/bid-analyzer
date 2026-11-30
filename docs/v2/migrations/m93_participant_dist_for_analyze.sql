-- m93: refresh_participant_dist_for 500(statement timeout) 해소
-- 원인: 새로 만든 임시 표 tmp_pn_for에 통계가 없어 플래너가 bid_participants(약 200만 행)와 Merge Join을 골라
--       공고 1건에 인덱스 50만 행을 훑음 → 함수 1회 13.8초 > authenticated statement_timeout 8초 → 57014(PostgREST 500).
--       2026-11-30 업로드 때 597회 실패(일배치가 보정).
-- 조치: 임시 표 생성 직후 ANALYZE 한 줄. 같은 작업 13.8초 → 39ms(롤백 측정). 나머지 로직은 그대로.
CREATE OR REPLACE FUNCTION public.refresh_participant_dist_for(p_pnnos text[])
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_cnt int;
BEGIN
  IF p_pnnos IS NULL OR array_length(p_pnnos, 1) IS NULL OR array_length(p_pnnos, 1) > 50 THEN
    RETURN 0;  -- 빈 입력 또는 과대 입력(업로드 1회 분량 초과) 거부
  END IF;

  CREATE TEMP TABLE tmp_pn_for ON COMMIT DROP AS
    SELECT DISTINCT bp.pn_no FROM bid_participants bp WHERE bp.pn_no = ANY(p_pnnos);
  ANALYZE tmp_pn_for;  -- m93: 통계 없으면 Merge Join으로 큰 표를 훑어 8초 제한 초과
  SELECT COUNT(*) INTO v_cnt FROM tmp_pn_for;
  IF v_cnt = 0 THEN RETURN 0; END IF;

  -- m90: 공고당 1행 배열로 저장
  DELETE FROM participant_dist_packed d USING tmp_pn_for t WHERE d.pn_no = t.pn_no;
  INSERT INTO participant_dist_packed (pn_no, buckets, cnts)
    SELECT g.pn_no, array_agg(g.bucket ORDER BY g.bucket), array_agg(g.cnt ORDER BY g.bucket)
    FROM (
      SELECT bp.pn_no, floor(bp.adj_rate / 0.01) * 0.01 AS bucket, COUNT(*)::int AS cnt
      FROM bid_participants bp JOIN tmp_pn_for t ON t.pn_no = bp.pn_no
      WHERE bp.adj_rate IS NOT NULL AND bp.adj_rate BETWEEN 80 AND 120
      GROUP BY bp.pn_no, floor(bp.adj_rate / 0.01) * 0.01
    ) g
    GROUP BY g.pn_no;

  DELETE FROM participant_dist_meta m USING tmp_pn_for t WHERE m.pn_no = t.pn_no;
  INSERT INTO participant_dist_meta (pn_no, n, win_rate)
    SELECT t.pn_no,
      COALESCE((SELECT COUNT(*) FROM bid_participants b
                WHERE b.pn_no = t.pn_no AND b.adj_rate IS NOT NULL AND b.adj_rate BETWEEN 80 AND 120), 0),
      (SELECT MIN(b.adj_rate) FROM bid_participants b
        WHERE b.pn_no = t.pn_no AND b.rank = 1 AND b.adj_rate IS NOT NULL)
    FROM tmp_pn_for t;

  RETURN v_cnt;
END;
$function$;
