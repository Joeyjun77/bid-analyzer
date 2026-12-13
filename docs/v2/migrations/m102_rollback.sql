-- m102 되돌리기 — G2B 양식 수집을 하루 1회(07:00 KST, jobid 26)로 되돌린다.
-- 주의: 되돌리면 평일에 다시 밀린다(하루 약 210행 한계, 유입 150~240건).

SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname IN ('g2b_auto_daily_1310kst', 'g2b_auto_daily_2110kst');
