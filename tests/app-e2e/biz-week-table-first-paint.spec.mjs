// 사업 탭 '이번 주 주간 보고'·주간 보고 탭 1) 요약 표는 처음부터 올바른 구조(사업영역 > 세부 과제 순서)만 그린다.
// 원인: 줄 목록(사업영역 나무)이 오기 전에 표를 그리면 칸이 어긋난 옛 모양이 먼저 보였고(주간 보고 탭 — 목록이 오면 바뀜),
// 사업 탭은 기억해 둔 연결할 곳 목록이 옛 것으로 굳거나 못 읽은 채 그려져 기다려도 그대로였다. 이제 목록이 준비될 때까지 표 모양 자리만 두고 한 번에 그린다.
// 가짜 서버가 사업영역 읽기를 일부러 늦게 준다. 그린 줄 구조를 순서대로 기록해(MutationObserver는 시험 쪽에서만) 틀린 구조가 한 번도 없었는지 본다. 이름은 모두 합성 값.
import {test,expect} from '@playwright/test';
import {baseState,mockApp,signIn} from './helpers/filter-chip-fixture.mjs';
import {testOrigin} from './helpers/test-origin.mjs';
import {installBusinessNowServer} from './helpers/business-now-server.mjs';

test.use({timezoneId:'Asia/Seoul'});
const SB='https://xmlkxfjeagycwttklxjw.supabase.co',NOW='2026-11-09T00:30:00Z';
const AREA='공공기관 기능개혁 대응',TASK='국토부 대응',EXTRA='합성 새 세부 과제';
const DELAY=2500;

// 표가 바뀔 때마다 그 줄 구조(사업영역 | 세부 과제 글자)를 기록한다. 표가 없는 동안은 기록하지 않는다.
const watch=sel=>page=>page.addInitScript(sel=>{
  window.__shapes=[];
  const snap=()=>{
    const t=document.querySelector(sel);if(!t)return;
    const rows=[...t.querySelectorAll('tbody tr')].map(tr=>[...tr.children].slice(0,2).map(c=>c.textContent.trim()).join('|'));
    const key=JSON.stringify(rows);if(window.__shapes.at(-1)!==key)window.__shapes.push(key);
  };
  new MutationObserver(snap).observe(document,{subtree:true,childList:true,characterData:true});
},sel);

async function setup(page,width,{delay=DELAY}={}){
  await page.setViewportSize({width,height:900});
  await page.clock.setFixedTime(new Date(NOW));
  const s=baseState();
  await mockApp(page,s);
  await page.route(`${SB}/rest/v1/app_weekly_exec_requests**`,route=>route.fulfill({status:200,contentType:'application/json',body:'[]'}));
  await installBusinessNowServer(page,{});
  // 사업영역 읽기를 늦게 준다(나중에 등록한 길이 먼저 받는다 — fallback으로 가짜 서버에 넘김).
  let late=true;
  await page.route(`${SB}/rest/v1/app_spaces**`,async route=>{if(late&&route.request().method()==='GET')await new Promise(r=>setTimeout(r,delay));await route.fallback()});
  return {s,release:()=>{late=false}};
}
const shapes=page=>page.evaluate(()=>window.__shapes.map(x=>JSON.parse(x)));
// 틀린 구조 = 사업영역 이름이 첫 줄에 오기 전의 그림(사업영역이 없는 옛 모양, 또는 사업영역 없이 기록 줄만).
const allCorrect=list=>list.every(rows=>rows.length>0&&rows[0].startsWith(AREA));

