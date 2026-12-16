---
description: 인포21C 자료 네 가지(나의투찰성향·복수예가·낙찰 결과·입찰서류함)를 받아 앱에 올린다 — 2026-12-15에 실제로 돌려 확인한 순서와 코드. "인포21 자료 올려줘" 요청 시 사용.
---

인포21C 자료를 받아 라이브 앱(https://bid-analyzer-pi.vercel.app)에 올린다. **코드는 바꾸지 않는다.** 아래 순서와 코드를 그대로 쓴다 — 새로 짜면 12/15의 실패가 되풀이된다(맨 아래 "실패했던 것").

도구: Playwright 플러그인(`browser_run_code_unsafe`, `browser_file_upload`), Supabase `execute_sql`(SELECT만).

## 지켜야 할 것
- 로그인은 사용자가 한다. 인포21C나 앱이 로그인 화면이면 멈추고 그 창에서 로그인해 달라고 요청한다(비밀번호 입력·저장 금지).
- 받는 폴더는 `.playwright-mcp/info21/`(git 제외). 끝나면 지운다. 사용자 내려받기 폴더는 건드리지 않는다.
- 회사는 태찬산업공사(`officeno=1282919297`)만. 낙찰서류함(`/mybox/suc`) 엑셀은 16열이라 쓰지 않는다.
- 코드 안의 `p`는 인포21C 탭, `app`은 앱 탭이다. `browser_run_code_unsafe`의 `page`는 "지금 탭"이라 믿지 않는다. `require`·`fs`는 못 쓴다.

## 0. 기간 정하기
```sql
select max(od_date) from my_bid_ledger;
```
`FROM` = 그 날짜에서 3일 전(겹치게), `TO` = 오늘. 아래 코드의 `FROM`·`TO`를 바꿔 쓴다.

## 1. 나의투찰성향 받기
```js
async (page) => {
  const FROM = '2026-12-08', TO = '2026-12-15';
  const p = page.context().pages().find(x => x.url().includes('info21c'));
  if (!p) return { stop: '인포21C 탭 없음 — 사용자에게 로그인 요청' };
  const h = d => d.accept().catch(() => {}); p.on('dialog', h);
  const base = 'D:/2026_project/bid-analyzer/.playwright-mcp/info21/';
  const rows = []; let total = null, files = 0;
  for (let n = 1; n <= 20; n++) {
    await p.goto(`https://web.info21c.net/mybox/myres?page=${n}&pagesize=100&date_type=constdt&date_start=${FROM}&date_end=${TO}&officeno=1282919297`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    if (await p.locator('input[type=password]').count()) { p.off('dialog', h); return { stop: '로그인 화면 — 사용자에게 로그인 요청' }; }
    if (!await p.waitForSelector('a[href*="/suc/view/con/"]', { timeout: 10000 }).catch(() => null)) break;
    const pg = await p.evaluate(() => ({ office: document.querySelector('input[name=officeno]:checked')?.value, total: (document.body.innerText.match(/총\s*[\d,]+\s*건/) || [null])[0], rows: [...document.querySelectorAll('tr')].map(tr => { const a = tr.querySelector('a[href*="/suc/view/con/"]'); if (!a) return null; const tds = [...tr.querySelectorAll('td')].map(td => td.innerText.trim()); return { href: a.href, pn: tds[1].split(/\s+/).pop() }; }).filter(Boolean) }));
    if (pg.office !== '1282919297') { p.off('dialog', h); return { stop: '회사 선택이 다름', office: pg.office }; }
    total = pg.total;
    const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 30000 }), p.locator('button.btn-excel').first().click()]);
    await dl.saveAs(base + `myres/myres_p${n}.xlsx`); files++;
    rows.push(...pg.rows);
    if (pg.rows.length < 100) break;
  }
  p.off('dialog', h);
  return { total, listRows: rows.length, files };
}
```
`total`의 건수와 `listRows`가 같아야 한다.

## 2. 앱을 새로 열고 나의투찰성향 올리기
앱을 올릴 때마다 **먼저 새로 고치고 실패한 응답이 0인지** 본다(오래 열어 둔 탭은 로그인 표가 만료돼 401, 이어 DB 시간 초과 500이 난 적이 있다). `bad`가 비어 있지 않으면 한 번 더 실행한다.
```js
async (page) => {
  const FILES = ['myres/myres_p1.xlsx', 'myres/myres_p2.xlsx'];   // 이번에 올릴 파일
  const DONE = /\[대장\]/;                                        // 드롭존 끝 표시: 대장은 /\[대장\]/, 복수예가·낙찰 결과는 /업로드 완료/
  const base = 'D:/2026_project/bid-analyzer/.playwright-mcp/info21/';
  const app = page.context().pages().find(x => x.url().includes('bid-analyzer-pi.vercel.app')) || page;
  const bad = []; const onResp = r => { if (r.status() >= 400) bad.push(r.status() + ' ' + r.url().replace(/^https:\/\/[^/]+/, '').split('?')[0]); };
  app.on('response', onResp);
  await app.goto('https://bid-analyzer-pi.vercel.app/', { waitUntil: 'domcontentloaded', timeout: 40000 });
  await app.waitForTimeout(5000);
  await app.waitForFunction(() => !/동기화 중/.test(document.body.innerText), null, { timeout: 120000 }).catch(() => {});
  await app.waitForTimeout(3000);
  app.off('response', onResp);
  if (await app.locator('input[type=password]').count()) return { stop: '앱 로그인 화면 — 사용자에게 로그인 요청' };
  if (bad.length) return { stop: '앱을 여는 중 실패한 응답 — 다시 실행', bad };
  await app.locator('button', { hasText: /^데이터/ }).first().click();
  await app.waitForSelector('#fi', { state: 'attached', timeout: 10000 });
  await app.locator('#fi').setInputFiles(FILES.map(f => base + f));
  const t0 = Date.now();
  await app.waitForFunction(() => /처리 중\.\.\./.test(document.body.innerText), null, { timeout: 15000 }).catch(() => {});
  await app.waitForFunction(re => !/처리 중\.\.\./.test(document.body.innerText) && new RegExp(re).test(document.body.innerText), DONE.source, { timeout: 480000 }).catch(() => {});
  await app.waitForTimeout(1500);
  const leaf = await app.evaluate(() => [...document.querySelectorAll('div,li,span')].filter(e => e.children.length === 0).map(e => e.textContent.trim()).filter(Boolean));
  return { sec: Math.round((Date.now() - t0) / 1000), ok: leaf.filter(t => /^✓/.test(t)).length, notOk: leaf.filter(t => /\.xlsx/.test(t) && !/^✓/.test(t)).map(t => t.slice(0, 140)), msg: leaf.filter(t => /\[대장\]|업로드 완료/.test(t)).slice(0, 4).map(t => t.slice(0, 140)) };
}
```
기대: 파일마다 `[대장] 새 N건 · 갱신 M건`.

## 3. 복수예가 — 빠진 공고 찾아 받기
```sql
select string_agg(pn_no, ',') from my_bid_ledger l
where od_date >= '<FROM>' and not exists (select 1 from bid_details d where d.pn_no = l.pn_no);
```
결과를 `WANT`에 넣는다(없으면 이 단계는 건너뛴다). **상세 화면 주소는 목록의 링크를 그대로 쓴다** — 숫자 id만 잘라 쓰면 안 된다.
```js
async (page) => {
  const FROM = '2026-12-08', TO = '2026-12-15';
  const WANT = new Set('공고번호1,공고번호2'.split(','));
  const p = page.context().pages().find(x => x.url().includes('info21c'));
  let dlg = null; const h = async d => { dlg = d.message().slice(0, 60); await d.accept().catch(() => {}); }; p.on('dialog', h);
  const base = 'D:/2026_project/bid-analyzer/.playwright-mcp/info21/';
  const cand = [];
  for (let n = 1; n <= 20; n++) {
    await p.goto(`https://web.info21c.net/mybox/myres?page=${n}&pagesize=100&date_type=constdt&date_start=${FROM}&date_end=${TO}&officeno=1282919297`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    if (!await p.waitForSelector('a[href*="/suc/view/con/"]', { timeout: 10000 }).catch(() => null)) break;
    const rows = await p.evaluate(() => [...document.querySelectorAll('tr')].map(tr => { const a = tr.querySelector('a[href*="/suc/view/con/"]'); if (!a) return null; const tds = [...tr.querySelectorAll('td')].map(td => td.innerText.trim()); return { href: a.href, pn: tds[1].split(/\s+/).pop() }; }).filter(Boolean));
    cand.push(...rows.filter(r => WANT.has(r.pn)));
    if (rows.length < 100) break;
  }
  const ok = [], problems = [];
  for (const m of cand) {
    dlg = null;
    try {
      await p.goto(m.href, { waitUntil: 'domcontentloaded', timeout: 20000 });
      const btn = await p.waitForSelector('button.excel-btn', { timeout: 8000 }).catch(() => null);
      if (!btn || dlg) { problems.push(`${m.pn} 없음: ${dlg || '버튼 없음'}`); continue; }
      const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 20000 }), btn.click()]);
      await dl.saveAs(base + 'sucview/' + m.pn + '.xlsx'); ok.push(m.pn);
    } catch (e) { problems.push(`${m.pn} 실패: ${String(e.message).slice(0, 60)}`); }
  }
  p.off('dialog', h);
  return { want: WANT.size, found: cand.length, notInList: [...WANT].filter(x => !cand.some(c => c.pn === x)), ok, problems };
}
```
40건에 약 90초. `ok`의 공고번호가 올릴 파일 이름이다(`sucview/<공고번호>.xlsx`). `notInList`는 기간 밖 공고 — 기간을 넓혀 다시 받는다.

## 4. 낙찰 결과 받기
```js
async (page) => {
  const FROM = '2026-12-08', TO = '2026-12-15';
  const p = page.context().pages().find(x => x.url().includes('info21c'));
  const h = d => d.accept().catch(() => {}); p.on('dialog', h);
  const out = []; let total = null;
  for (let n = 1; n <= 30; n++) {
    await p.goto(`https://web.info21c.net/suc/con?bidtype=con&division=1&bid_suc=suc&search_type=config&mode=None&page=${n}&pageSize=100&conlevel=None&word_type=all&config_date_column=constdt&config_from_date=${FROM}&config_to_date=${TO}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await p.waitForTimeout(2500);
    const info = await p.evaluate(() => ({ total: (document.body.innerText.match(/총\s*[\d,]+\s*건/) || [null])[0], preset: /맞춤설정1/.test(document.body.innerText) }));
    total = info.total; const cnt = Number((total || '').replace(/[^\d]/g, ''));
    if (!cnt || (n - 1) * 100 >= cnt) break;
    if (!info.preset) { p.off('dialog', h); return { stop: '맞춤설정1이 아님 — 24열 양식이 아닐 수 있음' }; }
    const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 30000 }), p.locator('button', { hasText: /^\s*엑셀\s*$/ }).first().click()]);
    await dl.saveAs(`D:/2026_project/bid-analyzer/.playwright-mcp/info21/suc/suc_p${n}.xlsx`); out.push(`suc/suc_p${n}.xlsx`);
  }
  p.off('dialog', h);
  return { total, files: out };
}
```
복수예가(`sucview/…`)와 낙찰 결과(`suc/…`) 파일을 한데 모아 **2번 코드로**(`FILES`만 바꾸고 `DONE = /업로드 완료/`) 올린다. 46개에 약 2분 30초. 기대: `notOk` 빈 배열, 복수예가는 `[상세] … 예가15개 + 참여N건`, 낙찰 결과는 `[XLSX] N건`.

## 5. 입찰서류함 받기·올리기
투찰마감 **오늘부터** 16일치를 받는다(사용자 결정 12/15: 오늘 마감분도 포함).
```js
async (page) => {
  const DAYS = ['2026/12/15', '2026/12/16'];   // 오늘부터 16일
  const p = page.context().pages().find(x => x.url().includes('info21c'));
  const h = d => d.accept().catch(() => {}); p.on('dialog', h);
  const out = [];
  for (const d of DAYS) {
    let err = null;
    for (let t = 0; t < 2; t++) {   // 화면이 덜 열린 채 누르면 내려받기가 취소된다 — 한 번 더 시도
      try {
        await p.goto(`https://web.info21c.net/mybox/bid?selected_d=${encodeURIComponent(d)}&selected_col=closedt`, { waitUntil: 'load', timeout: 40000 });
        await p.waitForTimeout(1000);
        const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 30000 }), p.locator('button.btn-excel').first().click()]);
        await dl.saveAs(`D:/2026_project/bid-analyzer/.playwright-mcp/info21/bid/입찰서류함_${d.replace(/\//g, '')}.xlsx`); err = null; break;
      } catch (e) { err = String(e.message).slice(0, 60); }
    }
    out.push(d + (err ? ' 실패: ' + err : ' ok'));
  }
  p.off('dialog', h);
  return out;
}
```
모든 날짜가 `ok`여야 한다(이 화면만은 `load`까지 기다린다 — `domcontentloaded`로 열고 바로 누르면 `download.saveAs: canceled`가 난다).
올릴 파일 고르기 — 기초금액·추정가격이 하나라도 있는 파일만(전부 빈 파일을 넣으면 앱이 "실패 1"로 센다):
```bash
node -e 'const fs=require("fs"),X=require("D:/2026_project/bid-analyzer/node_modules/xlsx");const d=process.argv[1],num=v=>Number(String(v).replace(/[^\d.]/g,""))||0;let keep=[],sum=0;for(const n of fs.readdirSync(d).sort()){const wb=X.read(fs.readFileSync(d+"/"+n));const r=X.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]],{header:1,defval:""});const hi=r.findIndex(x=>x.some(v=>String(v).includes("공고명")));if(hi<0)continue;const h=r[hi].map(String),ep=h.findIndex(x=>x.includes("추정가격")),ba=h.findIndex(x=>x.includes("기초금액"));const k=r.slice(hi+1).filter(x=>num(x[ba])>0||num(x[ep])>0).length;if(k){keep.push((d+"/"+n).replace(/\//g,"\\"));sum+=k}}console.log("예측 대상",sum,"건");console.log(JSON.stringify(keep))' "D:/2026_project/bid-analyzer/.playwright-mcp/info21/bid"
```
올리기 전 자사 점수 확인(다르면 멈추고 사용자에게 알린다 — 대기 예측 전체가 다른 점수로 덮인다):
```sql
select own_score, count(*) from bid_predictions where source='file_upload' and match_status='pending' and open_date >= current_date group by 1;
```
버튼을 누르면 Playwright가 파일 고르기 창을 붙잡는다. **누르는 호출과 파일을 넘기는 호출을 나눈다.**
```js
async (page) => {
  const app = page.context().pages().find(x => x.url().includes('bid-analyzer-pi.vercel.app')) || page;
  const score = await app.evaluate(() => [...document.querySelectorAll('input')].filter(i => i.type !== 'file').map(i => i.value).filter(v => /^\d{1,2}(\.\d+)?$/.test(v)));
  if (!score.includes('20') || await app.evaluate(() => /처리 중/.test(document.body.innerText))) return { stop: '자사 점수가 20이 아니거나 처리 중', score };
  await app.locator('button', { hasText: '입찰서류함 엑셀 업로드' }).first().click();
  return { score };
}
```
이어서 `browser_tabs`(`action: select`)로 **앱 탭을 먼저 고른다** — 지금 탭이 인포21C면 파일 고르기 창이 잡히지 않아 `browser_file_upload`가 "related modal state" 오류로 거절된다. 앱 탭을 고르면 `[File chooser]`가 보인다. 그다음 `browser_file_upload`에 위 node 출력의 경로 배열을 넘기고, 끝나기를 기다려 결과를 읽는다:
```js
async (page) => {
  const app = page.context().pages().find(x => x.url().includes('bid-analyzer-pi.vercel.app')) || page;
  const bad = {}; const onResp = r => { if (r.status() >= 400) { const k = r.status() + ' ' + r.url().replace(/^https:\/\/[^/]+/, '').split('?')[0]; bad[k] = (bad[k] || 0) + 1; } };
  app.on('response', onResp);
  await app.waitForTimeout(2000);
  await app.waitForFunction(() => !/처리 중/.test(document.body.innerText), null, { timeout: 300000 }).catch(() => {});
  await app.waitForTimeout(3000);
  app.off('response', onResp);
  const lines = await app.evaluate(() => [...document.querySelectorAll('div,li,span')].filter(e => e.children.length === 0).map(e => e.textContent.trim()).filter(t => /건 예측|개 파일|실패|오류|보호/.test(t)).slice(0, 10).map(t => t.slice(0, 200)));
  return { lines, bad };
}
```
기대: `총 N건 예측`의 N이 node가 센 "예측 대상"과 같고 `bad`가 비어 있다. 1분 이내.

## 6. 확인
```sql
select (select count(*) from my_bid_ledger) ledger_n, (select max(od_date) from my_bid_ledger) ledger_max_od,
 (select count(*) from my_bid_ledger l where od_date >= '<FROM>' and not exists (select 1 from bid_details d where d.pn_no=l.pn_no)) no_details,
 (select count(*) from bid_predictions where source='file_upload' and match_status='pending' and open_date >= current_date) pending_future,
 (select count(bid1st_v2_adj) from bid_predictions where source='file_upload' and match_status='pending' and open_date >= current_date) pending_with_main;
