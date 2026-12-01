-- m96: 발주처별 실측 1순위율 표 + 분기 모니터링 (2026-12-01)
-- 스펙: .scratch/win-center-rec/spec.md §3.8~3.10, 계획 .scratch/win-center-rec/plan.md Task 1
-- 표시 전용(Evaluator). 추천값·예측 엔진은 건드리지 않는다.
-- 판정은 금액 공간: 낙찰 구간 = [실제 하한가, 1순위 금액). 그 기록의 실제 하한율 F=(하한가−A)/(예정가격−A)로
--   구간을 사정률 눈금에 옮겨 "그 눈금에 썼다면 낙찰 구간 안인가"를 본다. 저장 br1은 쓰지 않는다(자동 수집 행 오염).
-- 되돌리기: m96_rollback.sql

CREATE TABLE public.agency_win_prob (
  grain          text NOT NULL,            -- 'AG' 발주처(표본 40건 이상) | 'AT' 기관유형
  key            text NOT NULL,            -- canonical_ag 또는 at
  at             text,
  n              integer NOT NULL,         -- 최근 3년 판정 가능 기록
  n_12m          integer NOT NULL,         -- 그중 최근 1년
  n_my_12m       integer NOT NULL DEFAULT 0, -- 최근 1년 업로드 예측 수(참여 가능한 발주처 표시용)
  pc_med         numeric,                  -- 참가업체 중앙값
  center_adj     numeric,                  -- 발주처 사정률 평균(100 기준 %p)
  win_center_pct numeric,                  -- 한가운데 ±0.25%p에 고르게 썼을 때 건당 1순위율(%)
  win_anchor_pct numeric,                  -- 한가운데 +1.0~+1.3%p(안착안 자리)에 썼을 때
  excluded       boolean NOT NULL DEFAULT false, -- 참가 1,000곳 이상인데 1순위율이 0.5% 초과 — 낙찰 방식이 다를 가능성, 수치 숨김
  updated_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (grain, key)
);
ALTER TABLE public.agency_win_prob ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.agency_win_prob FROM PUBLIC, anon, authenticated;

CREATE TABLE public.own_companies (name text PRIMARY KEY);
ALTER TABLE public.own_companies ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.own_companies FROM PUBLIC, anon, authenticated;
INSERT INTO public.own_companies(name) VALUES ('태찬산업공사'), ('이룸일렉트릭');

CREATE OR REPLACE FUNCTION public.refresh_agency_win_prob()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_n integer;
BEGIN
  DELETE FROM agency_win_prob WHERE true;
  WITH r AS (
    -- 기관유형은 저장값(at) 대신 현재 분류기로 다시 계산 — 저장값에는 군부대가 지자체·기타로 남아 있다(m96c)
    SELECT COALESCE(canonical_ag, ag) AS ag, classify_agency_type(COALESCE(canonical_ag, ag)) AS at, pc, od, ar1 - 100 AS a,
           ((COALESCE(av,0) + (bp - COALESCE(av,0)) / NULLIF((floor_price - COALESCE(av,0)) / NULLIF(xp - COALESCE(av,0), 0), 0)) / ba - 1) * 100 AS b
    FROM bid_records
    WHERE ar1 IS NOT NULL AND COALESCE(is_excluded, false) = false AND od >= CURRENT_DATE - 1095
      AND ar1 BETWEEN 95 AND 105 AND ba > 0 AND floor_price > 0 AND bp >= floor_price AND xp > COALESCE(av,0)
      AND (floor_price - COALESCE(av,0)) / NULLIF(xp - COALESCE(av,0), 0) > 0.5
  ), v AS (
    SELECT * FROM r WHERE b >= a AND b - a < 1 AND at IS NOT NULL AND ag IS NOT NULL
  ), g AS (  -- 발주처·기관유형 두 단위를 한 번에
    SELECT 'AG' AS grain, ag AS key, max(at) AS at, avg(a) AS c FROM v GROUP BY ag
    UNION ALL
    SELECT 'AT', at, at, avg(a) FROM v GROUP BY at
  ), s AS (
    SELECT g.grain, g.key, g.at, g.c,
      count(*) AS n, count(*) FILTER (WHERE v.od >= CURRENT_DATE - 365) AS n_12m,
      percentile_cont(0.5) WITHIN GROUP (ORDER BY v.pc) AS pc_med,
      100 * avg(GREATEST(0, LEAST(v.b, g.c + 0.25) - GREATEST(v.a, g.c - 0.25)) / 0.5) AS wc,
      100 * avg(GREATEST(0, LEAST(v.b, g.c + 1.3) - GREATEST(v.a, g.c + 1.0)) / 0.3) AS wa
    FROM g JOIN v ON (g.grain = 'AG' AND v.ag = g.key) OR (g.grain = 'AT' AND v.at = g.key)
    GROUP BY g.grain, g.key, g.at, g.c
  ), my AS (
    SELECT COALESCE(canonical_ag, ag) AS ag, count(*) AS n FROM bid_predictions
    WHERE source = 'file_upload' AND created_at >= now() - interval '365 days' GROUP BY 1
  )
  INSERT INTO agency_win_prob(grain, key, at, n, n_12m, n_my_12m, pc_med, center_adj, win_center_pct, win_anchor_pct, excluded)
  SELECT s.grain, s.key, s.at, s.n, s.n_12m, COALESCE(my.n, 0), round(s.pc_med::numeric), round(s.c, 4), round(s.wc, 3), round(s.wa, 3),
         -- 발주처·기관유형 모두(LH·조달청 유형 평균도 해당). 화면에 쓰는 추천 자리 값(wa)도 함께 본다(m96c — 경기도·서울지방조달청).
         -- 참가 수가 비어 pc_med가 NULL이어도 갱신 전체가 실패하지 않게 false로 둔다.
         COALESCE(s.pc_med >= 1000 AND GREATEST(s.wc, s.wa) > 0.5, false)
  FROM s LEFT JOIN my ON s.grain = 'AG' AND my.ag = s.key
  WHERE s.grain = 'AT' OR s.n >= 40;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END;