for(const width of [1280,412])test(`${width}: 사업 탭 표는 사업영역 읽기가 늦어도 틀린 구조를 한 번도 그리지 않고, 접었다 펴도 옳은 구조로 수렴한다`,async({page})=>{
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await watch('#bizWeekBox .biz-sum-table')(page);
  await setup(page,width);
  await signIn(page,testOrigin+'/app/?view=reports');
  const box=page.locator('#meetingsView #bizWeekBox');
  await expect(box.locator('.biz-sum-table tbody tr',{hasText:TASK})).toBeVisible({timeout:20000});
  let list=await shapes(page);
  expect(list.length).toBeGreaterThan(0);
  expect(allCorrect(list)).toBe(true);
  // 접었다 펼치기 — 같은 구조.
  const fold=box.locator('[data-bw-fold]');
  await fold.click();await expect(fold).toHaveAttribute('aria-expanded','false');
  await fold.click();await expect(fold).toHaveAttribute('aria-expanded','true');
  await expect(box.locator('.biz-sum-table tbody tr',{hasText:TASK})).toBeVisible();
  // 다른 탭(주간 보고) 갔다 오기 — 같은 구조.
  await page.evaluate(()=>window.KPTURouter?.go?.('weekly',{source:'delegated'}));
  await expect(page.locator('#journalRoot')).toHaveAttribute('data-journal-mode','week');
  await page.evaluate(()=>window.KPTURouter?.go?.('meetings',{source:'delegated'}));
  await expect(box.locator('.biz-sum-table tbody tr',{hasText:TASK})).toBeVisible();
  list=await shapes(page);
  expect(allCorrect(list)).toBe(true);
  expect(errors).toEqual([]);
});

for(const width of [1280,412])test(`${width}: 사업 탭 표를 그리는 중에 사업영역이 바뀌어도 기다려서 새 목록으로 수렴한다(고착 없음)`,async({page})=>{
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  const {s}=await setup(page,width,{delay:1500});
  await signIn(page,testOrigin+'/app/?view=reports');
  await page.waitForFunction(()=>window.KPTUViewLoader?.isLoaded('meetings'),null,{timeout:20000}).catch(()=>{});
  // 읽는 중에 다른 화면이 세부 과제를 더하고 공용 목록을 새로 올린다.
  s.spaces.push({id:'child-a-new',workspace_id:s.workspace.id,owner_id:s.user.id,parent_id:'top-a',name:EXTRA,status:'active',sort_order:25,metadata:{},created_at:'2026-11-01T00:00:00Z',updated_at:'2026-12-04T00:00:00Z'});
  await page.evaluate(()=>{const c=window.KPTURuntime.context.read();return window.KPTUProjectCatalog.load({workspaceId:c.workspace.id,userId:c.user.id,force:true})});
  const box=page.locator('#meetingsView #bizWeekBox');
  await expect(box.locator('.biz-sum-table tbody tr',{hasText:EXTRA})).toBeVisible({timeout:20000});
  await page.waitForTimeout(1500);
  await expect(box.locator('.biz-sum-table tbody tr',{hasText:EXTRA})).toHaveCount(1);
  expect(errors).toEqual([]);
});

