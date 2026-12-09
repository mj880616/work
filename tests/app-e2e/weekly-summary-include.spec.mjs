// V93-BR5(요청 #3870): 사업영역마다 '주간 보고 사업요약표에 넣기' 켜기/끄기. 사업영역 관리 ⋯ [요약표에서 빼기] ↔ [요약표에 넣기](1단 사업영역만).
// 저장 = 그 줄 app_spaces.metadata.weekly_summary(false = 뺌, 없음 = 넣음) — 소유자 PATCH(owner_id 조건), 기기에 저장하지 않음.
// 뺀 사업영역은 사업 보고 '이번 주 주간보고' 1) 사업요약표에서 빠지고, 사업영역 목록·사업 보고 목록에는 그대로다. 다시 넣으면 표에 돌아온다.
// PC 1280·폰 412. 서버는 가짜, 이름·글은 모두 합성 값. 시계 2026-11-17(화).
import {test,expect} from '@playwright/test';
import {baseState,mockApp,signIn} from './helpers/filter-chip-fixture.mjs';
import {testOrigin} from './helpers/test-origin.mjs';
import {installBusinessNowServer} from './helpers/business-now-server.mjs';
import {clickView} from './helpers/shell-navigation.mjs';
import {expectProjectTitle} from './helpers/screen-title.mjs';

test.use({timezoneId:'Asia/Seoul'});
const NOW='2026-11-17T01:00:00Z';
const ON='공공기관 기능개혁 대응',OFF='민자철도 정책 대응';

function state({off=false}={}){
  const s=baseState();s.patches=[];
  const row=(id,title,at,area)=>({id,workspace_id:s.workspace.id,title,series_name:title,round_no:1,meeting_at:at,transcript_text:'합성 결과 글',activity_kind:'meeting',business_area_id:area,next_plan:'',created_by:s.user.id,created_at:at,updated_at:at,notes:'',decisions:''});
  s.meetings=[row('m-a','합성 가 간담회','2026-11-18T01:00:00Z','child-a1'),row('m-b','합성 나 설명회','2026-11-18T02:00:00Z','top-b')];
  const b=s.spaces.find(x=>x.id==='top-b');b.metadata={...(b.metadata||{}),color:'green',...(off?{weekly_summary:false}:{})};
  return s;
}
async function open(page,s,width){
  await page.setViewportSize({width,height:900});
  await page.clock.setFixedTime(new Date(NOW));
  await mockApp(page,s);
  // app_spaces PATCH 기록(가짜 서버는 그대로 바꾼다). 이 기능은 기기 저장을 쓰지 않는다.
  page.on('request',req=>{const u=new URL(req.url());if(u.pathname==='/rest/v1/app_spaces'&&req.method()==='PATCH')s.patches.push({id:u.searchParams.get('id'),owner:u.searchParams.get('owner_id'),body:req.postDataJSON()})});
  await page.route('**/rest/v1/app_weekly_exec_requests**',route=>route.fulfill({status:200,contentType:'application/json',body:'[]'}));
  await installBusinessNowServer(page,{records:[]});
  await signIn(page,testOrigin+'/app/?view=reports');await page.waitForFunction(()=>window.KPTUViewLoader?.isLoaded('meetings'));
  await expect(page.locator('#meetingsView')).toBeVisible();
}
async function summaryBox(page){
  const box=page.locator('#meetingsView #bizWeekBox');
  await expect(box).toBeVisible();
  if(await box.evaluate(el=>el.tagName==='DETAILS'&&!el.open))await box.locator(':scope > summary').click();
  await expect(box.locator('.biz-sum-table')).toBeVisible();
  return box;
}
const areaCells=box=>box.locator('.biz-sum-table tbody').getByRole('cell');
const noStorage=page=>page.evaluate(()=>{const keys=[];for(let i=0;i<localStorage.length;i++)keys.push(localStorage.key(i));return keys.filter(k=>/weekly_summary|summary-off|요약표/.test(k))});

