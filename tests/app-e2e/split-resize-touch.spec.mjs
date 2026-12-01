import {test,expect} from '@playwright/test';
import {bootLibrary,libFolder,libDoc} from './helpers/library-folder-server.mjs';
import {start,openFiles} from './helpers/files-server.mjs';
import {openHome} from './helpers/home-entry.mjs';
import {chooseBasketKind} from './helpers/basket-kind.mjs';
import {clickView,clickSheetItem} from './helpers/shell-navigation.mjs';
import {newsServer} from './helpers/news-server.mjs';
import {baseState,mockApp,signIn} from './helpers/filter-chip-fixture.mjs';
import {testOrigin} from './helpers/test-origin.mjs';
import {showReportsOf} from './helpers/meeting-open.mjs';
// S73-119 칸폭끌기 폴드 손가락(사용자 요청: "업무 자료에 그 손으로 드래그해서 폭 조절하는 게 안 되네. 조절 안 되는 곳도 있는지 확인해서 그것도",
// "폴드 펼침 화면에서 노트나 이런 데서 폭 조절되는 곳도 많아"): 펼친 폴드 폭(700×900, 손가락 화면)에서 두 칸 사이 경계(공용 split-resize.js)를
// 손가락으로 끄는 것을 화면 표 하나로 확인한다. 새 두 칸 화면은 이 표에 한 줄 더한다.
// ① 손잡이가 보이고, 앱 '당겨서 새로고침'이 그 손가락을 가져가지 않는다(phone-pull-refresh.js pullAllowed = false).
// ② 잡는 범위가 손가락 크기(24px, 표 머리 칸 손잡이 col-resize.js와 같은 기준 — 보이는 경계 양쪽 10px을 덮음), 경계를 끌면 폭이 바뀌고,
//    옆으로 끄는 손가락을 탭 밀기(tab-swipe.js — [파일] 하위 탭 줄·조직·사업 탭 줄)가 옆 화면 넘기기로 가져가지 않는다(화면 그대로).
// ③ 손가락으로 두 번 톡 = 그 경계 기본 자리(마우스 두 번 누르기와 같음).
// 폰 412는 한 칸이라 손잡이가 없다. 가짜 서버만, 이름은 모두 지어낸 것이다.
// S73-119 후속: 폭 둘(700 = 폴드 기본 화면·폰 틀, 884 = '화면 크기 작게'·PC 틀). '보이는 경계'는 손잡이 가운데가 아니라 두 칸의 실제
// 가장자리 사이 가운데로 잰다(화면 CSS가 손잡이를 옮겨도 잡힌다 — 업무 자료 한 칸 700에서 손잡이가 12px 밀려 있었다).
// 화면이 따로 둔 좌우 밀기(읽을 거리 탭)와 조직·사업 탭 밀기(사업 보고)도 표에 둔다. 끄는 방향은 넓은 쪽(왼쪽 칸이 절반보다 넓으면 왼쪽).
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

async function now(page,width){
  await page.setViewportSize({width,height:900});
  await openHome(page);await newsServer(page);
  if(width<=760){await page.locator('#mobileMenuTab').click();await clickSheetItem(page,'읽을 거리')}
  else await page.locator('#appView>.app-nav').locator('.nav-btn[data-menu-id="read"]').click(); // [읽기] 칸 = 첫 하위 [읽을 거리](now-detail.spec와 같은 길)
  await expect(page.locator('#outsideRoot')).toHaveAttribute('data-detail','open');
}
async function reports(page,width){
  await page.setViewportSize({width,height:900});
  const s=baseState();s.meetingWrites=[];
  const row=(id,round,at)=>({id,workspace_id:s.workspace.id,title:'가상 협의회',series_name:'가상 협의회',round_no:round,meeting_at:at,transcript_text:'원문',created_by:s.user.id});
  s.meetings=[row('a-1',1,'2026-10-01T01:00:00Z'),row('a-2',2,'2026-10-12T05:30:00Z')];
  await mockApp(page,s);await signIn(page,testOrigin+'/app/?view=meetings&chip=meeting');
  await page.waitForFunction(()=>window.KPTUViewLoader?.isLoaded('meetings'));
  await showReportsOf(page);
}

