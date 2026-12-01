-- m97 되돌리기 (2026-12-01). 필요할 때만 수동 실행. 백업 표는 지우지 않는다.
BEGIN;
SET LOCAL statement_timeout = '30s';
UPDATE public.bid_records r
SET fr = b.fr_old
FROM public.bid_records_fr_bak_m97 b
WHERE r.id = b.id AND r.fr IS NOT DISTINCT FROM b.fr_new;   -- m97 이후 다시 바뀐 행은 건드리지 않는다
COMMIT;
