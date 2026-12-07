import {createRequire} from 'module';const {chromium}=createRequire('/home/claude/.npm-global/lib/node_modules/')('playwright');
import fs from 'fs';
const [,, origin, label, connected, device, out] = process.argv;
const H='/tmp/w_head/tests/app-e2e/helpers/';
const {enterLogin}=await import(H+'login-entry.mjs');
const {signInWithSession}=await import(H+'session-login.mjs');
const {installViewPrefsServer}=await import(H+'view-prefs-server.mjs');
const SB='https://xmlkxfjeagycwttklxjw.supabase.co';
const user={id:'user-1',email:'owner@example.org',user_metadata:{display_name:'관리자'}};
const workspace={id:'workspace-1',slug:'team',name:'웹2'};
const isC=connected==='1', phone=device==='phone';
fs.mkdirSync(out,{recursive:true});
const br=await chromium.launch();
const ctx=await br.newContext(phone?{viewport:{width:412,height:860},hasTouch:true,isMobile:true,deviceScaleFactor:2,timezoneId:'Asia/Seoul'}:{viewport:{width:1280,height:860},timezoneId:'Asia/Seoul'});
const page=await ctx.newPage();
const errors=[],calls=[];
page.on('pageerror',e=>errors.push(e.message));
await installViewPrefsServer(page,null);
await page.route(`${SB}/**`,async route=>{
  const req=route.request(),path=new URL(req.url()).pathname,today=new Date().toISOString();
  const ok=d=>route.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify(d??null)});
  if(path==='/auth/v1/token')return ok({access_token:'a',refresh_token:'r',expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600,user});
  if(path==='/auth/v1/user')return ok(user);
  if(path==='/functions/v1/google-calendar'){
    let act='';act=new URL(req.url()).searchParams.get('action')||'';
    calls.push(act);
    await new Promise(r=>setTimeout(r,600));
    if(act==='start')return ok({url:'https://accounts.example.org/oauth-start'});
    return ok(isC?{connected:true,enabled:true,email:'owner@example.org',selected:['c1'],calendars:[{id:'c1',summary:'합성 캘린더',primary:true}],events:[],eventColors:{}}:{connected:false,enabled:false,selected:[],calendars:[],events:[],eventColors:{}});
  }
  if(path.startsWith('/functions/v1/'))return ok({});
  if(path.startsWith('/rest/v1/rpc/'))return ok(null);
  if(path==='/rest/v1/app_workspace_members')return ok([{workspace_id:workspace.id,user_id:user.id,role:'owner',workspace,created_at:today}]);
  if(path==='/rest/v1/app_workspaces')return ok([workspace]);
  if(path==='/rest/v1/app_profiles')return ok([{user_id:user.id,display_name:'관리자'}]);
  if(path.startsWith('/rest/v1/'))return ok([]);
  return ok({});
});
await page.route('https://accounts.example.org/**',r=>r.fulfill({status:200,contentType:'text/html',body:'<h1>oauth-start reached</h1>'}));
await page.goto(`${origin}/app/?view=calendar`);
await enterLogin(page);
await signInWithSession(page,user.email);
await page.waitForFunction(()=>document.querySelector('#appView')?.classList.contains('kptu-ui-ready'),null,{timeout:20000});
// 위치 기록 시작
await page.evaluate(()=>{
  const shown=e=>!!e&&e.getClientRects().length>0;
  const rec=window.__rec={frames:[],stop:false,t0:null};
  const tick=()=>{ if(rec.stop)return;
    const cv=document.querySelector('#calendarView'),tb=cv?.querySelector('.calendar-toolbar'),p=document.getElementById('googleCalendarPanel');
    if(shown(cv)&&shown(tb)){ if(rec.t0===null)rec.t0=performance.now();
      const nx=tb.nextElementSibling;const body=document.querySelector('#calendarMonth,#calendarGrid,#calendarList,#calendarWeek,.calendar-grid');
      const r=e=>e&&e.getClientRects().length?Math.round(e.getBoundingClientRect().top*100)/100:null;
      const hd=document.getElementById('googleCalendarHeadBtn');
      rec.frames.push({t:Math.round(performance.now()-rec.t0),toolbarTop:r(tb),nextTop:r(nx),next:nx?.id||nx?.className||'',panelHidden:p?p.hidden:null,panelH:p&&shown(p)?Math.round(p.getBoundingClientRect().height*10)/10:0,panelTop:r(p),headBtn:r(hd),bodyTop:r(body),toolbarItems:[...cv.querySelectorAll('.calendar-toolbar :is(button,select)')].filter(shown).length});
    }
    requestAnimationFrame(()=>setTimeout(tick,0));};
  tick();
});
await page.evaluate(()=>window.KPTUDeferredFeatures.openView('calendar'));
await page.waitForSelector('#calendarView .calendar-toolbar #newEventBtn',{state:'visible',timeout:15000});
await page.screenshot({path:`${out}/1-opened.png`});
await page.waitForTimeout(1300);
const rec=await page.evaluate(()=>{window.__rec.stop=true;return window.__rec.frames});
const uniq=[];for(const f of rec){const k=JSON.stringify({...f,t:0});if(!uniq.length||uniq[uniq.length-1].k!==k)uniq.push({k,f})}
const result={label,connected:isC,device,calls:[...calls],frames:rec.length,
  distinctStates:uniq.length,states:uniq.map(u=>u.f),
  panelHiddenFinal:await page.evaluate(()=>document.getElementById('googleCalendarPanel')?.hidden),
  everOpened:rec.some(f=>f.panelHidden===false)};
