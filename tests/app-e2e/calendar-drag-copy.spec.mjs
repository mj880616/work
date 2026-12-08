import {test,expect} from '@playwright/test';
import {loginEntry} from './helpers/login-entry.mjs';
import {signInWithSession} from './helpers/session-login.mjs';
import { installViewPrefsServer } from './helpers/view-prefs-server.mjs';

// V91-CD1 달력 Ctrl+끌기 = 일정 복사: PC 주간·월간에서 Ctrl을 누른 채 끌어 놓으면 원래 일정은 그대로 두고 놓은 자리에 같은 내용의 새 일정(create-event 요청 1번)을 만든다.
// Ctrl 없이 끌면 옮기기(update-event) 그대로. 끄는 도중 Ctrl을 누르고 떼면 모양이 바로 바뀌고, Esc는 취소, 알림의 [되돌리기]는 복사본만 지운다. 시험 일정은 모두 가짜.
const BASE=process.env.APP_E2E_ORIGIN||'http://127.0.0.1:8123';
const SB='https://xmlkxfjeagycwttklxjw.supabase.co';
const calendars=[{id:'own',summary:'내 캘린더',accessRole:'owner',backgroundColor:'#336699'},{id:'ro',summary:'읽기 전용',accessRole:'reader',backgroundColor:'#aa5533'}];
test.use({timezoneId:'Asia/Seoul',viewport:{width:1280,height:844}});
const iso=(d,t)=>new Date(`${d}T${t}:00+09:00`).toISOString();
async function open(page,view='week'){
  const state={writes:[],seq:0,failCreate:false,events:[
    {id:'timed',calendarId:'own',title:'끌기 시험',start:iso('2026-10-20','10:00'),end:iso('2026-10-20','11:00'),allDay:false,description:'메모',location:'본부',organizationIds:['org-a'],colorId:'11',color:'#d50000',recurring:false,source:'google'},
    {id:'rec',calendarId:'own',title:'반복 시험',start:iso('2026-10-22','15:00'),end:iso('2026-10-22','16:00'),allDay:false,description:'',location:'',organizationIds:[],recurring:true,source:'google'},
    {id:'locked',calendarId:'ro',title:'읽기 전용 일정',start:iso('2026-10-21','10:00'),end:iso('2026-10-21','11:00'),allDay:false,description:'',location:'',organizationIds:[],recurring:false,source:'google'},
    {id:'band',calendarId:'own',title:'종일 시험',start:'2026-10-22',end:'2026-10-23',allDay:true,description:'',location:'',organizationIds:[],recurring:false,source:'google'}
  ]};
  await page.clock.setFixedTime(new Date('2026-10-20T00:00:00Z'));
  await installViewPrefsServer(page,{calendar_view:view});
  await page.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url());
    if(url.origin===BASE)return route.continue();
    if(url.origin!==SB)return route.abort();
    const ok=body=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(body)});
    const user={id:'drag-user',email:'qa@example.org',user_metadata:{display_name:'QA'}};
    if(url.pathname==='/auth/v1/token')return ok({access_token:'synthetic',refresh_token:'synthetic',expires_at:4102444800,user});
    if(url.pathname==='/auth/v1/user')return ok(user);
    if(url.pathname==='/rest/v1/app_workspace_members')return ok([{workspace_id:'drag-ws',user_id:user.id,role:'owner'}]);
    if(url.pathname==='/rest/v1/app_workspaces')return ok([{id:'drag-ws',name:'QA'}]);
    if(url.pathname==='/rest/v1/app_profiles')return ok([{user_id:user.id,display_name:'QA'}]);
    if(url.pathname==='/functions/v1/google-calendar'){
      const action=url.searchParams.get('action');
      if(req.method()==='POST'){
        const body=req.postDataJSON();state.writes.push(body);
        if(body.action==='create-event'){
          if(state.failCreate)return route.fulfill({status:400,contentType:'application/json',body:JSON.stringify({error:'invalid'})});
          const ev={id:'copy-'+(++state.seq),calendarId:body.calendar_id,title:body.title,description:body.memo,location:body.location,organizationIds:body.organization_ids,colorId:body.color_hex?'11':null,color:body.color_hex||null,recurring:false,source:'google',
            ...(body.all_day?{allDay:true,start:body.start_date,end:new Date(Date.parse(body.end_date+'T00:00:00Z')+86400000).toISOString().slice(0,10)}:{allDay:false,start:body.start_iso,end:body.end_iso})};
          state.events.push(ev);return ok({ok:true,event:{...ev}});
        }
        if(body.action==='delete-event'){state.events=state.events.filter(e=>!(e.id===body.event_id&&e.calendarId===body.calendar_id));return ok({ok:true})}
        const ev=state.events.find(e=>e.id===body.event_id&&e.calendarId===body.calendar_id);
        Object.assign(ev,body.all_day?{allDay:true,start:body.start_date,end:new Date(Date.parse(body.end_date+'T00:00:00Z')+86400000).toISOString().slice(0,10)}:{allDay:false,start:body.start_iso,end:body.end_iso});
        return ok({ok:true,moved:false,event:{...ev}});
      }
      if(action==='event')return ok({event:state.events.find(e=>e.id===url.searchParams.get('eventId')&&e.calendarId===url.searchParams.get('calendarId')),eventColors:{}});
      // Like the real Edge: status has no events; only action=events does.
      const status={connected:true,enabled:true,selected:['own','ro'],calendars,colors:{},eventColors:{}};
      return ok(action==='events'?{...status,events:state.events.map(e=>({...e}))}:status);
    }
    if(url.pathname==='/functions/v1/google-tasks')return ok({connected:true,authorized:true,tasks:[],links:[],meeting_links:[]});
    return ok([]);
  });
  await page.goto(loginEntry(BASE+'/app/?view=calendar'));
  await signInWithSession(page,'qa@example.org');
  await expect(page.locator('#appView')).toHaveClass(/kptu-ui-ready/);
  // Both ready promises are set by background modules, so wait for them to exist before awaiting them.
  await expect.poll(()=>page.evaluate(()=>!!window.__KPTU_CALENDAR_PERSISTENCE_READY__)).toBe(true);
  await page.evaluate(()=>Promise.all([window.__KPTU_CALENDAR_PERSISTENCE_READY__,new Promise(r=>{const t=setInterval(()=>{if(window.__KPTU_CALENDAR_DRAG_READY__){clearInterval(t);r()}},20)})]));
  return state;
}
async function drag(page,from,dx,dy,box){
  const b=box||await boxOf(from);const x=b.x+b.width/2,y=b.y+Math.min(10,b.height/2);
  await page.mouse.move(x,y);await page.mouse.down();
  for(let i=1;i<=5;i++)await page.mouse.move(x+dx*i/5,y+dy*i/5);
  return async()=>page.mouse.up();
}
// 주간 칸은 시작하며 다시 그려지는 짧은 틈에 잴 수 없으므로(상자 없음) 잴 수 있을 때까지 기다린다.
const boxOf=async loc=>{let b=null;await expect.poll(async()=>(b=await loc.boundingBox())?.width??0).toBeGreaterThan(0);return b};
const colWidth=async page=>(await boxOf(page.locator('.cwv-day').first())).width;
const timedCard=page=>page.locator('#calendarWeek .cwv-timeline [data-google-event="timed"]');
const notice=page=>page.locator('[data-undo-notice]');
async function settleMonth(page){
  // 월간 칸은 시작하며 몇 번 다시 그려진다 — 그리기가 멈춘 뒤에 일정과 놓을 칸을 한 번에 잰다(calendar-drag-move.spec.mjs와 같은 방법).
  await page.evaluate(()=>new Promise(done=>{
    const grid=document.querySelector('#calendarGrid');let quiet=0,dirty=false;
    new MutationObserver(()=>{dirty=true}).observe(grid,{childList:true,subtree:true});
    const tick=()=>{if(dirty){dirty=false;quiet=0}else quiet++;if(quiet>=10)done();else requestAnimationFrame(tick)};requestAnimationFrame(tick);
  }));
}
const monthPoints=(page,id,date)=>page.evaluate(([id,date])=>{
  const r=el=>{const q=el?.getBoundingClientRect();return q&&q.width>0&&q.height>0?{x:q.x,y:q.y,width:q.width,height:q.height}:null};
  return {to:r(document.querySelector(`.cal-cell[data-date="${date}"]`)),b:r(document.querySelector(`#calendarGrid [data-google-event="${id}"]`))};
},[id,date]);

