import {test,expect} from '@playwright/test';
import {bootLibrary,libFolder,libDoc} from './helpers/library-folder-server.mjs';
import {start,openFiles} from './helpers/files-server.mjs';
import {openHome} from './helpers/home-entry.mjs';
import {chooseBasketKind} from './helpers/basket-kind.mjs';
import {clickView} from './helpers/shell-navigation.mjs';
// S73-119 칸폭끌기 폴드 손가락(사용자 요청: "업무 자료에 그 손으로 드래그해서 폭 조절하는 게 안 되네. 조절 안 되는 곳도 있는지 확인해서 그것도",
// "폴드 펼침 화면에서 노트나 이런 데서 폭 조절되는 곳도 많아"): 펼친 폴드 폭(700×900, 손가락 화면)에서 두 칸 사이 경계(공용 split-resize.js)를
// 손가락으로 끄는 것을 화면 표 하나로 확인한다. 새 두 칸 화면은 이 표에 한 줄 더한다.
// ① 손잡이가 보이고, 앱 '당겨서 새로고침'이 그 손가락을 가져가지 않는다(phone-pull-refresh.js pullAllowed = false).
// ② 잡는 범위가 손가락 크기(24px, 표 머리 칸 손잡이 col-resize.js와 같은 기준): 보이는 경계에서 10px 비껴 대고 끌어도 폭이 바뀌고,
//    옆으로 끄는 손가락을 탭 밀기(tab-swipe.js — [파일] 하위 탭 줄·조직·사업 탭 줄)가 옆 화면 넘기기로 가져가지 않는다(화면 그대로).
// ③ 손가락으로 두 번 톡 = 그 경계 기본 자리(마우스 두 번 누르기와 같음).
// 폰 412는 한 칸이라 손잡이가 없다. 가짜 서버만, 이름은 모두 지어낸 것이다.
const settle=page=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
const SB='https://xmlkxfjeagycwttklxjw.supabase.co';
const U=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;

const LIB_FOLDERS=[libFolder('t1',null,{name:'가상 일',sort_order:1}),libFolder('t2',null,{name:'가상 이',sort_order:2})];
const LIB_DOCS=['d1','d2'].map((id,i)=>libDoc(id,null,{title:'가상 자료 '+(i+1)}));
const LIB_ITEMS=[{document_id:'d1',folder_id:'t1'}];
async function library(page,width,two){
  await bootLibrary(page,width,{folders:LIB_FOLDERS,items:LIB_ITEMS,docs:LIB_DOCS,group:'폴더',init:{viewPrefs:{library_two:two}}});
}
async function notes(page,width){
  await page.setViewportSize({width,height:900});
  await openHome(page);
  const note=(id,title,t,metadata={})=>({id,workspace_id:'w',kind:'note',title,raw_text:title+' 본문',occurred_at:t,created_at:t,updated_at:t,archived_at:null,ai_export_allowed:true,attachments:[],metadata});
  const folders=[{id:U(1),workspace_id:'w',parent_id:null,name:'가상 메모',sort_order:1024,created_at:'2026-10-01T00:00:00Z'}];
  const rows=[note('a1','가상 노트 1','2026-10-02T01:00:00Z',{folder_id:U(1),folder:'가상 메모'}),note('a2','가상 노트 2','2026-10-03T01:00:00Z')];
  await page.route(u=>u.origin===SB&&u.pathname==='/rest/v1/app_notes',r=>r.request().method()==='GET'?r.fulfill({json:structuredClone(rows)}):r.fulfill({status:500,json:{}}));
  await page.route(u=>u.origin===SB&&u.pathname==='/rest/v1/app_note_folders',r=>r.request().method()==='GET'?r.fulfill({json:structuredClone(folders)}):r.fulfill({status:500,json:{}}));
  await page.route(SB+'/rest/v1/app_record_links?**',r=>{const q=new URL(r.request().url()).searchParams;return q.has('note_id')?r.fulfill({json:[]}):r.fallback()});
  await page.evaluate(()=>window.KPTURouter.go('basket'));
  await chooseBasketKind(page,'note');
  await expect(page.locator('[data-nx-count]')).toHaveText('노트 · 2');
}

