// BIZ-주간보고기록바로: 진행 칸 글이 비어 있으면 이번 주 사업 기록을 접지 않고 칸에 바로 보인다(명진 결정 12/5, docs/design/record-one.md 2-4).
// 진행 글 있음 → 글 + 접힘 '이번 주 기록 n', 기록 없음 → '—', 칸을 고치면 진행 글만 저장(기록 원본 그대로), 새 기록 신호에 다시 그려짐. PC 1280·폰 412. 합성 값.
import {test,expect} from '@playwright/test';
import {baseState,mockApp,signIn} from './helpers/filter-chip-fixture.mjs';
import {testOrigin} from './helpers/test-origin.mjs';
import {installBusinessNowServer} from './helpers/business-now-server.mjs';
import {docInput,expectDocOpen,expectDocValue,setDocValue,saveDoc} from './helpers/cell-doc.mjs';

test.use({timezoneId:'Asia/Seoul'});
const SB='https://xmlkxfjeagycwttklxjw.supabase.co',NOW='2026-11-17T01:00:00Z',FROM='2026-11-09';
const AREA='공공기관 기능개혁 대응',TASK='국토부 대응',EMPTY='산자부 대응';
const rec=(s,id,space,day,body)=>({id,workspace_id:s.workspace.id,space_id:space,day,end_day:null,body,source_kind:'user',source_id:null,created_at:NOW});

function state(){
  const s=baseState();s.meetings=[];
  // 국토부 대응 = 지난 상황 글 있음(접힘), 산자부 대응 = 글 없음(기록 있으면 바로 보임).
  s.drafts={[FROM]:{id:'wk-1',workspace_id:s.workspace.id,week_start:FROM,items:[],draft:{v:1,base:null,me:'',me_from:'',date:'',rows:[{section:'summary',key:`${AREA}›${TASK}`,n:0,lines:['- 합성 지난 상황']}],titles:[],owners:{}},draft_saved_at:'2026-11-10T00:00:00.000Z',updated_at:'2026-11-10T00:00:00.000Z'}};
  return s;
}
async function open(page,s,width,records){
  await page.setViewportSize({width,height:900});
  await page.clock.setFixedTime(new Date(NOW));
  await mockApp(page,s);
  await page.route(`${SB}/rest/v1/app_weekly_exec_requests**`,route=>{
    const req=route.request(),url=new URL(req.url());
    if(req.method()!=='GET')return route.fulfill({status:200,contentType:'application/json',body:'[]'});
    const week=(url.searchParams.get('week_start')||'').replace(/^eq\./,'');
    return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(s.drafts[week]?[s.drafts[week]]:[])});
  });
  const db=await installBusinessNowServer(page,{records});
  await signIn(page,testOrigin+'/app/?view=reports');await page.waitForFunction(()=>window.KPTUViewLoader?.isLoaded('meetings'));
  const box=page.locator('#meetingsView #bizWeekBox');
  await expect(box).toBeVisible();
  if(await box.evaluate(el=>el.tagName==='DETAILS'&&!el.open))await box.locator(':scope > summary').click();
  await expect(box.locator('.biz-sum-table')).toBeVisible();
  return {box,db};
}
const rowOf=(box,name)=>box.locator('.biz-sum-table tbody tr',{has:box.page().locator('td:nth-child(1), td:nth-child(2)',{hasText:name})}).first();
const noOverflow=page=>page.evaluate(()=>document.documentElement.scrollWidth-innerWidth<=1);

for(const width of [1280,412])test(`${width}: 진행 칸이 비면 이번 주 기록이 칸에 바로, 글이 있으면 글 + 접힘, 기록이 없으면 —`,async({page})=>{
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  const s=state();
  const records=[rec(s,'br-1','child-a1','2026-11-18','합성 국토부 기록'),rec(s,'br-2','child-a2','2026-11-17','합성 산자부 기록 하나'),rec(s,'br-3','child-a2','2026-11-18','합성 산자부 기록 둘')];
  const {box,db}=await open(page,s,width,records);
  const task=rowOf(box,TASK),empty=rowOf(box,EMPTY);
  // 글 있음 → 글 + 접힘(바로 펼침 없음)
  await expect(task.locator('.biz-hand-line')).toHaveText(['- 합성 지난 상황']);
  await expect(task.locator('[data-bp-recs]')).toHaveText(/이번 주 기록 1/);
  await expect(task.locator('[data-bp-rec-inline]')).toHaveCount(0);
  // 글 없음 + 기록 있음 → 한 줄씩 바로(접힘 버튼·'—' 없음)
  await expect(empty.locator('[data-bp-recs]')).toHaveCount(0);
  await expect(empty.locator('.biz-now-empty')).toHaveCount(0);
  await expect(empty.locator('[data-bp-rec-inline] .biz-rec-line')).toHaveText(['- 11.17. 합성 산자부 기록 하나','- 11.18. 합성 산자부 기록 둘']);
  expect(await noOverflow(page)).toBe(true);
  // 칸을 고치면 진행 글만 저장되고 기록 원본은 그대로(기록을 진행 글로 복사하지 않음)
  // 칸 맨 위 모서리는 바로 윗줄 '이번 주 기록 n' 단추의 누르는 자리와 겹칠 수 있어 키보드(칸 → Enter = 수정)로 연다.
  await empty.locator('[data-bp-cell="progress"]').focus();
  await page.keyboard.press('Enter');
  await expectDocOpen(empty);
  await expectDocValue(empty,'');
  await setDocValue(empty,'합성 직접 쓴 진행');
  await saveDoc(empty);
  await expect(box.locator('[data-bp-status]')).toHaveText('저장했어요.');
  expect(db.writes.at(-1)).toMatchObject({space_id:'child-a2',body:'합성 직접 쓴 진행'});
  await expect(empty.locator('.biz-hand-line')).toHaveText(['합성 직접 쓴 진행']);
  await expect(empty.locator('[data-bp-rec-inline]')).toHaveCount(0);
  await expect(empty.locator('[data-bp-recs]')).toHaveText(/이번 주 기록 2/); // 글이 생기면 접힘으로
  expect(db.records.map(r=>r.body)).toEqual(expect.arrayContaining(['합성 국토부 기록','합성 산자부 기록 하나','합성 산자부 기록 둘']));
  expect(await noOverflow(page)).toBe(true);
  expect(errors).toEqual([]);
});

for(const width of [1280,412])test(`${width}: 진행 칸 글도 기록도 없으면 — 만 보이고, 새 기록 신호에 칸이 다시 그려진다`,async({page})=>{
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  const s=state();
  const {box,db}=await open(page,s,width,[]);
  const empty=rowOf(box,EMPTY);
  await expect(empty.locator('.biz-now-empty')).toHaveText('—');
  await expect(empty.locator('[data-bp-recs],[data-bp-rec-inline]')).toHaveCount(0);
  // 다른 화면이 사업 기록을 더했다는 신호 → 칸이 다시 읽어 바로 보인다.
  db.records.push(rec(s,'br-new','child-a2','2026-11-18','합성 새로 더한 기록'));
  await page.evaluate(()=>window.dispatchEvent(new CustomEvent('kptu:business-now-changed',{detail:{records:true}})));
  await expect(empty.locator('[data-bp-rec-inline] .biz-rec-line')).toHaveText(['- 11.18. 합성 새로 더한 기록']);
  await expect(empty.locator('.biz-now-empty')).toHaveCount(0);
  expect(await noOverflow(page)).toBe(true);
  expect(errors).toEqual([]);
});
