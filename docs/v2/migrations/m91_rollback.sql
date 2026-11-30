-- m91 되돌리기 (2026-11-30)
-- ⚠ 순서: 앱이 bid_records.prelim_range를 불러온다(src/lib/supabase.js BID_RECORDS_COLS). 열을 먼저 지우면 기록 조회가 400으로 깨진다.
--    ① 앱 커밋 53d8f0b(열 목록·passKeyOf)를 되돌려 배포 → ② fn-collect-bssamt를 v3으로 되돌려 배포(없는 함수를 부르지 않게) → ③ 이 파일 실행.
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