// 주간 보고 탭·홈 [주간 정리]의 작은 상자(같은 부품, 화면이 읽은 나무를 넘겨받음): 나무가 아직 없으면 표 구조를 그리지 않고 표 모양 자리만 두며,
// 오면 한 번에 옳은 구조로 바꾼다. 못 읽었으면(false) 옛 모양 표 대신 안내 한 줄.
for(const width of [1280,412])test(`${width}: 작은 상자(주간 보고 탭)는 나무가 오기 전 틀린 구조를 그리지 않고, 오면 한 번에 옳은 구조로 바뀐다`,async({page})=>{
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  const {release}=await setup(page,width,{delay:0});release();
  await signIn(page,testOrigin+'/app/?view=reports');
  await page.waitForFunction(()=>window.KPTUViewLoader?.isLoaded('meetings'),null,{timeout:20000});
  await expect(page.locator('#meetingsView #bizWeekBox .biz-sum-table tbody tr',{hasText:TASK})).toBeVisible({timeout:20000});
  const result=await page.evaluate(async()=>{
    const m=await import('/app/weekly-summary-table.js'),cat=window.KPTUProjectCatalog,c=window.KPTURuntime.context.read();
    const snap=await cat.load({workspaceId:c.workspace.id,userId:c.user.id});
    const real=cat.tree(snap.projects).filter(x=>x.project.status==='active');
    const host=document.createElement('div');document.body.append(host);
    const shapes=[];const snapShape=()=>{const t=host.querySelector('.biz-sum-table');if(!t)return;const k=JSON.stringify([...t.querySelectorAll('tbody tr')].map(tr=>[...tr.children].slice(0,2).map(x=>x.textContent.trim()).join('|')));if(shapes.at(-1)!==k)shapes.push(k)};
    new MutationObserver(snapShape).observe(host,{subtree:true,childList:true,characterData:true});
    const box=m.createBizSummaryBox();host.append(box.el);
    let tree=null;const meetings=()=>[];
    const upd=()=>box.update({meetings,week:'2026-11-09',tree:()=>tree});
    upd();await new Promise(r=>setTimeout(r,600));
    const waiting={table:!!box.el.querySelector('.biz-sum-table'),skeleton:!!box.el.querySelector('.biz-skel, [data-wait]')};
    tree=false;upd();await new Promise(r=>setTimeout(r,600));
    const failed={table:!!box.el.querySelector('.biz-sum-table'),text:box.el.textContent};
    tree=real;upd();await new Promise(r=>setTimeout(r,1000));
    return {waiting,failed,shapes:shapes.map(x=>JSON.parse(x)),final:box.el.querySelector('.biz-sum-table')?.textContent||''};
  });
  expect(result.waiting.table).toBe(false);
  expect(result.failed.table).toBe(false);
  expect(result.failed.text).toContain('사업영역 목록을 불러오지 못했어요');
  expect(result.shapes.length).toBe(1);
  expect(allCorrect(result.shapes)).toBe(true);
  expect(result.final).toContain(TASK);
  expect(errors).toEqual([]);
});

// 고착이 생기던 길: 연결할 곳 목록을 읽는 동안(담당조직 읽기가 늦음) 공용 사업영역 목록이 바뀌어 기억을 버리면,
// 읽던 옛 목록이 그 뒤에 기억돼 새로 고침 전까지 남았다. 이제 읽는 동안 바뀌었으면 기억하지 않고 다시 읽는다.
test('연결할 곳 읽는 동안 공용 목록이 바뀌어도 옛 목록이 기억에 남지 않는다',async({page})=>{
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  const {s,release}=await setup(page,1280,{delay:0});release();
  await page.route(`${SB}/rest/v1/app_suborganizations**`,async route=>{await new Promise(r=>setTimeout(r,1200));await route.fallback()});
  await signIn(page,testOrigin+'/app/?view=reports');
  await page.waitForFunction(()=>window.KPTUViewLoader?.isLoaded('meetings'),null,{timeout:20000});
  const names=await page.evaluate(async({extra,workspace,user})=>{
    const m=await import('/app/report-places-sheet.js'),cat=window.KPTUProjectCatalog,c=window.KPTURuntime.context.read();
    await Promise.all([import('/app/organization-order.js'),import('/app/project-catalog.js')]);await m.loadReportPlaces();
    m.forgetReportPlaces();
    const first=m.loadReportPlaces();
    await new Promise(r=>setTimeout(r,150));
    const snap=await cat.load({workspaceId:c.workspace.id,userId:c.user.id});
    cat.publish({workspaceId:c.workspace.id,userId:c.user.id,spaces:[...snap.spaces,{id:'child-a-new',workspace_id:workspace,owner_id:user,parent_id:'top-a',name:extra,status:'active',sort_order:25,metadata:{},created_at:'2026-11-01T00:00:00Z',updated_at:'2026-12-04T00:00:00Z'}]});
    await first;
    const again=await m.loadReportPlaces();
    return again.projects.map(x=>x.project.name);
  },{extra:EXTRA,workspace:s.workspace.id,user:s.user.id});
  expect(names).toContain(EXTRA);
  expect(errors).toEqual([]);
});
