-- m98: 개찰 전 업로드 대기 예측 3건의 안착안 메인 추천을 비워 앱 자동채움이 1위 겨냥 방식으로 다시 계산하게 한다 (2026-12-01)
-- 스펙: .scratch/main-rec-revert/spec.md §3 · 코드 a06d0d1 배포 확인(라이브 index-C2UEHjuH.js) 후 운영 적용 2026-12-01
-- 대상: source=file_upload, pending, open_date >= 오늘, bid1st_v2_src LIKE 'modeB(%' — id 18736·13718·15403 (개찰 12/17·12/24·2027-01-05).
--       매칭 행(안착안 157건)·개찰이 지난 대기 행(안착안 36건)은 건드리지 않는다. 적용 후 확인: 두 수치 그대로, 감사 기록 0.
-- 비운 열: bid1st_v2_adj/bid/win_prob/floor_safe/grain/src + 실격위험 스냅샷 disq_risk_pct/safe_bid/floor_risk_n/floor_risk_grain
--          (자동채움 App.jsx:940~ 은 bid1st_v2_* 만 다시 계산한다 — 95% 기준 스냅샷이 남지 않게 함께 비움, m63 전례).
-- 되돌리기: m98_rollback.sql (백업 표 bid_predictions_bak_m98, RLS·REVOKE)
DO $m98$
DECLARE n integer; n_upd integer;
BEGIN
  CREATE TABLE public.bid_predictions_bak_m98 AS
  SELECT id, bid1st_v2_adj, bid1st_v2_bid, bid1st_v2_win_prob, bid1st_v2_floor_safe, bid1st_v2_grain, bid1st_v2_src,
         disq_risk_pct, safe_bid, floor_risk_n, floor_risk_grain, own_score, now() AS backed_at
  FROM public.bid_predictions
  WHERE id IN (18736, 13718, 15403)
    AND source = 'file_upload' AND match_status = 'pending' AND open_date >= CURRENT_DATE
    AND bid1st_v2_src LIKE 'modeB(%';
  ALTER TABLE public.bid_predictions_bak_m98 ADD PRIMARY KEY (id);
  ALTER TABLE public.bid_predictions_bak_m98 ENABLE ROW LEVEL SECURITY;
  REVOKE ALL ON public.bid_predictions_bak_m98 FROM anon, authenticated;

  SELECT count(*) INTO n FROM public.bid_predictions_bak_m98;
  IF n <> 3 THEN RAISE EXCEPTION 'm98 대상이 3건이 아님: %', n; END IF;

  UPDATE public.bid_predictions p
  SET bid1st_v2_adj = NULL, bid1st_v2_bid = NULL, bid1st_v2_win_prob = NULL, bid1st_v2_floor_safe = NULL,
      bid1st_v2_grain = NULL, bid1st_v2_src = NULL,
      disq_risk_pct = NULL, safe_bid = NULL, floor_risk_n = NULL, floor_risk_grain = NULL
  FROM public.bid_predictions_bak_m98 b
  WHERE p.id = b.id AND p.match_status = 'pending';
  GET DIAGNOSTICS n_upd = ROW_COUNT;
  IF n_upd <> 3 THEN RAISE EXCEPTION 'm98 비운 건수가 3이 아님: %', n_upd; END IF;
END $m98$;
