// FOLD-칸창저장(요청 #4256): 펼친 폴드 두 칸 보기에서 사업 보고를 고칠 때 [저장]이 안 보이던 고장.
// 원인(사실): 폰 틀(600~760px)의 팝업 규칙(workspace-ui.css — 창·카드를 각각 스크롤 틀로, 카드 높이 100dvh, !important)이 오른쪽 칸에 앉은 창
// (role=region)에도 걸려, 칸 안에 스크롤 틀이 셋 겹쳤다(칸 · 창 · 카드). 카드가 칸보다 길어 끝까지 내리면 바깥 창이 카드째 올라가
// 칸 맨 위에 붙은 [취소][저장] 줄이 칸 밖으로 사라졌다(사진·회의자료·메모만 보임). 이제 칸에 앉은 창은 팝업 규칙에서 빠지고 스크롤은 칸 하나다.
// 표: 이 폭에서 칸에 앉는 창 셋(사업 보고·할 일·담당조직 상세). 프로젝트 상세는 761px~에서만 칸에 앉아 이 팝업 규칙을 받은 적이 없다.
// 폭: 폴드 기본 690·750(폰 틀), 폴드 '화면 크기 작게' 884(PC 틀), PC 1280, 접은 폰 412(팝업 — [저장]은 창 아래 줄).
// 서버는 가짜, 이름·글은 모두 합성 값(가상지부).
import {test,expect} from '@playwright/test';
import {openSignedIn} from './helpers/session-login.mjs';
import {openMeetingResult} from './helpers/meeting-open.mjs';
import {finger} from './helpers/finger.mjs';
import {openEmphasisFixture} from './helpers/calendar-task-emphasis.mjs';
import {openHome} from './helpers/home-entry.mjs';
import {clickView} from './helpers/shell-navigation.mjs';

const BASE=process.env.APP_E2E_ORIGIN||'http://127.0.0.1:8123';
const SB='https://xmlkxfjeagycwttklxjw.supabase.co';
const LONG=Array.from({length:40},(_,i)=>`가상지부 합성 줄 ${i+1}`).join('\n');
const MEETING={id:'meeting-1',workspace_id:'ws',title:'가상지부 운영 회의',series_name:'가상지부 운영 회의',meeting_at:'2026-10-10T10:00:00Z',location:'가상 회의실',transcript_text:LONG,notes:'합성 특이사항',transcript_doc:null,notes_doc:null,created_by:'owner',updated_at:'2026-10-10T10:00:00Z'};
// 화면 아래에 떠 있는 줄(하단바·전환 줄) 중 가장 위 줄의 윗선(없으면 화면 아래 끝).
const dockTop=page=>page.evaluate(()=>Math.min(...[...document.querySelectorAll('.mobile-tabs,#soTeamTabs,.team-switch-dock,[data-switch-dock]')].filter(e=>e.getClientRects().length&&getComputedStyle(e).position==='fixed').map(e=>Math.round(e.getBoundingClientRect().top)),innerHeight));
// el부터 칸(pane)까지 올라가며 실제로 굴러가는 세로 스크롤 틀(내용이 넘치는 auto/scroll) 목록. 칸 하나여야 한다.
const scrollers=(locator,paneSelector)=>locator.evaluate((el,paneSelector)=>{const pane=document.querySelector(paneSelector),out=[];
  for(let n=el.parentElement;n;n=n.parentElement){const s=getComputedStyle(n);if(/(auto|scroll)/.test(s.overflowY)&&n.scrollHeight>n.clientHeight+1)out.push(n.id||n.className.split(' ')[0]);if(n===pane)break}
  return out},paneSelector);
// 칸 위에서 휠로 끝까지 내린다(사람이 하듯 — 칸 안 어느 틀이 받든).
async function wheelToEnd(page,paneSelector){
  const b=await page.locator(paneSelector).boundingBox();
  await page.mouse.move(b.x+b.width/2,b.y+b.height*0.7);
  for(let i=0;i<30;i++){await page.mouse.wheel(0,400);await page.waitForTimeout(20)}
  await page.waitForTimeout(200);
}
// 단추가 화면 안·칸 안·아래 떠 있는 줄 위에 있고, 그 자리를 누르면 그 단추가 받는다.
async function expectReachable(page,button,paneSelector){
  await expect(button).toBeVisible();
  const r=await button.evaluate((el,paneSelector)=>{const b=el.getBoundingClientRect(),p=document.querySelector(paneSelector)?.getBoundingClientRect()||{top:0,bottom:innerHeight};
    const hit=document.elementFromPoint(b.left+b.width/2,b.top+b.height/2);return {top:b.top,bottom:b.bottom,paneTop:p.top,paneBottom:p.bottom,hit:!!hit&&(hit===el||el.contains(hit)),view:innerHeight}},paneSelector);
  expect(r.top).toBeGreaterThanOrEqual(Math.max(0,r.paneTop)-0.5);
  expect(r.bottom).toBeLessThanOrEqual(Math.min(r.view,r.paneBottom)+0.5);
  expect(r.bottom).toBeLessThanOrEqual(await dockTop(page)+0.5);
  expect(r.hit).toBe(true);
}

