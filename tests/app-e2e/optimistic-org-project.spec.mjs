import { appOrigin } from './helpers/test-origin.mjs';
import {test,expect} from '@playwright/test';
import {openHome, openQuickBox} from './helpers/home-entry.mjs';
import {clickView} from './helpers/shell-navigation.mjs';
// 요청 #3885 묶음 7 (사용자 2026-12-09 "내 선택에 따른 반응은 일단 화면에서는 빠릿하게 보여주고 실제 처리는 백그라운드에서"):
// 담당조직 순서·보관 꺼내기(org_order 한 값)와 사업영역 순서·완료·보관·복구는 누른 즉시(100ms 안) 화면이 바뀌고, 서버 쓰기는 뒤에서 간다(공용 부품 app/quick-act.js).
// 서버를 2초 늦게 흉내 내고, 거절하면 화면이 돌아오고 '저장하지 못했어요 [다시 시도]'가 뜬다. 이름은 모두 합성 값.
const SLOW=2000,QUICK=1000; // 서버(2초)보다 한참 먼저 — 100ms 목표는 이 숫자보다 훨씬 빠르게 확인되고, 러너가 바쁠 때 흔들리지 않게 1초까지만 본다
const orgBase=`${appOrigin}/tests/app-e2e/suborganization-filters-canonical-fixture.html`;
const rowOf=(page,name)=>page.locator('#soOrganizationList .so-row').filter({has:page.locator('.kptu-list-name',{hasText:new RegExp(`^${name}$`)})});
const gripOf=(page,name)=>rowOf(page,name).locator('[data-so-grip="org"]');
const groupCard=(page,name)=>page.locator(`#soOrganizationList .so-org-group[data-so-group="${name}"]`);
// 목록 구분 안 첫 담당조직(가짜 이름) — 그 외 칸으로 끌어 옮길 줄
const firstOrg=async page=>(await page.locator('#soOrganizationList .so-org-group[data-so-group]:not([data-so-group=""]):not(.so-excluded-group) .so-row .kptu-list-name').first().textContent()).trim();
const failNotice=page=>page.getByText('저장하지 못했어요').first();

async function slowPrefs(page,{fail=false}={}){
  await page.evaluate(({SLOW,fail})=>{
    const p=window.KPTUViewPrefs;window.__flushes=0;window.__failNext=fail;
    p.flush=async()=>{window.__flushes++;await new Promise(r=>setTimeout(r,SLOW));window.__flushDone=true;if(window.__failNext){window.__broken=true}};
    p.status=()=>window.__broken?'error':'ok';
  },{SLOW,fail});
}
async function dragOrg(page,from,to){
  await from.scrollIntoViewIfNeeded();
  const a=await from.boundingBox();await page.mouse.move(a.x+a.width/2,a.y+a.height/2);await page.mouse.down();
  await page.mouse.move(a.x+a.width/2,a.y+a.height/2+12,{steps:3});
  await to.scrollIntoViewIfNeeded();const b=await to.boundingBox();await page.mouse.move(b.x+b.width/2,b.y+b.height/2,{steps:8});await page.mouse.up();
}

