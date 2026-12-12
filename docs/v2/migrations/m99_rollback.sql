-- m99 되돌리기 — weekly_db_cleanup 을 m89 시점 정의로 되돌린다(공고·예비가격 삭제 규칙 제거).
-- 주의: 2026-12-12 에 이미 지운 행(공고 43,433 · 예비가격 세트 165,104)은 이 파일로 복구되지 않는다. 나라장터에서 다시 받아야 한다.

CREATE OR REPLACE FUNCTION public.weekly_db_cleanup()
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'net', 'cron'
AS $function$
DECLARE
  v_raw int; v_raw_nt int; v_part int; v_part2 int; v_log int; v_net int; v_cron int;
BEGIN
  -- 기존: 전체 raw_json 90일
  UPDATE public.bid_notices SET raw_json = NULL
  WHERE raw_json IS NOT NULL
    AND COALESCE(api_fetched_at, created_at) < now() - interval '90 days';
  GET DIAGNOSTICS v_raw = ROW_COUNT;

  -- m48-①: 비대상 공고는 개찰 30일 경과 시 raw_json 조기 정리
  UPDATE public.bid_notices SET raw_json = NULL
  WHERE raw_json IS NOT NULL AND is_target = false
    AND od IS NOT NULL AND od < now() - interval '30 days';
  GET DIAGNOSTICS v_raw_nt = ROW_COUNT;

  -- m48-②: 참여 원시행 90일 윈도우 (meta에 구워진 공고만 — 영구층 보장 후 prune)
  DELETE FROM public.bid_participants bp
  WHERE bp.created_at < now() - interval '90 days'
    AND EXISTS (SELECT 1 FROM public.participant_dist_meta m WHERE m.pn_no = bp.pn_no);
  GET DIAGNOSTICS v_part = ROW_COUNT;

  -- m87: 개찰 90일 경과 공고도 정리 (재업로드로 created_at이 새로 찍혀도 남지 않게)
  DELETE FROM public.bid_participants bp
  USING (
    SELECT d.pn_no FROM (SELECT DISTINCT pn_no FROM public.bid_participants) d
    WHERE EXISTS (SELECT 1 FROM public.participant_dist_meta m WHERE m.pn_no = d.pn_no)
      AND (SELECT max(r.od) FROM public.bid_records r WHERE r.pn_no = d.pn_no) < CURRENT_DATE - 90
  ) old
  WHERE bp.pn_no = old.pn_no;
  GET DIAGNOSTICS v_part2 = ROW_COUNT;

  -- m89: 수집 로그 90일 (v_collect_health 15일, rank_targets 2시간만 본다)
  DELETE FROM public.api_ingestion_log WHERE ingested_at < now() - interval '90 days';
  GET DIAGNOSTICS v_log = ROW_COUNT;

  DELETE FROM net._http_response WHERE created < now() - interval '2 days';
  GET DIAGNOSTICS v_net = ROW_COUNT;

  DELETE FROM cron.job_run_details WHERE end_time < now() - interval '7 days';
  GET DIAGNOSTICS v_cron = ROW_COUNT;

  RETURN format('raw_json90=%s raw_json_nontarget30=%s participants_pruned=%s participants_pruned_open90=%s api_log90=%s net=%s cron=%s',
                v_raw, v_raw_nt, v_part, v_part2, v_log, v_net, v_cron);
END;
$function$;