// ── 사업 보고 고치기 ──
async function bootReport(page,width,height){
  await page.setViewportSize({width,height});
  if(width<=760)await finger(page);
  const errors=[],patches=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route(`${SB}/**`,async route=>{
    const req=route.request(),path=new URL(req.url()).pathname;
    const ok=data=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(data)});
    if(path==='/auth/v1/token')return ok({access_token:'test-access',refresh_token:'test-refresh',expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600,user:{id:'owner'}});
    if(path==='/auth/v1/user')return ok({id:'owner',email:'owner@example.org'});
    if(path==='/rest/v1/app_workspace_members')return ok([{workspace_id:'ws',user_id:'owner',role:'owner',workspace:{id:'ws',name:'테스트'}}]);
    if(path==='/rest/v1/app_workspaces')return ok([{id:'ws',name:'테스트'}]);
    if(path==='/rest/v1/app_meetings'){
      if(req.method()==='GET')return ok([MEETING]);
      if(req.method()==='PATCH'){const body=req.postDataJSON()||{};patches.push(body);return ok([{...MEETING,...body,updated_at:'2026-10-10T11:00:00Z'}])}
      return ok([]);
    }
    if(path==='/functions/v1/google-calendar')return ok({connected:false,enabled:false,selected:[],calendars:[],events:[]});
    if(path==='/functions/v1/google-tasks')return ok({tasks:[]});
    if(path.startsWith('/rest/v1/rpc/'))return ok(null);
    return ok([]);
  });
  await openSignedIn(page,BASE+'/app/?view=meetings','owner@example.org');
  await expect(page.locator('#appView')).toHaveClass(/kptu-ui-ready/,{timeout:15000});
  await openMeetingResult(page,'meeting-1');
  const modal=page.locator('#meetingRoundDetailModal');
  await modal.locator('#mrdMore').click();
  await modal.locator('#mrdMoreMenu [data-mrd-more="edit"]').click();
  await expect(modal.locator('#mrdEditor')).toBeVisible();
  await expect(modal.locator('#mrdSaveEdit')).toBeEnabled();
  return {errors,patches,modal};
}

for(const [width,height] of [[690,1000],[750,1000],[884,1104],[1280,900]]){
  test(`${width}: 두 칸 보기 사업 보고 고치기 — 칸 끝(사진·회의자료·메모)까지 내려도 [저장]이 칸 맨 위에 보이고 눌린다, 칸 안 스크롤은 하나`,async({page})=>{
    const {errors,patches,modal}=await bootReport(page,width,height);
    await expect(modal).toHaveClass(/mrd-docked/);
    const pane='#meetingList .mcol-result',save=modal.locator('#mrdSaveEdit');
    // 칸에 앉은 창·카드는 스크롤 틀이 아니다 — 굴러가는 것은 칸 하나.
    expect(await scrollers(save,pane)).toEqual(['mcolResult']);
    await wheelToEnd(page,pane);
    // 칸 끝(메모 칸)이 보이는 데까지 내려왔다.
    await expect(modal.locator('#mrdMemos')).toBeInViewport();
    await expectReachable(page,save,pane);
    await expectReachable(page,modal.locator('#mrdCancelEdit'),pane);
    await save.click();
    await expect.poll(()=>patches.length).toBe(1);
    expect(errors).toEqual([]);
  });
}

test('접은 폰 412: 사업 보고 고치기 창 — 끝까지 내려도 [저장]이 창 아래 줄에 보이고 하단바에 가리지 않는다',async({page})=>{
  const {errors,patches,modal}=await bootReport(page,412,915);
  await expect(modal).toHaveAttribute('role','dialog');
  const card='#meetingRoundDetailModal>.modal-card',save=modal.locator('#mrdSaveEdit');
  await wheelToEnd(page,card);
  await expect(modal.locator('#mrdMemos')).toBeInViewport();
  await expectReachable(page,save,card);
  await save.click();
  await expect.poll(()=>patches.length).toBe(1);
  expect(errors).toEqual([]);
});

