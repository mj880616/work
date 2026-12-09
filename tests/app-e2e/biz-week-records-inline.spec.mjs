// V93-BR6(이슈 #3881, 사용자 2026-12-09 "요약표는 자유롭게 내가 수기 수정하는 편이 나음" — 12/5 '읽기만으로 바로 보임'을 바꿈):
// 그 주 사업 기록·사업 보고 줄은 사업요약표 칸 글 끝에 한 번 덧붙고(바탕 글), 그 뒤로는 사람 글처럼 칸을 눌러 고치고 지운다.
// 지운 줄은 다시 열어도·새로 고쳐도 살아나지 않고, 새 기록만 끝에 덧붙는다. 처음 덧붙일 때(전환) 이미 글이 있던 칸은 덧붙이지 않는다(겹침 방지).
// 칸 아래 '이번 주 기록 n'(접힘)은 원본 보기로 그대로. auto_lines 칸이 없는 서버(DB 적용 전)는 전처럼 읽기만. PC 1280·폰 412. 합성 값.
import {test,expect} from '@playwright/test';
import {baseState,mockApp,signIn} from './helpers/filter-chip-fixture.mjs';
import {testOrigin} from './helpers/test-origin.mjs';
import {installBusinessNowServer} from './helpers/business-now-server.mjs';
import {docInput,expectDocOpen,expectDocValue,setDocValue,saveDoc} from './helpers/cell-doc.mjs';

test.use({timezoneId:'Asia/Seoul'});
const SB='https://xmlkxfjeagycwttklxjw.supabase.co',NOW='2026-11-17T01:00:00Z',FROM='2026-11-09',W='2026-11-16';
const AREA='공공기관 기능개혁 대응',TASK='국토부 대응',EMPTY='산자부 대응';
const rec=(s,id,space,day,body)=>({id,workspace_id:s.workspace.id,space_id:space,day,end_day:null,body,source_kind:'user',source_id:null,created_at:NOW});
const L1='- 11.17. 합성 산자부 기록 하나',L2='- 11.18. 합성 산자부 기록 둘';

function state(){
  const s=baseState();s.meetings=[];
  // 국토부 대응 = 지난 상황 글 있음(전환 때 덧붙이지 않음), 산자부 대응 = 글 없음(그 주 기록이 칸 글이 됨).
  s.drafts={[FROM]:{id:'wk-1',workspace_id:s.workspace.id,week_start:FROM,items:[],draft:{v:1,base:null,me:'',me_from:'',date:'',rows:[{section:'summary',key:`${AREA}›${TASK}`,n:0,lines:['- 합성 지난 상황']}],titles:[],owners:{}},draft_saved_at:'2026-11-10T00:00:00.000Z',updated_at:'2026-11-10T00:00:00.000Z'}};
  return s;
}
async function setup(page,s,width,records,opts={}){
  await page.setViewportSize({width,height:900});
  await page.clock.setFixedTime(new Date(NOW));
  await mockApp(page,s);
  await page.route(`${SB}/rest/v1/app_weekly_exec_requests**`,route=>{
    const req=route.request(),url=new URL(req.url());
    if(req.method()!=='GET')return route.fulfill({status:200,contentType:'application/json',body:'[]'});
    const week=(url.searchParams.get('week_start')||'').replace(/^eq\./,'');
    return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(s.drafts[week]?[s.drafts[week]]:[])});
  });
  return installBusinessNowServer(page,{records,...opts});
}
async function open(page){
  await signIn(page,testOrigin+'/app/?view=reports');await page.waitForFunction(()=>window.KPTUViewLoader?.isLoaded('meetings'));
  const box=page.locator('#meetingsView #bizWeekBox');
  await expect(box).toBeVisible();
  if(await box.evaluate(el=>el.tagName==='DETAILS'&&!el.open))await box.locator(':scope > summary').click();
  await expect(box.locator('.biz-sum-table')).toBeVisible();
  return box;
}
const rowOf=(box,name)=>box.locator('.biz-sum-table tbody tr',{has:box.page().locator('td:nth-child(1), td:nth-child(2)',{hasText:name})}).first();
const noOverflow=page=>page.evaluate(()=>document.documentElement.scrollWidth-innerWidth<=1);
// 칸 맨 위 모서리는 바로 윗줄 '이번 주 기록 n' 단추의 누르는 자리와 겹칠 수 있어 키보드(칸 → Enter = 수정)로 연다.
async function edit(page,row){await row.locator('[data-bp-cell="progress"]').focus();await page.keyboard.press('Enter');await expectDocOpen(row)}
const nowRow=(db,space)=>db.now.find(r=>r.space_id===space&&r.week_start===W);

