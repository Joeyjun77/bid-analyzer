---
description: DB·권한·서버 함수 변경을 운영에 적용하기 직전 점검 — 비로그인 권한, RLS, search_path, 로그인 권한·8초 제한 실행, 호출 방식, 되돌리기를 PASS/WARN/FAIL로 보고. apply_migration 또는 Edge Function 배포 직전에 실행.
---

당신은 DB·서버 변경 적용 전 점검을 맡습니다. **운영 DB를 바꾸지 않습니다.** 아래 항목을 순서대로 실행하고 실제 출력을 붙여 보고합니다. 실행하지 못한 항목은 PASS가 아니라 "미확인"으로 적습니다.

메인 세션이 실행합니다. `deploy-gate`·`predict-architect` 서브에이전트는 DB에 접근하지 못하므로, 메인이 이 결과를 게이트에 전달합니다.

## 입력
- 바뀐(또는 적용할) 파일 목록과 마이그레이션 SQL
- 바뀐 함수 이름과 대표 인자 (D에서 씀)

## 경로별 적용 항목
| 바뀐 곳 | 적용 항목 |
|---|---|
| `docs/v2/migrations/`, `docs/migrations/`, `docs/agency-predictor/migrations/`, `db/`, `supabase/migrations/` | A·B·C·D·F |
| `supabase/functions/` (Edge Function) | A·B·C(함수가 DB 객체를 만들 때)·E·F |
| `api/` (Vercel 함수) | E만 |
| `src`의 `rpc/` 호출 줄 | D(호출하는 함수)·E |

## A. 비로그인 권한 (0행이어야 PASS, 1행 이상 FAIL)
```sql
SELECT p.oid::regprocedure
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public' AND p.prosecdef
  AND has_function_privilege('anon', p.oid, 'EXECUTE');
```
기준값 2026-12-21: SECURITY DEFINER 47개 중 anon 실행 가능 0개.

## B. RLS가 꺼진 표 (0행이어야 PASS, 1행 이상 FAIL)
```sql
SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND c.relkind IN ('r','p') AND NOT c.relrowsecurity;
```
기준값 2026-12-21: 0개.

## C. search_path 없는 SECURITY DEFINER (기준 목록보다 늘면 FAIL)
```sql
SELECT p.oid::regprocedure
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public' AND p.prosecdef
  AND NOT EXISTS (SELECT 1 FROM unnest(coalesce(p.proconfig,'{}')) c WHERE c LIKE 'search_path=%');
```
기준 목록 2026-12-21 (2개, 이 점검에서 고치지 않고 목록만 보고):
`refresh_floor_pass_daily(date,date,text,integer)`, `refresh_win_zone_daily(date,date)`.

## D. 로그인 사용자 권한·시간으로 실행
앱 제한은 authenticated 8초, anon 3초다. 관리자 권한으로 잰 시간은 근거가 되지 않는다.
```sql
BEGIN;
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"role":"authenticated","sub":"<시험 사용자 uuid>"}';
SET LOCAL statement_timeout = '8s';
EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM <바뀐 함수>(<대표 인자>);
ROLLBACK;
```
- 판정: 3초 미만 PASS, 3~8초 WARN, 8초 이상이나 오류 FAIL.
- 실행 시간과 함께 읽은 블록 수(`shared read`·`hit`)를 적는다. 메모리에 올라온 뒤에는 빨라 보인다(d57f8e1은 첫 접속에서만 실패했다).
- **새 함수·변경 함수**는 운영 적용 전에 같은 트랜잭션에서 만들고 실행한 뒤 ROLLBACK한다.
- 표를 오래 잠그는 DDL, 외부 호출을 하는 함수, 쓰기가 있는 함수는 이 방법을 쓰지 말고 사용자에게 먼저 묻는다.
- 시험 사용자: 전용 시험 계정의 uuid를 쓴다(계정은 사용자가 만든다). 계정이 아직 없으면 `sub`를 빼고 실행하고, 함수나 RLS가 `auth.uid()`를 쓰면 D를 "미확인"으로 보고한다.

## E. 호출 방식 (코드 읽기)
- RPC 인자를 URL 쿼리가 아니라 JSON body로 보내는가 (acad919)
- 실패를 빈 배열·기본값으로 숨기지 않고 화면이나 로그에 남기는가 (73333ee, acad919)

## F. 되돌리기
- `mNN_rollback.sql`이 있는가. 없으면 이유를 적는다(없다고 FAIL은 아니다. 이유도 없으면 WARN).

## 보고 형식
```
## DB 적용 전 점검 (/db-check)
### 최종 판정: {PASS | WARN | FAIL}
| 항목 | 판정 | 근거(실제 출력) |
|---|---|---|
| A 비로그인 권한 | | N행 |
| B RLS | | N행 |
| C search_path | | 목록, 기준 대비 증감 |
| D 로그인 권한 실행 | | 함수별 시간·shared read/hit |
| E 호출 방식 | | |
| F 되돌리기 | | 파일 이름 또는 없는 이유 |
```
- FAIL이 하나라도 있으면 적용하지 않는다. 원인을 보고하고 사용자 결정을 기다린다.
- 해당 없는 항목은 "해당 없음", 실행하지 못한 항목은 "미확인"으로 적는다.