const owner='home-test',stamp='2026-09-15T01:00:00Z';
const orgs=[{id:'oa',workspace_id:'w',name:'합성 가 지부',active:true,created_by:owner,updated_at:stamp},{id:'ob',workspace_id:'w',name:'합성 나 지부',active:true,created_by:owner,updated_at:stamp}];
async function team(page,width){
  await page.setViewportSize({width,height:900});
  await openHome(page);
  await page.route(SB+'/rest/v1/app_suborganizations?**',route=>{const q=new URL(route.request().url()).searchParams,id=q.get('id');return route.fulfill({json:id?orgs.filter(o=>'eq.'+o.id===id):orgs})});
  await page.route(SB+'/rest/v1/app_suborganization_assignees?**',route=>{const q=new URL(route.request().url()).searchParams;return route.fulfill({json:q.get('user_id')?[{user_id:owner}]:orgs.map(o=>({organization_id:o.id,user_id:owner}))})});
  await page.route(SB+'/rest/v1/app_suborganization_updates?**',route=>route.fulfill({json:[]}));
  await clickView(page,'team');
  await expect(page.locator('#wdTitle')).toHaveText('합성 가 지부');
}

// 화면 표: 이름, 여는 법, 손잡이가 붙는 칸(그 칸의 바로 아래 .split-resize-handle 첫째).
const SCREENS=[
  {name:'업무 자료 한 칸(나무 | 목록)',container:'#libraryListCard',open:(page,w)=>library(page,w,false)},
  {name:'업무 자료 두 칸',container:'#documentList [data-lu-two]',open:(page,w)=>library(page,w,true)},
  {name:'파일',container:'#filesRoot [data-fx-cols]',open:async(page,w)=>{await start(page,w);await openFiles(page,w)}},
  {name:'노트 폴더',container:'[data-nx-body]',open:notes},
  {name:'담당조직(목록 | 상세)',container:'#soTeamSection',open:team,phone:false},
];

test.describe('펼친 폴드 700 손가락',()=>{
  test.use({hasTouch:true});
  const touch=(cdp,type,p)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:p?[{x:p.x,y:p.y,id:0}]:[]});
  for(const s of SCREENS)test(`${s.name}: 손잡이 · 당기기 안 가져감 · 10px 비껴 대고 끌기 · 두 번 톡 = 기본`,async({page})=>{
    test.setTimeout(90000);
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await s.open(page,700);
    const handle=page.locator(`${s.container}>.split-resize-handle`).first();
    await expect(handle).toBeVisible();await settle(page);
    const view=await page.evaluate(()=>window.KPTURouter.current),el=await handle.elementHandle();
    // ① 앱 당겨서 새로고침이 이 손가락을 가져가지 않는다(웹이 pull:off).
    expect(await handle.evaluate(async h=>(await import('./phone-pull-refresh.js')).pullAllowed(h))).toBe(false);
    const v0=Number(await handle.getAttribute('aria-valuenow'));
    // ② 보이는 경계(손잡이 한가운데)에서 왼쪽으로 10px 비껴 대고 오른쪽으로 끈다.
    const b=await handle.boundingBox(),mid=b.x+b.width/2,y=b.y+Math.min(b.height/2,100),from={x:mid-10,y};
    const cdp=await page.context().newCDPSession(page);
    await touch(cdp,'touchStart',from);
    for(const d of [8,20,40,60,80])await touch(cdp,'touchMove',{x:from.x+d,y});
    await touch(cdp,'touchEnd');await settle(page);await page.waitForTimeout(200);
    expect(await page.evaluate(()=>window.KPTURouter.current),'옆 화면으로 넘어가지 않는다').toBe(view);
    expect(await el.evaluate(h=>h.isConnected&&h.getClientRects().length>0),'같은 손잡이가 그대로 보인다').toBe(true);
    const v1=Number(await handle.getAttribute('aria-valuenow'));
    expect(v1,'끌어서 경계가 오른쪽으로').toBeGreaterThan(v0+3);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
    // ③ 손가락 두 번 톡 = 기본 자리.
    const c=await handle.boundingBox(),tap={x:c.x+c.width/2,y:c.y+Math.min(c.height/2,100)};
    for(let i=0;i<2;i++){await touch(cdp,'touchStart',tap);await touch(cdp,'touchEnd');await page.waitForTimeout(60)}
    await settle(page);
    await expect(handle).toHaveAttribute('aria-valuenow',String(v0));
    expect(errors).toEqual([]);
  });
});

test.describe('폰 412: 한 칸이라 손잡이 없음',()=>{
  for(const s of SCREENS.filter(x=>x.phone!==false&&x.name!=='파일'))test(s.name,async({page})=>{
    await s.open(page,412);await settle(page);
    await expect(page.locator('.split-resize-handle:visible')).toHaveCount(0);
  });
});
