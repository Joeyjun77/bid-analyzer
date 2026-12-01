-- m96 되돌리기 (2026-12-01). 앱은 조회 실패 시 해당 표·줄만 숨기므로 순서 제약이 없다.
SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname = 'agency_win_prob_daily'; -- 예약이 없어도 실패하지 않게
DROP FUNCTION IF EXISTS public.get_win_monitor();
DROP FUNCTION IF EXISTS public.refresh_agency_win_prob();
DROP TABLE IF EXISTS public.own_companies;
DROP TABLE IF EXISTS public.agency_win_prob;