for(const width of [1280,412])test(`${width}: 자동으로 들어온 줄도 칸 글 — 편집기에서 지우고 고치면 저장, 다시 열어도 안 살아나고, 새 기록만 덧붙음`,async({page})=>{
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  const s=state();
  const records=[rec(s,'br-1','child-a1','2026-11-18','합성 국토부 기록'),rec(s,'br-2','child-a2','2026-11-17','합성 산자부 기록 하나'),rec(s,'br-3','child-a2','2026-11-18','합성 산자부 기록 둘')];
  const db=await setup(page,s,width,records);
  const box=await open(page);
  const task=rowOf(box,TASK),empty=rowOf(box,EMPTY);
  // 빈 칸: 그 주 기록이 칸 글(사람 글과 같은 줄 모양)로 — 읽기만 줄·'—' 없음. 서버에는 칸 글 + 덧붙인 줄 표시.
  await expect(empty.locator('.biz-hand-line')).toHaveText([L1,L2]);
  await expect(empty.locator('[data-bp-rec-inline]')).toHaveCount(0);
  await expect(empty.locator('.biz-now-empty')).toHaveCount(0);
  expect(nowRow(db,'child-a2')).toMatchObject({body:`${L1}\n${L2}`,auto_lines:[{k:'r:br-2',t:L1},{k:'r:br-3',t:L2}]});
  // 전환: 이미 글이 있던 칸은 덧붙이지 않고(겹침 방지) 원본은 접힘에서 본다.
  await expect(task.locator('.biz-hand-line')).toHaveText(['- 합성 지난 상황']);
  await expect(task.locator('[data-bp-recs]')).toHaveText(/이번 주 기록 1/);
  expect(nowRow(db,'child-a1')).toMatchObject({body:'- 합성 지난 상황',auto_lines:[{k:'r:br-1',t:''}]});
  expect(await noOverflow(page)).toBe(true);
  // 편집기에서 첫 줄을 글자 지우기로 없애고 남은 줄을 고친다(따로 삭제 단추 없음).
  await edit(page,empty);
  await expectDocValue(empty,`${L1}\n${L2}`);
  const input=docInput(empty);
  await input.locator('p').first().click({clickCount:3});await page.keyboard.press('Backspace');await page.keyboard.press('Delete');
  await expectDocValue(empty,L2);
  await input.locator('p').first().click();await page.keyboard.press('End');await page.keyboard.type('(고침)');
  await expectDocValue(empty,`${L2}(고침)`);
  await saveDoc(empty);
  await expect(box.locator('[data-bp-status]')).toHaveText('저장했어요.');
  expect(db.writes.at(-1)).toMatchObject({m:'PATCH',body:`${L2}(고침)`});
  await expect(empty.locator('.biz-hand-line')).toHaveText([`${L2}(고침)`]);
  await expect(empty.locator('[data-bp-rec-inline]')).toHaveCount(0);
  await expect(empty.locator('[data-bp-recs]')).toHaveText(/이번 주 기록 2/); // 원본 보기는 접힘으로 그대로
  // 서버에서 다시 읽어 다시 그려도(다른 화면이 지금 상황을 고쳤다는 신호) 지운 줄은 다시 들어오지 않는다(쓰기도 없음).
  const writes=db.writes.length,reads=db.reads;
  await page.evaluate(w=>window.dispatchEvent(new CustomEvent('kptu:business-now-changed',{detail:{week:w}})),W);
  await expect.poll(()=>db.reads).toBeGreaterThan(reads);
  await expect(empty.locator('.biz-hand-line')).toHaveText([`${L2}(고침)`]);
  await expect(task.locator('.biz-hand-line')).toHaveText(['- 합성 지난 상황']);
  expect(db.writes.length).toBe(writes);
  // 새 기록이 생기면(다른 화면 신호) 그 줄만 칸 끝에 덧붙는다.
  db.records.push(rec(s,'br-4','child-a2','2026-11-19','합성 새로 더한 기록'));
  await page.evaluate(()=>window.dispatchEvent(new CustomEvent('kptu:business-now-changed',{detail:{records:true}})));
  await expect(empty.locator('.biz-hand-line')).toHaveText([`${L2}(고침)`,'- 11.19. 합성 새로 더한 기록']);
  expect(nowRow(db,'child-a2').auto_lines.map(a=>a.k)).toEqual(['r:br-2','r:br-3','r:br-4']);
  // 칸을 모두 비우면 '—' + 접힘(지운 줄을 칸에 다시 펼치지 않음).
  await edit(page,empty);
  await setDocValue(empty,'');
  await saveDoc(empty);
  await expect(box.locator('[data-bp-status]')).toHaveText('저장했어요.');
  await expect(empty.locator('.biz-now-empty')).toHaveText('—');
  await expect(empty.locator('[data-bp-rec-inline]')).toHaveCount(0);
  await expect(empty.locator('[data-bp-recs]')).toHaveText(/이번 주 기록 3/);
  // 원래 사업 기록은 그대로(칸 글만 바뀜).
  expect(db.records.map(r=>r.body)).toEqual(['합성 국토부 기록','합성 산자부 기록 하나','합성 산자부 기록 둘','합성 새로 더한 기록']);
  expect(await noOverflow(page)).toBe(true);
  expect(errors).toEqual([]);
});