for(const width of [1280,412])test(`${width}px: 사업영역 ⋯ [요약표에서 빼기] → 서버 저장·목록 '요약표 뺌' → 사업요약표에서 빠짐(사업 보고 목록은 그대로) → [요약표에 넣기]로 돌아옴`,async({page})=>{
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  const s=state();
  await open(page,s,width);
  let box=await summaryBox(page);
  // 처음(기존 자료 = 넣음): 두 사업영역 모두 표에 있다.
  await expect(areaCells(box).filter({hasText:new RegExp('^'+OFF+'$')})).toHaveCount(1);
  await expect(areaCells(box).filter({hasText:new RegExp('^'+ON+'$')})).toHaveCount(1);

  // 사업영역 화면 ⋯ 메뉴에서 뺀다.
  await clickView(page,'projects');
  const row=page.locator('#projectGrid .ps3-plist [data-ps3-project="top-b"]');
  await row.click();await expectProjectTitle(page,OFF);
  const more=page.locator('#ps3Menu details.ps3-more');
  await more.locator('summary').click();await expect(more).toHaveAttribute('open','');
  await expect(more.locator('[data-ps3-summary-toggle]')).toHaveText('요약표에서 빼기');
  await expect(more.locator('[data-ps3-summary-toggle]')).toHaveAttribute('aria-label','주간 보고 사업요약표에서 빼기');
  await more.locator('[data-ps3-summary-toggle]').click();
  await expect.poll(()=>s.patches.length).toBe(1);
  expect(s.patches[0]).toEqual({id:'eq.top-b',owner:'eq.user-1',body:{metadata:{...s.spaces.find(x=>x.id==='top-b').metadata,weekly_summary:false}}});
  expect(s.patches[0].body.metadata.color).toBe('green'); // 다른 설정은 그대로
  await expect(page.locator('#projectGrid .ps3-plist [data-ps3-project="top-b"] .ps3-summary-off')).toHaveText('요약표 뺌');
  await expect(page.locator('#projectGrid .ps3-plist [data-ps3-project="top-a"] .ps3-summary-off')).toHaveCount(0);
  // 세부 과제(2단)에는 메뉴 항목이 없다.
  await more.locator('summary').click();await expect(more.locator('[data-ps3-summary-toggle]')).toHaveText('요약표에 넣기');
  await more.locator('summary').click();
  expect(await noStorage(page)).toEqual([]);

  // 사업 보고: 표에서 빠지고, 사업 보고 목록의 그 보고는 그대로.
  await clickView(page,'meetings');
  box=await summaryBox(page);
  await expect(areaCells(box).filter({hasText:new RegExp('^'+ON+'$')})).toHaveCount(1);
  await expect(areaCells(box).filter({hasText:new RegExp('^'+OFF+'$')})).toHaveCount(0);
  await expect(page.locator('#meetingsView')).toContainText('합성 나 설명회');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth<=1)).toBe(true);

  // 다시 넣으면 표에 돌아온다(키를 없앰 = 기본 넣음).
  await clickView(page,'projects');
  await page.locator('#projectGrid .ps3-plist [data-ps3-project="top-b"]').click();await expectProjectTitle(page,OFF);
  await more.locator('summary').click();await expect(more).toHaveAttribute('open','');
  await more.locator('[data-ps3-summary-toggle="on"]').click();
  await expect.poll(()=>s.patches.length).toBe(2);
  expect(s.patches[1].owner).toBe('eq.user-1');
  expect('weekly_summary' in s.patches[1].body.metadata).toBe(false);
  expect(s.patches[1].body.metadata.color).toBe('green');
  await expect(page.locator('#projectGrid .ps3-plist [data-ps3-project="top-b"] .ps3-summary-off')).toHaveCount(0);
  await clickView(page,'meetings');
  box=await summaryBox(page);
  await expect(areaCells(box).filter({hasText:new RegExp('^'+OFF+'$')})).toHaveCount(1);
  expect(errors).toEqual([]);
});

for(const width of [1280,412])test(`${width}px: 서버에 '뺌'으로 저장된 사업영역은 처음 그릴 때부터 표에 없다(나중에 빠지는 깜박임 없음), 세부 과제에는 메뉴 항목 없음`,async({page})=>{
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  const s=state({off:true});
  // 표가 처음 그려지는 순간의 사업영역 줄을 모두 적는다 — 뺀 사업영역이 한 번이라도 보였다가 사라지면 안 된다.
  await page.addInitScript(()=>{window.__seenAreas=new Set();new MutationObserver(()=>{for(const td of document.querySelectorAll('#bizWeekBox .biz-sum-table tbody td'))window.__seenAreas.add(td.textContent.trim())}).observe(document,{subtree:true,childList:true,characterData:true})});
  await open(page,s,width);
  const box=await summaryBox(page);
  await expect(areaCells(box).filter({hasText:new RegExp('^'+ON+'$')})).toHaveCount(1);
  await expect(areaCells(box).filter({hasText:new RegExp('^'+OFF+'$')})).toHaveCount(0);
  expect((await page.evaluate(()=>[...window.__seenAreas])).some(t=>t.includes(OFF))).toBe(false);
  await clickView(page,'projects');
  await expect(page.locator('#projectGrid .ps3-plist [data-ps3-project="top-b"] .ps3-summary-off')).toHaveText('요약표 뺌');
  // 세부 과제(2단)의 ⋯ 메뉴에는 넣기·빼기가 없다(사업영역을 따른다).
  await page.locator('#projectGrid .ps3-plist [data-ps3-project="child-a1"]').click();await expectProjectTitle(page,'국토부 대응');
  const more=page.locator('#ps3Menu details.ps3-more');
  await more.locator('summary').click();await expect(more).toHaveAttribute('open','');
  await expect(more.locator('[data-ps3-summary-toggle]')).toHaveCount(0);
  expect(errors).toEqual([]);
});
