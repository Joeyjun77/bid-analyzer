-- m103: 자사 투찰 대장 표 (2026-12-13)
-- 스펙: .scratch/my-bid-ledger/spec.md §5, 계획 .scratch/my-bid-ledger/plan.md Task 1
-- 인포21C "나의투찰성향" 엑셀 한 행 = 이 표 한 행. 표시·엑셀 이어 쓰기 전용 — 예측 엔진·bid_records와 무관.
-- 글자 열(*_text, od)은 엑셀에 들어갈 원문 모양 그대로 둔다. 화면용 숫자는 읽을 때 앞부분을 뽑는다.
-- 정책은 bid_details와 같은 식(읽기 authenticated, 넣기·고치기 로그인 사용자). 삭제 정책은 없다(앱에 지우는 기능 없음).
-- 되돌리기: m103_rollback.sql

CREATE TABLE public.my_bid_ledger (
  company        text NOT NULL,           -- own_companies.name (1차는 태찬산업공사만)
  pn_no          text NOT NULL,           -- 입찰공고번호
  seq_no         integer,                 -- 사용자 엑셀의 번호(자체 일련번호, 최신일수록 큼)
  pn             text,                    -- 공고명
  ag             text,                    -- 발주처
  cat            text,                    -- 업종
  od             text,                    -- 개찰일 원문 'yy-mm-dd hh:mm'
  od_date        date,                    -- 정렬·거르기용
  ba             numeric,                 -- 예비기초금액
  av             numeric,                 -- A값
  xp             numeric,                 -- 예정가격
  raw_cost       numeric,                 -- 순공사원가
  ar1_text       text,                    -- 발주처사정율 원문 '99.5347 (-0.4652)'
  own_adj_text   text,                    -- (자사) 사정율 원문
  dev_text       text,                    -- 사정율편차
  fr_text        text,                    -- 투찰율
  own_ratio_text text,                    -- (자사) 입찰가/기초가
  own_bid        numeric,                 -- (자사) 입찰금액
  bp             numeric,                 -- 1순위금액
  bp_diff        numeric,                 -- 1순위금액차
  floor_price    numeric,                 -- 낙찰하한가
  floor_diff     numeric,                 -- 낙찰하한금액차
  own_rank       integer,                 -- 자사순위(음수 = 하한 미달, 인포21C 값 그대로)
  co             text,                    -- 1순위업체
  co_no          text,                    -- 1순위업체 사업자번호
  win_adj_text   text,                    -- 1순위 사정율 원문
  source         text NOT NULL CHECK (source IN ('myres', 'seed_xlsx')),
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company, pn_no)
);
CREATE INDEX my_bid_ledger_od_idx ON public.my_bid_ledger (company, od_date DESC, pn_no);

ALTER TABLE public.my_bid_ledger ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.my_bid_ledger FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.my_bid_ledger TO authenticated;

CREATE POLICY ledger_select_auth ON public.my_bid_ledger FOR SELECT TO authenticated USING (true);
CREATE POLICY ledger_insert_auth ON public.my_bid_ledger FOR INSERT TO authenticated WITH CHECK (auth.uid() IS NOT NULL);
CREATE POLICY ledger_update_auth ON public.my_bid_ledger FOR UPDATE TO authenticated USING (auth.uid() IS NOT NULL) WITH CHECK (auth.uid() IS NOT NULL);
