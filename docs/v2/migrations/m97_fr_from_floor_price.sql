-- m97: 저장된 낙찰하한율 bid_records.fr 을 낙찰하한가 역산값으로 정정 (2026-12-01)
-- 스펙: .scratch/fr-from-floor/spec.md · 적용: 2026-12-01 (7,716행 = R1 7,501 + R2 215, 엑셀 대조 일치 11,804 → 13,230 / 13,248)
-- 목적: fr 은 업로드 때 요율표로 한 번 계산해 저장한 값이라 실제 요율과 다른 행이 있다.
--       같은 행의 floor_price(원본 파일 값)는 맞으므로 그 값을 역산해 fr 을 바로잡는다.
--       표시·챗 답변용 데이터 정정 — 예측(pred_floor_rate)·채점(floor_price)·요율표(RATE_TABLE)·bid_predictions 는 건드리지 않는다.
-- 제외: UPDATE 때 tg_set_era_v2 가 era_v2 를 다시 계산하므로, 저장된 era_v2 가 규칙과 다른 행(군시설 132건)은
--       fr 외의 값이 함께 바뀌지 않도록 이번 정정에서 뺀다. canonical_ag 가 빈 행도 같은 이유로 뺀다(대상 중 0건).
-- 되돌리기: m97_rollback.sql (백업 표 bid_records_fr_bak_m97)
-- DO 블록 하나라 전부 성공하거나 전부 취소된다.

DO $m97$
DECLARE n integer; n1 integer; n_upd integer;
BEGIN
  SET LOCAL statement_timeout = '30s';

  -- 1) 바꿀 행과 새 값을 백업 표에 확정 (스냅샷 표는 만들자마자 잠근다)
  CREATE TABLE public.bid_records_fr_bak_m97 AS
  WITH t AS (
    SELECT id, fr, at, od, era_v2, canonical_ag,
           (at IN ('조달청','지자체','교육청','한전','LH','군시설','수자원공사')) AS known,
           (COALESCE(ep,0) >= CASE WHEN at = '지자체' THEN 3e11 ELSE 1e11 END) AS over_max,
           get_floor_rate_db(at, COALESCE(ep,0), od) AS tbl,
           CASE WHEN floor_price > 0 AND xp > 0 AND xp - COALESCE(av,0) > 0
                THEN (floor_price - COALESCE(av,0)) / (xp - COALESCE(av,0)) * 100 END AS imp
    FROM public.bid_records
    WHERE fr IS NOT NULL
  ), u AS (
    SELECT *, (SELECT s FROM unnest(ARRAY[79.995,81.995,83.495,84.745,85.495,86.745,87.495,87.745,88.745,89.745]) s
               WHERE abs(s - imp) < 0.003 LIMIT 1) AS snap
    FROM t
  )
  SELECT id, fr AS fr_old,
         COALESCE(snap, tbl) AS fr_new,
         CASE WHEN snap IS NOT NULL THEN 'R1' ELSE 'R2' END AS rule,   -- R1 하한가 역산, R2 요율표(하한가 없음)
         now() AS backed_at
  FROM u
  WHERE (snap IS NOT NULL OR (imp IS NULL AND known AND NOT over_max))   -- 판단 불가 행은 손대지 않는다
    AND COALESCE(snap, tbl) IS DISTINCT FROM fr
    -- 트리거 부수 효과가 없는 행만: era_v2 가 이미 규칙과 같고 canonical_ag 가 채워져 있음
    AND era_v2 IS NOT DISTINCT FROM (CASE WHEN at IS NULL OR od IS NULL THEN NULL
          WHEN at IN ('지자체','교육청') AND od < DATE '2025-07-01' THEN 'legacy'
          WHEN at IN ('지자체','교육청') THEN 'current'
          WHEN od < DATE '2026-01-30' THEN 'legacy' ELSE 'current' END)
    AND canonical_ag IS NOT NULL AND canonical_ag <> '';

  ALTER TABLE public.bid_records_fr_bak_m97 ADD PRIMARY KEY (id);
  ALTER TABLE public.bid_records_fr_bak_m97 ENABLE ROW LEVEL SECURITY;
  REVOKE ALL ON public.bid_records_fr_bak_m97 FROM anon, authenticated;

  -- 2) 건수 가드: 사전 조회(2026-12-01) 7,716 (R1+R2, era_v2 부수 효과 132건 제외). 크게 다르면 전부 취소.
  SELECT count(*), count(*) FILTER (WHERE rule = 'R1') INTO n, n1 FROM public.bid_records_fr_bak_m97;
  IF n NOT BETWEEN 7400 AND 8000 THEN
    RAISE EXCEPTION 'm97 대상 건수가 사전 조회와 다름: 전체 %, R1 % (기대 7,716)', n, n1;
  END IF;

  -- 3) 정정
  UPDATE public.bid_records r
  SET fr = b.fr_new
  FROM public.bid_records_fr_bak_m97 b
  WHERE r.id = b.id AND r.fr IS NOT DISTINCT FROM b.fr_old;
  GET DIAGNOSTICS n_upd = ROW_COUNT;
  IF n_upd <> n THEN
    RAISE EXCEPTION 'm97 정정 건수(%)가 백업 건수(%)와 다름', n_upd, n;
  END IF;
  RAISE NOTICE 'm97: % 행 정정 (R1 %)', n_upd, n1;
END $m97$;

-- 적용 후 확인 (조회만)
-- SELECT rule, count(*) FROM public.bid_records_fr_bak_m97 GROUP BY 1;
-- SELECT count(*) FROM public.bid_records r JOIN public.bid_records_fr_bak_m97 b USING (id) WHERE r.fr IS DISTINCT FROM b.fr_new;  -- 0