test('주간 시간 일정: Ctrl+끌기 = 새 일정 1번(같은 내용·길이·색, 놓은 날짜·시각), 원본 그대로, 알림 + 되돌리기는 복사본만 지움',async({page})=>{
  const state=await open(page);const card=timedCard(page);
  await page.keyboard.down('Control');
  const release=await drag(page,card,await colWidth(page),48+5);
  await expect(page.locator('.cwv-drag-preview')).toHaveText('복사 · 11:00–12:00');
  await expect(page.locator('html')).toHaveClass(/cal-drag-copy/);
  await expect(page.locator('.cal-drag-ghost')).toHaveClass(/cal-drag-ghost-copy/);
  await expect(page.locator('.cal-drag-ghost .cal-drag-plus')).toBeVisible();
  expect(await page.evaluate(()=>getComputedStyle(document.querySelector('#calendarWeek')).cursor)).toBe('copy'); // 커서 = copy
  await expect(card).not.toHaveClass(/cwv-drag-source/); // 원본은 흐려지지 않는다
  await release();await page.keyboard.up('Control');
  await expect.poll(()=>state.writes.length).toBe(1);
  expect(state.writes[0]).toEqual({action:'create-event',calendar_id:'own',title:'끌기 시험',memo:'메모',location:'본부',all_day:false,organization_ids:['org-a'],start_date:'2026-10-21',end_date:'2026-10-21',start_iso:iso('2026-10-21','11:00'),end_iso:iso('2026-10-21','12:00'),color_hex:'#d50000'});
  expect(state.events.find(e=>e.id==='timed')).toMatchObject({start:iso('2026-10-20','10:00'),end:iso('2026-10-20','11:00')});
  await expect(notice(page)).toContainText('일정을 복사했어요');
  await expect(page.locator('.cwv-day[data-date="2026-10-20"] [data-google-event="timed"]')).toBeVisible();
  await expect(page.locator('.cwv-day[data-date="2026-10-21"] [data-google-event="copy-1"]')).toBeVisible();
  await notice(page).getByRole('button',{name:'되돌리기'}).click();
  await expect.poll(()=>state.writes.length).toBe(2);
  expect(state.writes[1]).toEqual({action:'delete-event',calendar_id:'own',event_id:'copy-1'});
  await expect(notice(page)).toContainText('복사한 일정을 삭제했어요');
  await expect(page.locator('[data-google-event="copy-1"]')).toHaveCount(0);
  await expect(page.locator('.cwv-day[data-date="2026-10-20"] [data-google-event="timed"]')).toBeVisible();
});
test('주간 종일 띠: Ctrl+끌기 = 같은 길이의 새 종일 일정, 원본 그대로',async({page})=>{
  const state=await open(page);const w=await colWidth(page);
  const band=page.locator('.cwv-bands [data-google-event="band"]');
  await page.keyboard.down('Control');
  const release=await drag(page,band,w,0);
  await expect(page.locator('.cwv-drag-preview')).toContainText('복사 · ');
  await release();await page.keyboard.up('Control');
  await expect.poll(()=>state.writes.length).toBe(1);
  expect(state.writes[0]).toMatchObject({action:'create-event',all_day:true,start_date:'2026-10-23',end_date:'2026-10-23',title:'종일 시험'});
  expect(state.events.find(e=>e.id==='band')).toMatchObject({start:'2026-10-22',end:'2026-10-23'});
});
test('Ctrl 없이 끌면 옮기기 그대로(update-event, 새 일정 없음)',async({page})=>{
  const state=await open(page);
  const release=await drag(page,timedCard(page),await colWidth(page),48+5);
  await expect(page.locator('.cwv-drag-preview')).toHaveText('11:00–12:00');
  await expect(page.locator('html')).not.toHaveClass(/cal-drag-copy/);
  await release();
  await expect.poll(()=>state.writes.length).toBe(1);
  expect(state.writes[0]).toMatchObject({action:'update-event',event_id:'timed'});
  expect(state.writes.some(w=>w.action==='create-event')).toBe(false);
  await expect(notice(page)).toContainText('옮김');
});
test('끄는 도중 Ctrl을 누르면 + 표시·복사 모양, 떼면 옮기기 모양으로 바로 바뀌고 놓는 순간의 상태가 정한다',async({page})=>{
  const state=await open(page);
  const release=await drag(page,timedCard(page),await colWidth(page),48+5);
  const ghost=page.locator('.cal-drag-ghost'),preview=page.locator('.cwv-drag-preview');
  await expect(preview).toHaveText('11:00–12:00');await expect(ghost).not.toHaveClass(/cal-drag-ghost-copy/);
  await page.keyboard.down('Control'); // 마우스를 움직이지 않아도 바로
  await expect(preview).toHaveText('복사 · 11:00–12:00');
  await expect(ghost).toHaveClass(/cal-drag-ghost-copy/);await expect(page.locator('html')).toHaveClass(/cal-drag-copy/);
  await expect(timedCard(page)).not.toHaveClass(/cwv-drag-source/);
  await page.keyboard.up('Control');
  await expect(preview).toHaveText('11:00–12:00');
  await expect(ghost).not.toHaveClass(/cal-drag-ghost-copy/);await expect(page.locator('html')).not.toHaveClass(/cal-drag-copy/);
  await expect(timedCard(page)).toHaveClass(/cwv-drag-source/);
  await release(); // 놓을 때 Ctrl이 없으니 옮기기
  await expect.poll(()=>state.writes.length).toBe(1);
  expect(state.writes[0].action).toBe('update-event');
});
test('Ctrl+끌기 중 Esc = 취소(요청 없음, 표시 모두 사라짐)',async({page})=>{
  const state=await open(page);
  await page.keyboard.down('Control');
  const release=await drag(page,timedCard(page),await colWidth(page),48+5);
  await expect(page.locator('.cwv-drag-preview')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.cwv-drag-preview')).toHaveCount(0);await expect(page.locator('.cal-drag-ghost')).toHaveCount(0);
  await expect(page.locator('html')).not.toHaveClass(/cal-drag-copy/);
  await release();await page.keyboard.up('Control');
  await page.waitForTimeout(300);
  expect(state.writes).toHaveLength(0);
  await expect(notice(page)).toHaveCount(0);
});
test('Ctrl+끌었지만 제자리에 놓으면 복사하지 않고, 읽기 전용 캘린더 일정은 Ctrl로도 끌리지 않음',async({page})=>{
  const state=await open(page);
  await page.keyboard.down('Control');
  const release=await drag(page,timedCard(page),0,5);
  await release();
  const locked=page.locator('#calendarWeek [data-google-event="locked"]');
  const b=await locked.boundingBox();await page.mouse.move(b.x+b.width/2,b.y+10);await page.mouse.down();await page.mouse.move(b.x+b.width/2+40,b.y+60);
  await expect(page.locator('.cwv-drag-preview')).toHaveCount(0);
  await page.mouse.up();await page.keyboard.up('Control');
  await page.waitForTimeout(300);
  expect(state.writes).toHaveLength(0);
});
test('서버가 복사를 거절하면 미리보기를 지우고 한 줄 알림, 새 일정 없음',async({page})=>{
  const state=await open(page);state.failCreate=true;
  await page.keyboard.down('Control');
  const release=await drag(page,timedCard(page),await colWidth(page),48+5);
  await release();await page.keyboard.up('Control');
  await expect.poll(()=>state.writes.length).toBe(1);
  await expect(page.locator('#toast')).toContainText('복사하지 못했어요');
  await expect(page.locator('.cwv-drag-preview')).toHaveCount(0);
  await expect(page.locator('.cwv-day[data-date="2026-10-21"] [data-google-event="timed"]')).toHaveCount(0);
  await expect(page.locator('[data-google-event^="copy-"]')).toHaveCount(0);
  await expect(page.locator('.cwv-day[data-date="2026-10-20"] [data-google-event="timed"]')).toBeVisible();
  await expect(notice(page)).toHaveCount(0);
});
test('월간: Ctrl+끌기 = 놓은 날로 같은 시각·길이 새 일정, 원본 그대로, 표시에 복사',async({page})=>{
  const state=await open(page,'month');
  const ev=page.locator('#calendarGrid [data-google-event="timed"]');
  await expect(ev).toHaveAttribute('data-drag','day');
  await settleMonth(page);
  const {to,b}=await monthPoints(page,'timed','2026-10-28');
  expect(to).not.toBeNull();expect(b).not.toBeNull();
  await page.keyboard.down('Control');
  const release=await drag(page,ev,(to.x+to.width/2)-(b.x+b.width/2),(to.y+to.height/2)-(b.y+5),b);
  await expect(page.locator('.cal-cell[data-date="2026-10-28"].cmv-drop .cmv-drop-label')).toContainText('복사 ·');
  await expect(page.locator('#calendarGrid [data-google-event="timed"]').first()).not.toHaveClass(/cmv-drag-source/);
  await release();await page.keyboard.up('Control');
  await expect.poll(()=>state.writes.length).toBe(1);
  expect(state.writes[0]).toMatchObject({action:'create-event',calendar_id:'own',title:'끌기 시험',all_day:false,start_iso:iso('2026-10-28','10:00'),end_iso:iso('2026-10-28','11:00'),color_hex:'#d50000'});
  expect(state.events.find(e=>e.id==='timed')).toMatchObject({start:iso('2026-10-20','10:00')});
  await expect(notice(page)).toContainText('일정을 복사했어요');
  await expect(page.locator('#calendarGrid [data-google-event="copy-1"]')).toBeVisible();
  await expect(page.locator('#calendarGrid [data-google-event="timed"]')).toBeVisible();
});
test('월간: 반복 일정은 그 한 번만(반복 규칙 없이) 복사하고 알림에 적는다',async({page})=>{
  const state=await open(page,'month');
  const ev=page.locator('#calendarGrid [data-google-event="rec"]');
  await settleMonth(page);
  const {to,b}=await monthPoints(page,'rec','2026-10-29');
  await page.keyboard.down('Control');
  const release=await drag(page,ev,(to.x+to.width/2)-(b.x+b.width/2),(to.y+to.height/2)-(b.y+5),b);
  await release();await page.keyboard.up('Control');
  await expect.poll(()=>state.writes.length).toBe(1);
  expect(state.writes[0]).toMatchObject({action:'create-event',title:'반복 시험',start_iso:iso('2026-10-29','15:00')});
  expect(Object.keys(state.writes[0]).some(k=>/recur|rrule/i.test(k))).toBe(false);
  await expect(notice(page)).toContainText('반복 없이 이 일정만');
});
