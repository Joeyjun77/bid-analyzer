-- m99 (2026-12-12) DB 보존 기간 정리 — 스펙 .scratch/db-retention/spec.md
-- 무료 요금제 한도(약 477MiB) 대응. 쓰이지 않는 오래된 자료만 지운다. bid_records 는 건드리지 않는다.
--
-- 1회 실행분 (2026-12-12 14:07 UTC 운영 적용, execute_sql):
--   ① 공고: 비대상 · 개찰 90일 지남 · 경기 아님 · 고양 기관 아님 · 예측/참여/결과 연결 없음 · 즐겨찾기 없음 → 43,433행 삭제
--   ② 예비가격 세트: 개찰 1년 지남 · 대응 개찰 결과(bid_records) 없음 → 165,104행 삭제
--      (스펙 초안의 "고양 연결·꼬리표 대기 제외"보다 좁힘 — predict-architect 지적 반영: 개찰 결과가 있는 세트는 전부 남긴다)
--   ③ VACUUM (FULL, ANALYZE) bid_notices; VACUUM (FULL, ANALYZE) bid_prelim_sets;  -- 한 번에 하나씩, 트랜잭션 밖
--   앞서 REINDEX INDEX CONCURRENTLY 7개(색인 재구성)로 452 → 423.8MiB, 이 정리로 → 최종 크기는 메모 참조
--
-- 아래는 같은 두 규칙을 주간 정리(weekly_db_cleanup, 일 17:30 UTC)에 넣는 부분. 되돌리기: m99_rollback.sql

CREATE OR REPLACE FUNCTION public.weekly_db_cleanup()
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'net', 'cron'
AS $function$
DECLARE
  v_raw int; v_raw_nt int; v_part int; v_part2 int; v_log int; v_net int; v_cron int; v_notice int; v_prelim int;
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

  -- m99-①: 비대상·비경기 공고는 개찰 90일 경과 시 삭제.
  -- 경기(g2b_auto_compare_report·엑셀 양식 보충), 고양 기관(v_goyang_notices·goyang_base), 예측·참여·결과 연결, 즐겨찾기(FK CASCADE)는 남긴다.
  DELETE FROM public.bid_notices n
  WHERE n.is_target = false AND n.od < now() - interval '90 days' AND n.reg NOT ILIKE '%경기%'
    AND n.prediction_id IS NULL AND n.participated IS NOT TRUE AND n.matched_record_id IS NULL
    AND NOT EXISTS (SELECT 1 FROM public.user_notice_favorites f WHERE f.notice_id = n.id)
    AND NOT EXISTS (SELECT 1 FROM public.goyang_org_master m WHERE m.ag_code = n.ag_code);
  GET DIAGNOSTICS v_notice = ROW_COUNT;

  -- m99-②: 개찰 1년 지났고 대응 개찰 결과가 없는 예비가격 세트 삭제.
  -- 개찰 결과가 있는 세트는 전부 남긴다(prelim_range 꼬리표·goyang_base가 읽음). LIKE는 pn_no 패턴 색인을 타기 위한 것.
  DELETE FROM public.bid_prelim_sets s
  WHERE s.openg_dt < now() - interval '365 days'
    AND NOT EXISTS (SELECT 1 FROM public.bid_records r
                    WHERE r.pn_no LIKE s.bid_ntce_no || '%' AND split_part(r.pn_no, '-', 1) = s.bid_ntce_no);
  GET DIAGNOSTICS v_prelim = ROW_COUNT;

  RETURN format('raw_json90=%s raw_json_nontarget30=%s participants_pruned=%s participants_pruned_open90=%s api_log90=%s net=%s cron=%s notices_nontarget90=%s prelim_norecord365=%s',
                v_raw, v_raw_nt, v_part, v_part2, v_log, v_net, v_cron, v_notice, v_prelim);
END;
$function$;