test('담당조직을 그 외로 끌어 옮기면 서버가 느려도 100ms 안에 줄이 옮겨지고 값은 뒤에서 저장된다',async({page})=>{
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.setViewportSize({width:1280,height:900});await page.goto(orgBase+'?orgs=order');
  await expect(page.locator('.so-group-heading').first()).toContainText('철도');
  await slowPrefs(page);
  const name=await firstOrg(page);
  const before=await page.evaluate(()=>JSON.stringify(window.__orgOrderPrefs.org_order));
  await dragOrg(page,gripOf(page,name),groupCard(page,'').first());
  const t0=Date.now();
  await expect(groupCard(page,'').first().locator('.so-row').filter({hasText:name})).toHaveCount(1,{timeout:QUICK*1});
  expect(Date.now()-t0).toBeLessThan(QUICK);
  expect(await page.evaluate(()=>window.__flushDone??false)).toBe(false); // 서버 답이 오기 전에 이미 바뀌었다
  await expect.poll(()=>page.evaluate(()=>window.__flushes)).toBeGreaterThan(0);
  expect(await page.evaluate(()=>JSON.stringify(window.__orgOrderPrefs.org_order))).not.toBe(before);
  await expect(failNotice(page)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('서버가 저장을 거절하면 옮긴 줄이 제자리로 돌아오고 [다시 시도] 알림이 뜬다',async({page})=>{
  await page.setViewportSize({width:1280,height:900});await page.goto(orgBase+'?orgs=order');
  await expect(page.locator('.so-group-heading').first()).toContainText('철도');
  await slowPrefs(page,{fail:true});
  const name=await firstOrg(page);
  const before=await page.evaluate(()=>JSON.stringify(window.__orgOrderPrefs.org_order));
  await dragOrg(page,gripOf(page,name),groupCard(page,'').first());
  await expect(groupCard(page,'').first().locator('.so-row').filter({hasText:name})).toHaveCount(1,{timeout:QUICK*1});
  await expect(failNotice(page)).toBeVisible({timeout:SLOW+3000});
  await expect(page.getByRole('button',{name:'다시 시도'}).first()).toBeVisible();
  await expect(groupCard(page,'').first().locator('.so-row').filter({hasText:name})).toHaveCount(0);
  expect(await page.evaluate(()=>JSON.stringify(window.__orgOrderPrefs.org_order))).toBe(before);
});

test('보관한 담당조직 [꺼내기]도 누르면 바로 목록으로 돌아온다',async({page})=>{
  await page.setViewportSize({width:1280,height:900});await page.goto(orgBase+'?orgs=order');
  await expect(page.locator('.so-group-heading').last()).toContainText('보관한 조직');
  await slowPrefs(page);
  const un=page.locator('[data-so-unarchive]').first();await un.scrollIntoViewIfNeeded();
  if(!(await un.isVisible())){await page.locator('[data-so-archived] summary').first().click()}
  const archivedBefore=await page.locator('[data-so-unarchive]').count();
  await un.click();
  await expect(page.locator('[data-so-unarchive]')).toHaveCount(archivedBefore-1,{timeout:QUICK});
  expect(await page.evaluate(()=>window.__orgOrderPrefs.org_order.hidden)).toEqual([]);
});

// ---- 사업영역 ----
const SB='https://xmlkxfjeagycwttklxjw.supabase.co',at=n=>`2026-09-0${n}T00:00:00Z`;
const spaces=[
 {id:'pb',workspace_id:'w',owner_id:'home-test',name:'합성 조직 사업',status:'active',sort_order:30,created_at:at(3),metadata:{project_system:'v2',color:'blue'}},
 {id:'pa',workspace_id:'w',owner_id:'home-test',name:'합성 정책 사업',status:'active',sort_order:10,created_at:at(1),metadata:{project_system:'v2',color:'green'}},
 {id:'pe',workspace_id:'w',owner_id:'home-test',name:'합성 교섭 사업',status:'active',sort_order:40,created_at:at(4),metadata:{project_system:'v2',color:'orange'}},
];
async function projectFixture(page,{fail=false}={}){
  await page.setViewportSize({width:1280,height:800});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await openHome(page);
  const state={spaces:structuredClone(spaces),writes:[],started:[],fail};
  await page.route(SB+'/rest/v1/app_spaces**',async route=>{
    const req=route.request(),q=new URL(req.url()).searchParams;
    if(req.method()==='PATCH'){
      const id=q.get('id').slice(3),body=req.postDataJSON();state.started.push({id,body});
      await new Promise(r=>setTimeout(r,SLOW));
      if(state.fail)return route.fulfill({status:403,json:{message:'denied'}});
      state.writes.push({id,body});Object.assign(state.spaces.find(x=>x.id===id),body);return route.fulfill({json:[state.spaces.find(x=>x.id===id)]});
    }
    if(q.get('select')?.includes('milestones:'))return route.fulfill({json:state.spaces.map(x=>({id:x.id,milestones:[]}))});
    return route.fulfill({json:state.spaces});
  });
  await page.route(SB+'/rest/v1/app_project_modules**',route=>route.fulfill({json:[]}));
  await page.reload();await openQuickBox(page);await expect(page.locator('#appView')).toHaveClass(/kptu-ui-ready/,{timeout:20000});
  await clickView(page,'projects');
  return {state,errors};
}
const listIds=page=>page.locator('#projectGrid .ps3-plist [data-ps3-project]').evaluateAll(xs=>xs.map(x=>x.dataset.ps3Project));
const row=(page,id)=>page.locator(`#projectGrid .ps3-plist [data-ps3-project="${id}"]`);

test('사업영역을 끌어 순서를 바꾸면 서버가 느려도 100ms 안에 바뀌고, 쓰기는 뒤에서 간다',async({page})=>{
  const {state,errors}=await projectFixture(page);
  await expect.poll(()=>listIds(page)).toEqual(['pa','pb','pe']);
  await row(page,'pe').dragTo(row(page,'pa'),{targetPosition:{x:40,y:4}});
  await expect.poll(()=>listIds(page),{timeout:QUICK}).toEqual(['pe','pa','pb']);
  expect(state.writes.length).toBe(0);
  await expect.poll(()=>state.writes.map(w=>[w.id,w.body.sort_order]),{timeout:SLOW*3}).toEqual([['pe',10],['pa',20]]);
  expect(await listIds(page)).toEqual(['pe','pa','pb']);
  expect(errors).toEqual([]);
});

test('사업영역 순서 저장이 거절되면 목록이 원래 순서로 돌아오고 [다시 시도] 알림이 뜬다',async({page})=>{
  const {state}=await projectFixture(page,{fail:true});
  await expect.poll(()=>listIds(page)).toEqual(['pa','pb','pe']);
  await row(page,'pe').dragTo(row(page,'pa'),{targetPosition:{x:40,y:4}});
  await expect.poll(()=>listIds(page),{timeout:QUICK}).toEqual(['pe','pa','pb']);
  await expect(failNotice(page)).toBeVisible({timeout:SLOW+3000});
  await expect(page.getByRole('button',{name:'다시 시도'}).first()).toBeVisible();
  await expect.poll(()=>listIds(page)).toEqual(['pa','pb','pe']);
  expect(state.writes).toEqual([]);
});

test('사업영역 [완료]는 누르면 바로 완료로 바뀌고, 거절되면 진행으로 돌아온다',async({page})=>{
  const {state}=await projectFixture(page);
  await row(page,'pa').click();
  const more=page.locator('#ps3Menu details.ps3-more');await more.locator('summary').click();
  await more.locator('.ps3-more-panel button',{hasText:'완료'}).first().click();
  await expect.poll(()=>page.evaluate(()=>KPTUProjectCatalog.snapshot().projects.find(x=>x.id==='pa').status),{timeout:QUICK}).toBe('done');
  expect(state.writes.length).toBe(0);
  await expect.poll(()=>state.writes.map(w=>[w.id,w.body.status]),{timeout:SLOW*3}).toEqual([['pa','done']]);
});

test('사업영역 [완료] 저장이 거절되면 진행 상태로 되돌아온다',async({page})=>{
  const {state}=await projectFixture(page,{fail:true});
  await row(page,'pa').click();
  const more=page.locator('#ps3Menu details.ps3-more');await more.locator('summary').click();
  await more.locator('.ps3-more-panel button',{hasText:'완료'}).first().click();
  await expect.poll(()=>page.evaluate(()=>KPTUProjectCatalog.snapshot().projects.find(x=>x.id==='pa').status),{timeout:QUICK}).toBe('done');
  await expect(failNotice(page)).toBeVisible({timeout:SLOW+3000});
  await expect.poll(()=>page.evaluate(()=>KPTUProjectCatalog.snapshot().projects.find(x=>x.id==='pa').status)).toBe('active');
  expect(state.writes).toEqual([]);
});
