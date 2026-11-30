-- m91 되돌리기 (2026-11-30)
SELECT cron.unschedule('record_prelim_range_daily');

DO $m$ DECLARE d text := pg_get_functiondef('public.upsert_bid_notice(jsonb)'::regprocedure);
BEGIN
  d := replace(d, 'rsrvtn_prce_rng_bgn = COALESCE(EXCLUDED.rsrvtn_prce_rng_bgn, bid_notices.rsrvtn_prce_rng_bgn),', 'rsrvtn_prce_rng_bgn = EXCLUDED.rsrvtn_prce_rng_bgn,');
  d := replace(d, 'rsrvtn_prce_rng_end = COALESCE(EXCLUDED.rsrvtn_prce_rng_end, bid_notices.rsrvtn_prce_rng_end),', 'rsrvtn_prce_rng_end = EXCLUDED.rsrvtn_prce_rng_end,');
  EXECUTE d;
END $m$;

DROP FUNCTION IF EXISTS public.apply_prelim_range_batch(jsonb);
DROP FUNCTION IF EXISTS public.prelim_range_targets(integer);
DROP FUNCTION IF EXISTS public.refresh_record_prelim_range();

ALTER TABLE public.bid_predictions DROP COLUMN IF EXISTS prelim_range_checked_at;
ALTER TABLE public.bid_predictions DROP COLUMN IF EXISTS prelim_range;
ALTER TABLE public.bid_records     DROP COLUMN IF EXISTS prelim_range;
-- 공고 범위 열(rsrvtn_prce_rng_*)은 m91 이전부터 있던 열이라 값만 남는다(비워도 무방).
