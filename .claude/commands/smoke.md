---
description: 배포 또는 DB 적용 직후 확인 — 운영 주소·배포 커밋, 주요 조회 함수(로그인 권한·8초), 수집 상태, 저장 누락, 4xx·5xx 로그를 읽기 전용으로 점검해 표로 보고.
---

당신은 배포·적용 직후 확인을 맡습니다. **읽기 전용입니다.** 코드·설정·DB를 바꾸지 않습니다. 아래 5개 항목을 순서대로 실행하고 실제 출력을 붙여 보고합니다. 실행하지 못한 항목은 PASS가 아니라 "미확인"으로 적습니다.

메인 세션이 실행합니다(서브에이전트는 DB에 접근하지 못한다).

## 1. 운영 주소와 배포 커밋
```bash
curl -s -o /dev/null -w "%{http_code}\n" https://bid-analyzer-pi.vercel.app
git rev-parse origin/main
ID=$(gh api "repos/Joeyjun77/bid-analyzer/deployments?sha=$(git rev-parse origin/main)&environment=Production" --jq '.[0].id')
gh api "repos/Joeyjun77/bid-analyzer/deployments/$ID/statuses" --jq '.[0].state'
```
- PASS: 200이고 방금 push한 커밋의 Production 배포 상태가 `success`.
- 배포 기록이 아직 없거나 진행 중이면 2~3분 뒤 한 번 더 본다. `failure`·`error`면 FAIL.
- DB만 적용하고 push가 없었으면 주소 200만 본다.

## 2. 주요 조회 함수 (로그인 권한, 8초)
`/db-check`의 D 방식으로 하나씩 실행한다. 판정도 같다(3초 미만 PASS, 3~8초 WARN, 8초 이상이나 오류 FAIL). 실행 시간과 `shared read`·`hit`를 적는다.
```sql
BEGIN;
SET LOCAL ROLE authenticated;
SET LOCAL statement_timeout = '8s';
EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM <함수>(<인자>);
ROLLBACK;
```
| 함수 | 인자 |
|---|---|
| `bid_records_sync_meta` | 없음 |
| `goyang_profile` | 없음(기본값) |
| `get_win_monitor` | 없음 |
| `get_participant_distribution` | `((SELECT canonical_ag FROM bid_records WHERE pn_no=(SELECT pn_no FROM participant_dist_meta LIMIT 1) LIMIT 1), 30, 0.01)` |

- **`get_win_strategy`는 실행하지 않는다.** 캐시가 5분 넘게 오래되면 `refresh_win_strategy_cache()`로 `win_strategy_cache`에 쓴다(2026-12-21 확인). 대신 캐시 나이만 읽는다: `SELECT count(*), max(computed_at) FROM win_strategy_cache;` — 판정 없이 값만 보고한다.
- 이 목록의 함수 정의가 바뀌었으면 실행 전에 쓰기 여부를 다시 확인한다(다른 함수를 `PERFORM`·호출하는 경우 포함). 쓰기가 있으면 뺀다.
- 이번에 바뀐 조회 함수가 목록에 없으면 추가로 실행한다.

## 3. 수집 상태
`/accuracy` 체크 12-b(`.claude/commands/accuracy.md`)의 쿼리와 해석을 그대로 쓰되 최근 3일만 본다. 당일 "실행 기록 없음" WARN은 아직 실행 시각 전이면 정상이다.

## 4. 저장 누락 (최근 3일)
```sql
SELECT d::date AS kst_day,
  (SELECT count(*) FROM bid_predictions p WHERE p.source='file_upload'
     AND (p.created_at AT TIME ZONE 'Asia/Seoul')::date=d::date) AS pred_new,
  (SELECT count(*) FROM bid_predictions p WHERE p.source='file_upload'
     AND (p.created_at AT TIME ZONE 'Asia/Seoul')::date=d::date
     AND NOT EXISTS (SELECT 1 FROM prediction_snapshot s WHERE s.pred_id=p.id)) AS pred_no_snapshot,
  (SELECT count(*) FROM participant_dist_meta m
     WHERE (m.refreshed_at AT TIME ZONE 'Asia/Seoul')::date=d::date
     AND NOT EXISTS (SELECT 1 FROM bid_details b WHERE b.pn_no=m.pn_no)) AS sucview_no_detail,
  (SELECT count(*) FROM bid_details b
     WHERE (b.created_at AT TIME ZONE 'Asia/Seoul')::date=d::date) AS detail_new
FROM generate_series((now() AT TIME ZONE 'Asia/Seoul')::date-2, (now() AT TIME ZONE 'Asia/Seoul')::date, '1 day') d
ORDER BY 1 DESC;
```
- `pred_no_snapshot` > 0 → FAIL (예측은 저장됐는데 스냅샷이 없다).
- `sucview_no_detail` > 0 → FAIL (SUCVIEW 분포는 갱신됐는데 상세가 없다, 87b807d 유형).
- `pred_new`·`detail_new`는 참고 수치다. 업로드가 없던 날은 0이 정상이다.
- shortcut: `refreshed_at`은 분포를 다시 계산하면 덮이므로 SUCVIEW 업로드 날짜와 다를 수 있다. 업로드한 날인데 `detail_new`가 0이면 FAIL로 보고 원인을 확인한다. `bid_participants`에 `created_at` 인덱스가 생기면 그 표 기준으로 바꾼다.

## 5. 배포 뒤 4xx·5xx 로그
Supabase 로그(`query_logs`)를 배포 시각부터 지금까지, 그리고 전날 같은 시간대로 두 번 조회해 비교한다.
```sql
select log_attributes['request.path'] as path, log_attributes['response.status_code'] as status,
       count(*) as n, max(timestamp) as last
from logs
where source='edge_logs' and toInt32OrZero(log_attributes['response.status_code']) >= 400
group by path, status order by n desc limit 20
```
- 5xx가 새로 생겼거나 전날 같은 시간대보다 4xx가 뚜렷이 늘었으면 FAIL. 세션 만료로 한 시각에 몰린 401은 정상으로 본다.
- Vercel 쪽 로그는 권한이 없으면 "미확인"으로 적는다.

## 판정과 보고
```
## 배포 직후 확인 (/smoke)
### 최종 판정: {PASS | WARN | FAIL}
| # | 항목 | 판정 | 근거(실제 출력) |
|---|---|---|---|
| 1 | 운영 주소·배포 커밋 | | |
| 2 | 조회 함수 | | 함수별 시간·shared read/hit |
| 3 | 수집 상태 | | |
| 4 | 저장 누락 | | |
| 5 | 4xx·5xx 로그 | | |
```
- 하나라도 FAIL이면 "완료"로 보고하지 않는다. 원인과 되돌리기 방법을 보고하고 사용자 결정을 기다린다. **자동으로 되돌리지 않는다.**
- 확인하지 못한 항목은 "미확인"으로 적는다.
