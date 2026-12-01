-- m98 되돌리기 (2026-12-01). 필요할 때만 수동 실행. 백업 표는 지우지 않는다.
-- ⚠ 코드가 a06d0d1(1위 겨냥) 그대로면 자사 점수 변경 시 자동채움이 다시 1위 겨냥 값으로 덮는다 — 안착안으로 완전히 돌아가려면 git revert a06d0d1 배포가 먼저다.
-- 아직 대기 중인 행만 되돌린다(매칭된 뒤에는 보호 트리거가 막고, 막는 것이 맞다).
BEGIN;
UPDATE public.bid_predictions p
SET bid1st_v2_adj = b.bid1st_v2_adj, bid1st_v2_bid = b.bid1st_v2_bid, bid1st_v2_win_prob = b.bid1st_v2_win_prob,
    bid1st_v2_floor_safe = b.bid1st_v2_floor_safe, bid1st_v2_grain = b.bid1st_v2_grain, bid1st_v2_src = b.bid1st_v2_src,
    disq_risk_pct = b.disq_risk_pct, safe_bid = b.safe_bid, floor_risk_n = b.floor_risk_n, floor_risk_grain = b.floor_risk_grain
FROM public.bid_predictions_bak_m98 b
WHERE p.id = b.id AND p.match_status = 'pending';
COMMIT;