// ── 같은 틀(칸에 앉는 창)을 쓰는 다른 화면 ──
// 할 일: 오른쪽 칸 수정 창 아래 줄([완료]·[삭제])이 칸 끝에서 보이고 눌린다(칸 안 스크롤 하나).
const NOW=Date.parse('2026-10-08T03:00:00Z');
for(const width of [690,884,1280]){
  test(`${width}: 두 칸 보기 할 일 수정 — 칸 끝까지 내려도 아래 줄 단추가 칸 안에 보이고, 칸 안 스크롤은 하나`,async({page})=>{
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.setViewportSize({width,height:700});
    const tasks=[{id:'a',title:'가상지부 할 일',taskListId:'@default',taskListTitle:'내 할 일',due:'2026-10-08T00:00:00.000Z',status:'needsAction',notes:LONG}];
    await openEmphasisFixture(page,{view:'list',now:NOW,events:[],tasks,projects:[],orgs:[],links:[]});
    await page.route('**/functions/v1/google-tasks**',route=>{const action=new URL(route.request().url()).searchParams.get('action');
      return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(action==='links'?{links:[],meeting_links:[]}:{connected:true,authorized:true,needs_reconnect:false,tasks,pending_scope:'all'})})});
    await page.evaluate(()=>window.KPTURouter.go('tasks'));
    await expect(page.locator('#tasksView .home-quick [data-quick-input]')).toBeVisible();
    await page.locator('[data-gt-edit="a"]').click();
    const pane='#gtDetailPane',done=page.locator('#gtDetailPane #gtToggleBtn');
    await expect(page.locator('#gtSaveBtn')).toBeEnabled();
    expect(await scrollers(done,pane)).toEqual((await page.locator(pane).evaluate(el=>el.scrollHeight>el.clientHeight+1))?['gtDetailPane']:[]);
    await wheelToEnd(page,pane);
    await expectReachable(page,done,pane);
    expect(errors).toEqual([]);
  });
}

// 담당조직: 오른쪽 칸 상세(조직 기록 목록)는 칸 하나만 굴러가고, 끝까지 내리면 상세 맨 아래 묶음이 칸 안에 보인다(창·카드가 따로 굴러가 칸 밖으로 밀리지 않음).
const owner='home-test',stamp='2026-09-15T01:00:00Z';
for(const width of [690,884]){
  test(`${width}: 두 칸 보기 담당조직 상세 — 칸 안 스크롤은 하나, 끝까지 내려도 상세 맨 아래 묶음이 칸 안에 보인다`,async({page})=>{
    await page.setViewportSize({width,height:700});
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await openHome(page);
    const orgs=[{id:'oa',workspace_id:'w',name:'가상지부',active:true,created_by:owner,updated_at:stamp}];
    const updates=Array.from({length:30},(_,i)=>({id:'u-'+i,organization_id:'oa',raw_text:'가상지부 합성 기록 '+i,detail_text:null,occurred_at:new Date(Date.parse('2026-09-28T01:00:00Z')-i*86400000).toISOString()}));
    await page.route(SB+'/rest/v1/app_suborganizations?**',route=>{const id=new URL(route.request().url()).searchParams.get('id');return route.fulfill({json:id?orgs.filter(o=>'eq.'+o.id===id):orgs})});
    await page.route(SB+'/rest/v1/app_suborganization_assignees?**',route=>{const q=new URL(route.request().url()).searchParams;return route.fulfill({json:q.get('user_id')?[{user_id:owner}]:orgs.map(o=>({organization_id:o.id,user_id:owner}))})});
    await page.route(SB+'/rest/v1/app_suborganization_updates?**',route=>route.fulfill({json:updates}));
    await clickView(page,'team');
    await expect(page.locator('#wdTitle')).toHaveText('가상지부');
    await expect(page.locator('#wdModal #wdUpdates')).toContainText('가상지부 합성 기록 9');
    const pane='#wdDetailPane',last=page.locator('#wdModal>.wd-card>*:visible').last();
    expect(await scrollers(last,pane)).toEqual(['wdDetailPane']);
    await wheelToEnd(page,pane);
    await expectReachable(page,last,pane);
    expect(errors).toEqual([]);
  });
}