await page.screenshot({path:`${out}/2-after1s.png`});
// 입력 도우미
const tap=async sel=>{const b=await page.locator(sel).first().boundingBox();if(!b)throw new Error('no box '+sel);const x=b.x+b.width/2,y=b.y+b.height/2;
  if(phone){const c=await ctx.newCDPSession(page);await c.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});await c.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await c.detach()}
  else await page.mouse.click(x,y)};
// ② 칸 열기 → 연결
await tap('#googleCalendarHeadBtn');
await page.waitForTimeout(400);
result.afterHeadTapPanelOpen=await page.evaluate(()=>!document.getElementById('googleCalendarPanel').hidden);
await page.screenshot({path:`${out}/3-panel-open.png`});
result.connectBtnVisible=await page.locator('#googleConnectBtn').isVisible();
result.accountLabel=await page.locator('#googleAccountLabel').textContent();
result.calChips=await page.locator('#googleCalendarList .cal-chip').count();
if(!isC&&result.connectBtnVisible){
  const nav=page.waitForURL(u=>u.href.startsWith('https://accounts.example.org/'),{timeout:5000}).then(()=>true).catch(()=>false);
  await tap('#googleConnectBtn');
  result.connectNavigated=await nav; result.callsAfter=[...calls];
  await page.screenshot({path:`${out}/4-after-connect.png`});
  await page.goto(`${origin}/app/?view=calendar`);
  await page.waitForFunction(()=>document.querySelector('#appView')?.classList.contains('kptu-ui-ready'),null,{timeout:20000}).catch(()=>{});
  await page.evaluate(()=>window.KPTUDeferredFeatures.openView('calendar'));
  await page.waitForSelector('#calendarView .calendar-toolbar #newEventBtn',{state:'visible',timeout:15000});
}
// ③ 보기 전환
const views=await page.evaluate(()=>[...document.querySelectorAll('[data-calendar-view]')].filter(b=>b.getClientRects().length).map(b=>b.dataset.calendarView));
result.views=views;result.viewSwitch=[];
for(const v of views){
  await tap(`[data-calendar-view="${v}"]`);await page.waitForTimeout(500);
  const st=await page.evaluate(v=>({pressed:document.querySelector(`[data-calendar-view="${v}"]`).getAttribute('aria-pressed'),panelHidden:document.getElementById('googleCalendarPanel')?.hidden}),v);
  result.viewSwitch.push({v,...st});
  await page.screenshot({path:`${out}/5-view-${v}.png`});
}
// 다른 화면 회귀
result.otherViews=[];
for(const v of ['home','meetings','files','calendar']){
  try{await page.evaluate(v=>window.KPTUDeferredFeatures.openView(v),v);await page.waitForTimeout(900);
    result.otherViews.push({v,visible:await page.locator(`#${v==='home'?'homeView':v+'View'}`).isVisible().catch(()=>null)});
  }catch(e){result.otherViews.push({v,err:String(e).slice(0,80)})}
}
result.errors=errors;
fs.writeFileSync(`${out}/result.json`,JSON.stringify(result,null,1));
console.log(JSON.stringify({label,connected:isC,device,calls:result.calls,distinct:result.distinctStates,everOpened:result.everOpened,headTap:result.afterHeadTapPanelOpen,connectBtn:result.connectBtnVisible,nav:result.connectNavigated,views:result.viewSwitch,other:result.otherViews,errors}));
await br.close();