// 화면 표: 이름, 여는 법, 손잡이가 붙는 칸(그 칸의 바로 아래 .split-resize-handle 첫째), 그 안 왼쪽·오른쪽 칸.
const SCREENS=[
  {name:'업무 자료 한 칸(나무 | 목록)',container:'#libraryListCard',left:'#libraryFolderNav',right:'#documentList',open:(page,w)=>library(page,w,false)},
  {name:'업무 자료 두 칸',container:'#documentList [data-lu-two]',left:'[data-lu-pane-i="0"]',right:'[data-lu-pane-i="1"]',open:(page,w)=>library(page,w,true)},
  {name:'파일',container:'#filesRoot [data-fx-cols]',left:'[data-fx-tree]',right:'[data-fx-main]',open:async(page,w)=>{await start(page,w);await openFiles(page,w)}},
  {name:'노트 폴더',container:'[data-nx-body]',left:'[data-nx-tree]',right:'.nx-pane:not([hidden])',open:notes},
  {name:'담당조직(목록 | 상세)',container:'#soTeamSection',left:'#soOrganizationList',right:'#wdDetailPane',open:team,phone:false},
  {name:'읽을 거리(목록 | 글)',container:'#outsideRoot',left:'#nowMain',right:'[data-now-detail]',open:now,phone:false},
  {name:'사업 보고(목록 | 결과)',container:'#meetingList .mcol-layout.mcol-two',left:'.mcol-rounds',right:'.mcol-result',open:reports,phone:false},
];

for(const W of [700,884])test.describe(`펼친 폴드 ${W} 손가락`,()=>{
  test.use({hasTouch:true});
  const touch=(cdp,type,p)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:p?[{x:p.x,y:p.y,id:0}]:[]});
  for(const s of SCREENS)test(`${s.name}: 손잡이 · 당기기 안 가져감 · 경계 양쪽 10px 덮음 · 끌기 · 두 번 톡 = 기본`,async({page})=>{
    test.setTimeout(90000);
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await s.open(page,W);
    const handle=page.locator(`${s.container}>.split-resize-handle`).first();
    await expect(handle).toBeVisible();await settle(page);
    const view=await page.evaluate(()=>window.KPTURouter.current),el=await handle.elementHandle();
    // ① 앱 당겨서 새로고침이 이 손가락을 가져가지 않는다(웹이 pull:off).
    expect(await handle.evaluate(async h=>(await import('./phone-pull-refresh.js')).pullAllowed(h))).toBe(false);
    const v0=Number(await handle.getAttribute('aria-valuenow'));
    // ② 보이는 경계(두 칸의 실제 가장자리 사이 가운데)를 손잡이가 덮고, 거기서 넓은 쪽으로 끈다.
    const g=await page.evaluate(({container,left,right})=>{const c=document.querySelector(container),q=x=>c.querySelector(':scope '+x)||document.querySelector(container+' '+x);
      const l=q(left).getBoundingClientRect(),r=q(right).getBoundingClientRect();return {mid:(l.right+r.left)/2,side:r.left>=l.right-1,wide:l.width>r.width}},{container:s.container,left:s.left,right:s.right});
    expect(g.side,'두 칸이 나란하다').toBe(true);
    // 잡는 범위(손잡이 상자)는 경계 양쪽 10px까지 덮는다. 손가락은 경계에 댄다 — 경계 옆 칸에 단추가 있으면 브라우저가 그 단추를
    // 손가락 주인으로 고르므로(터치 보정), 상자 넓이는 자로 재고 끌기는 경계에서 한다.
    const b=await handle.boundingBox(),y=b.y+Math.min(b.height/2,100),dir=g.wide?-1:1,from={x:g.mid,y};
    expect(g.mid-10,'손잡이가 보이는 경계 양쪽 10px을 덮는다').toBeGreaterThanOrEqual(b.x);expect(g.mid+10).toBeLessThanOrEqual(b.x+b.width);
    const cdp=await page.context().newCDPSession(page);
    await touch(cdp,'touchStart',from);
    for(const d of [8,20,40,60,80])await touch(cdp,'touchMove',{x:from.x+d*dir,y});
    await touch(cdp,'touchEnd');await settle(page);await page.waitForTimeout(200);
    expect(await page.evaluate(()=>window.KPTURouter.current),'옆 화면으로 넘어가지 않는다').toBe(view);
    expect(await el.evaluate(h=>h.isConnected&&h.getClientRects().length>0),'같은 손잡이가 그대로 보인다').toBe(true);
    const v1=Number(await handle.getAttribute('aria-valuenow'));
    expect((v1-v0)*dir,'끈 쪽으로 경계가 움직인다').toBeGreaterThan(3);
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