for(const width of [1280,412])test(`${width}: 진행 칸 글도 기록도 없으면 — 만 보이고, 새 기록 신호에 그 줄이 칸 글로 들어온다`,async({page})=>{
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  const s=state();
  const db=await setup(page,s,width,[]);
  const box=await open(page),empty=rowOf(box,EMPTY);
  await expect(empty.locator('.biz-now-empty')).toHaveText('—');
  await expect(empty.locator('[data-bp-recs],[data-bp-rec-inline]')).toHaveCount(0);
  db.records.push(rec(s,'br-new','child-a2','2026-11-18','합성 새로 더한 기록'));
  await page.evaluate(()=>window.dispatchEvent(new CustomEvent('kptu:business-now-changed',{detail:{records:true}})));
  await expect(empty.locator('.biz-hand-line')).toHaveText(['- 11.18. 합성 새로 더한 기록']);
  await expect(empty.locator('.biz-now-empty')).toHaveCount(0);
  expect(await noOverflow(page)).toBe(true);
  expect(errors).toEqual([]);
});

// DB 적용 전(auto_lines 칸 없음 → 400 42703): 칸 없이 다시 읽어 전처럼 빈 칸에 읽기만으로 펼치고, 덧붙이기 쓰기를 보내지 않는다.
test('auto_lines 칸이 아직 없는 서버: 전처럼 읽기만, 덧붙이기 쓰기 없음, 직접 쓰기는 그대로',async({page})=>{
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  const s=state();
  const db=await setup(page,s,1280,[rec(s,'br-2','child-a2','2026-11-17','합성 산자부 기록 하나')],{noAuto:true});
  const box=await open(page),empty=rowOf(box,EMPTY);
  await expect(empty.locator('[data-bp-rec-inline] .biz-rec-line')).toHaveText([L1]);
  expect(db.writes).toEqual([]);
  await edit(page,empty);
  await setDocValue(empty,'합성 직접 쓴 진행');
  await saveDoc(empty);
  await expect(box.locator('[data-bp-status]')).toHaveText('저장했어요.');
  expect(db.writes.at(-1)).toMatchObject({space_id:'child-a2',body:'합성 직접 쓴 진행'});
  expect(db.writes.some(w=>'auto_lines' in w)).toBe(false);
  expect(errors).toEqual([]);
});
