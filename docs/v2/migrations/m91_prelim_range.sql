-- m91: 예비가격 범위(±2%/±3%) 열·채우기·수집 함수 (2026-11-30)
-- 스펙: .scratch/prelim-range-passprob/spec.md §5.1·5.2·5.4, 계획 Task 2
-- 목적: 범위가 섞인 기관(조달청 지방청)·기록 부족 기관의 하한 통과 확률을 같은 범위 기록으로 계산하기 위한 재료.
--       표시 전용(Evaluator) — 추천 금액·opt_adj·안착안은 건드리지 않는다. apply_bssamt_batch(금액 재계산)는 재정의하지 않는다.
-- 되돌리기: m91_rollback.sql

-- 1) 열
ALTER TABLE public.bid_records     ADD COLUMN IF NOT EXISTS prelim_range smallint;
ALTER TABLE public.bid_predictions ADD COLUMN IF NOT EXISTS prelim_range smallint;
ALTER TABLE public.bid_predictions ADD COLUMN IF NOT EXISTS prelim_range_checked_at timestamptz;

-- 2) 과거 기록에 범위 붙이기: 같은 공고번호의 가장 최근 15개 예비가격 세트 폭(최고−최저)/기초금액
--    ≥4.6%p → 3, 3.0~4.6 → 2, 그 외·세트 없음 → NULL. 이미 값이 있는 행은 다시 쓰지 않는다(updated_at 보호).
CREATE OR REPLACE FUNCTION public.refresh_record_prelim_range()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_n integer;
BEGIN
  WITH x AS (
    SELECT r.id,
      (SELECT CASE WHEN q.w >= 4.6 THEN 3 WHEN q.w >= 3.0 THEN 2 END
       FROM (SELECT ((SELECT max(p) - min(p) FROM unnest(s.prices) p) / s.bssamt * 100) AS w
             FROM bid_prelim_sets s
             WHERE s.bid_ntce_no = split_part(r.pn_no, '-', 1) AND cardinality(s.prices) = 15 AND s.bssamt > 0
             ORDER BY s.id DESC LIMIT 1) q) AS rng
    FROM bid_records r
    WHERE r.prelim_range IS NULL AND r.ar1 IS NOT NULL AND r.pn_no IS NOT NULL
      AND r.od >= CURRENT_DATE - 1095
  )
  UPDATE bid_records r SET prelim_range = x.rng
  FROM x WHERE r.id = x.id AND x.rng IS NOT NULL;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END;
$$;

-- 3) 카드 범위 조회 대상: 개찰 전 대기 예측(출처 무관) 중 범위 없음·20시간 안에 확인 안 함. 나라장터 밖(한전·LH)은 제외.
CREATE OR REPLACE FUNCTION public.prelim_range_targets(p_limit integer)
RETURNS TABLE(id bigint, pn_no text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT p.id, p.pn_no FROM bid_predictions p
  WHERE p.match_status = 'pending' AND NOT COALESCE(p.is_cancelled, false)
    AND p.open_date > (now() AT TIME ZONE 'Asia/Seoul')::date
    AND p.prelim_range IS NULL AND p.pn_no IS NOT NULL
    AND COALESCE(p.at, '') NOT IN ('한전', 'LH')
    AND (p.prelim_range_checked_at IS NULL OR p.prelim_range_checked_at < now() - interval '20 hours')
  ORDER BY p.open_date, p.id LIMIT LEAST(GREATEST(p_limit, 1), 100)
$$;

-- 4) 범위 저장: p = [{notice_id|pred_id, range}]. range는 2|3|null(미확인이면 확인 시각만).
--    notice_id → 공고 범위 열(비어 있을 때만) + prediction_id로 연결된 대기 예측.
--    pred_id   → 그 예측(대기만). 매칭 행은 건드리지 않는다. 다른 열은 쓰지 않는다.
CREATE OR REPLACE FUNCTION public.apply_prelim_range_batch(p jsonb)
RETURNS TABLE(notices_set integer, preds_set integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  WITH e AS (
    SELECT NULLIF(x->>'notice_id','')::bigint AS nid, NULLIF(x->>'range','')::smallint AS rng
    FROM jsonb_array_elements(p) x WHERE x ? 'notice_id'
  ), u AS (
    UPDATE bid_notices n SET rsrvtn_prce_rng_bgn = '-' || e.rng, rsrvtn_prce_rng_end = '+' || e.rng
    FROM e WHERE n.id = e.nid AND e.rng IN (2, 3) AND n.rsrvtn_prce_rng_end IS NULL
    RETURNING n.id
  )
  SELECT count(*)::int INTO notices_set FROM u;

  WITH e AS (
    SELECT NULLIF(x->>'pred_id','')::bigint AS pid, NULL::bigint AS nid, NULLIF(x->>'range','')::smallint AS rng
    FROM jsonb_array_elements(p) x WHERE x ? 'pred_id'
    UNION ALL
    SELECT n.prediction_id, n.id, NULLIF(x->>'range','')::smallint
    FROM jsonb_array_elements(p) x JOIN bid_notices n ON n.id = NULLIF(x->>'notice_id','')::bigint
    WHERE x ? 'notice_id' AND n.prediction_id IS NOT NULL
  ), up AS (
    UPDATE bid_predictions pr SET
      prelim_range = CASE WHEN e.rng IN (2, 3) THEN e.rng ELSE pr.prelim_range END,
      prelim_range_checked_at = now()
    FROM e WHERE pr.id = e.pid AND pr.match_status = 'pending'
    RETURNING pr.id, pr.prelim_range
  )
  SELECT count(*) FILTER (WHERE up.prelim_range IS NOT NULL)::int INTO preds_set FROM up;
  RETURN NEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.refresh_record_prelim_range() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.prelim_range_targets(integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.apply_prelim_range_batch(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.refresh_record_prelim_range() TO service_role;
GRANT EXECUTE ON FUNCTION public.prelim_range_targets(integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.apply_prelim_range_batch(jsonb) TO service_role;

-- 5) 공고 목록 수집이 범위 열을 빈 값으로 덮지 않게(목록 API에는 범위 항목이 없다)
DO $m$ DECLARE d text := pg_get_functiondef('public.upsert_bid_notice(jsonb)'::regprocedure);
  a1 text := 'rsrvtn_prce_rng_bgn = EXCLUDED.rsrvtn_prce_rng_bgn,';
  a2 text := 'rsrvtn_prce_rng_end = EXCLUDED.rsrvtn_prce_rng_end,';
BEGIN
  IF (length(d) - length(replace(d, a1, ''))) / length(a1) <> 1 OR (length(d) - length(replace(d, a2, ''))) / length(a2) <> 1 THEN
    RAISE EXCEPTION 'm91: upsert_bid_notice 범위 갱신 줄을 정확히 한 번씩 찾지 못함';
  END IF;
  d := replace(d, a1, 'rsrvtn_prce_rng_bgn = COALESCE(EXCLUDED.rsrvtn_prce_rng_bgn, bid_notices.rsrvtn_prce_rng_bgn),');
  d := replace(d, a2, 'rsrvtn_prce_rng_end = COALESCE(EXCLUDED.rsrvtn_prce_rng_end, bid_notices.rsrvtn_prce_rng_end),');
  EXECUTE d;
END $m$;

-- 6) 매일 KST 07:50 — 06:00 결과 수집·07:20 순위 수집 뒤
SELECT cron.schedule('record_prelim_range_daily', '50 22 * * *', $c$ SELECT public.refresh_record_prelim_range(); $c$);