$$;

-- 성과 탭·투찰 카드 조회(로그인 사용자). 분기 표는 호출 때 계산한다(최근 6개 분기).
--   expected = 개찰 전에 올렸고 이미 개찰일이 지난 업로드 예측 전부에 앱 메인 추천 자리 부근(win_anchor_pct)으로 투찰했다고 가정한 1순위율 합
--              (발주처 행이 있으면 그 값 — 숨김이면 0. 발주처 행이 없을 때만 기관유형 값, 그것도 숨김이면 0) — 회사 1곳 기준, 추적용
--              카드(winProb.js)와 같은 규칙: 숨김 발주처를 기관유형 평균으로 대신하지 않는다(m96c)
--   actual   = 그 분기에 자사가 1순위인 공고 수(같은 공고의 업로드·자동 수집 중복은 개찰일·금액으로 한 번만).
--              예측을 올리지 않은 공고의 1순위도 포함한다 — 사용자가 보려는 값이 분기 낙찰 건수이기 때문(화면 안내문에 명시)
CREATE OR REPLACE FUNCTION public.get_win_monitor()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  WITH q AS (
    SELECT (date_trunc('quarter', CURRENT_DATE) - (i || ' months')::interval)::date AS q0 FROM generate_series(0, 15, 3) i
  ), up AS (
    SELECT date_trunc('quarter', p.open_date)::date AS q0, count(*) AS uploads,
           sum(CASE WHEN a.key IS NOT NULL THEN CASE WHEN a.excluded THEN 0 ELSE a.win_anchor_pct END
                    WHEN t.key IS NOT NULL AND NOT t.excluded THEN t.win_anchor_pct ELSE 0 END) / 100 AS expected
    FROM bid_predictions p
    LEFT JOIN agency_win_prob a ON a.grain = 'AG' AND a.key = COALESCE(p.canonical_ag, p.ag)
    LEFT JOIN agency_win_prob t ON t.grain = 'AT' AND t.key = classify_agency_type(COALESCE(p.canonical_ag, p.ag))
    WHERE p.source = 'file_upload' AND NOT COALESCE(p.is_cancelled, false)
      AND p.open_date >= (SELECT min(q0) FROM q) AND p.open_date <= CURRENT_DATE  -- 아직 개찰하지 않은 공고는 기대에 넣지 않는다(실제와 같은 기간)
      AND (p.created_at AT TIME ZONE 'Asia/Seoul')::date <= p.open_date
    GROUP BY 1
  ), won AS (
    SELECT date_trunc('quarter', r.od)::date AS q0, count(DISTINCT (r.od, r.bp)) AS actual
    FROM bid_records r
    WHERE r.od >= (SELECT min(q0) FROM q) AND EXISTS (SELECT 1 FROM own_companies o WHERE r.co LIKE '%' || o.name || '%')
    GROUP BY 1
  )
  SELECT jsonb_build_object(
    'updated_at', (SELECT max(updated_at) FROM agency_win_prob),
    'agencies', COALESCE((SELECT jsonb_agg(to_jsonb(a) - 'updated_at') FROM agency_win_prob a), '[]'::jsonb),
    'quarters', (SELECT jsonb_agg(jsonb_build_object('q', q.q0, 'uploads', COALESCE(up.uploads, 0),
                   'expected', round(COALESCE(up.expected, 0)::numeric, 2), 'actual', COALESCE(won.actual, 0)) ORDER BY q.q0 DESC)
                 FROM q LEFT JOIN up USING (q0) LEFT JOIN won USING (q0))
  );
$$;

REVOKE ALL ON FUNCTION public.refresh_agency_win_prob() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.refresh_agency_win_prob() TO service_role;
REVOKE ALL ON FUNCTION public.get_win_monitor() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_win_monitor() TO authenticated, service_role;

-- 매일 KST 07:55 — 결과 수집(06:00·06:05)·범위 표시(07:50) 뒤
SELECT cron.schedule('agency_win_prob_daily', '55 22 * * *', $c$ SELECT public.refresh_agency_win_prob(); $c$);