```
`no_details`는 0, `pending_future`와 `pending_with_main`은 같아야 한다.

개찰이 지났는데 결과가 안 붙은 예측은 이유별로 나눠 센다(합계만 보면 수백 건이라 고장처럼 보인다):
```sql
select case
  when p.pn ~ '[\(\[]\s*취소\s*[\)\]]' or coalesce(p.is_cancelled,false) then '1_취소 공고'
  when exists (select 1 from bid_predictions u where u.source='file_upload' and u.match_status='matched' and u.id<>p.id
               and regexp_replace(u.pn_no,'-\d{1,3}$','') = regexp_replace(p.pn_no,'-\d{1,3}$','')) then '2_재공고 중복(다른 차수에 결과 붙음)'
  when p.open_date >= current_date - 7 then '3_최근 7일(결과 대기)'
  else '4_결과 미공개·기타' end reason, count(*) n
from bid_predictions p
where p.source='file_upload' and p.match_status='pending' and p.open_date < current_date
group by 1 order by 1;
```
1·2는 결과가 나올 수 없는 정상이다. 3은 다음 수집에서 줄어야 한다. 4는 사립·민간 직찰, 철도·공기업 자체 입찰, 한전 수의계약처럼 낙찰 결과가 공개 수집되지 않는 공고다(12/15 기준 1=316·2=37·3=16·4=72, 4는 천천히 는다). **4가 한 번에 수십 건 늘면** 결과 수집이 빠진 것이니 4번 단계 기간을 다시 확인한다.

## 7. 정리
```bash
cd /d/2026_project/bid-analyzer && rm -rf .playwright-mcp/info21 && find .playwright-mcp -maxdepth 1 -name '*.xlsx' -newermt "$(date +%F) 00:00" -delete && git status --short
```
Playwright는 받은 파일 사본을 `.playwright-mcp/` 바로 아래에도 남기므로 함께 지운다. 메모 `reference_sucview_auto_download_upload.md`에 이번 건수를 한 줄 덧붙인다. 대장 엑셀 이어 쓰기는 사용자가 파일을 골라야 하므로 하지 않고 안내만 한다.

## 정상인 것 (오류로 보고하지 않는다)
- 나의투찰성향 `새 0건` — 이미 올린 기간이다.
- 입찰서류함 예측이 모두 기존 행 갱신(새 행 0) — 서류함에 새로 담은 공고가 없다.
- `이미 매칭된 N건은 보호되어 갱신하지 않음` — 결과가 나온 공고는 예측을 덮지 않는다.
- 받는 동안 목록이 늘어난다(12/15: 143 → 150건). 3번이 대장 기준으로 다시 세므로 빠지지 않는다. 낙찰 결과는 개찰 당일 오후까지 계속 올라오니 다음 수집 기간을 겹치게 잡는다.

## 실패했던 것 (2026-12-15)
| 증상 | 원인 | 이 문서의 대책 |
|---|---|---|
| 복수예가 33건이 40초씩 시간 초과, 22분 허비 | 상세 주소를 숫자 id만 잘라 열어 "해당공고가 없습니다" 알림창이 떴고, 알림창이 화면 이동을 막음 | 목록 링크 그대로 + 알림창 자동 닫기 + `domcontentloaded` |
| 입찰서류함 "실패 1" | 금액이 모두 빈 파일(예측 대상 0건) | 올리기 전 node로 걸러 냄 |
| 앱을 열 때 401 10건, 이어 500 5건 | 오래된 로그인 표 만료 → 다시 시도하는 순간 DB가 밀려 조회 5건이 8초 제한 초과 | 올리기 전 새로 고치고 `bad`가 비었는지 확인 |
| 입찰서류함 받기 `download.saveAs: canceled` | 화면이 다 열리기 전에 엑셀 버튼을 누름 | `load`까지 기다림 + 1초 + 한 번 재시도 |
| 버튼을 누른 코드가 결과 없이 끝남 | Playwright가 파일 고르기 창을 붙잡음 | 누르기와 `browser_file_upload`를 나눔 |
| `browser_file_upload`가 "related modal state" 오류로 거절 (12/16) | 지금 탭이 인포21C라 앱 탭에서 열린 파일 고르기 창이 잡히지 않음 | 넘기기 전에 `browser_tabs` select로 앱 탭을 고름 |
| `record_prediction_snapshot` 1건 실패(콘솔) | 올릴 때마다 전체 예측(약 1만 1천 건)의 스냅샷을 다시 기록해 호출이 매우 많았음 — 다음 업로드에서 다시 기록되어 빠진 것은 없음 | 앱 수정: 결과가 아직 없는 예측만 기록(`tests/snapshotTargets.test.mjs`). 수집 절차로는 막지 않음 |
