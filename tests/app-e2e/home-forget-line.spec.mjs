// HOME-잊지말기한줄(2026-11-29 사용자 결정 시안 B, docs/design/approved/home-forget-line.md): 홈 '오늘 할 일' 칸 맨 아래 흐린 작은 한 줄
// '잊지 말기 n ›'(작은 주황 점 + 글자). 줄 전체가 눌리고 누르면 잊지 말기 화면. 0이면 줄도 자리도 없다.
// 숫자는 하단바 점·PC 메뉴 숫자와 같은 주인(home-asks.js). 화면을 열 때 숫자를 받은 뒤 칸을 한 번에 그린다(줄이 늦게 붙거나 빠지는 깜박임 없음).
// HOME-잊지말기줄하단(2026-11-30 사용자 결정): 폰 틀(760px 이하 — 하단 탭이 있는 폭: 폰 412·접은 폴드 344·펼친 폴드 기본 폭 690)에서는
// 같은 줄이 하단 탭 바로 위 얇은 줄(보이는 높이 26px)로 자리를 옮기고, 할 일 칸 안에는 남지 않는다. 자판이 올라오면 하단 탭과 함께 숨고, 다른 화면에는 없다.
// PC 틀(761px~ — 하단 탭 없음: '화면 크기 작게' 펼친 폴드 884·PC 1280)은 칸 맨 아래 한 줄 그대로.
// NAV-잊지말기홈맨아래(2026-11-30 23:41 사용자 결정): 메뉴에서 잊지 말기를 뺀 대신 홈 내용 맨 아래 늘 있는 입구(같은 부품). PC 틀은 그 입구가 같은 길이라
// 칸 맨 아래 줄은 보이지 않고 맨 아래 입구 하나다(폰 틀 띠는 그대로 — menu-drop-forget.spec.mjs).
// 서버는 흉내, 글은 모두 지어낸 것.
import {test,expect} from '@playwright/test';
import {openHome} from './helpers/home-entry.mjs';
const SB='https://xmlkxfjeagycwttklxjw.supabase.co';
const cid=n=>`c0000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const uid=n=>`10000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const cand=(n,over={})=>({id:cid(n),kind:'request',summary:`가짜 요청 ${n}`,due:null,source_kind:'telegram',source_id:`a0000000-0000-4000-8000-${String(n).padStart(12,'0')}`,source_day:'2026-10-06',evidence:'근거',project_id:null,organization_id:null,status:'open',task_id:null,task_due:null,created_at:`2026-10-06T0${n}:00:00Z`,decided_at:null,...over});
const base={workspace_id:'w',kind:'basket',title:null,created_at:'2026-10-06T00:00:00Z',updated_at:'2026-10-06T00:00:00Z',archived_at:null,ai_export_allowed:true,metadata:{},attachments:[]};
const note=(n,over={})=>({...base,id:uid(n),raw_text:`지어낸 업데이트 ${n}`,occurred_at:`2026-10-06T0${n}:30:00Z`,...over});

async function fixture(page,{width,cands,notes}){
  await page.setViewportSize({width,height:900});
  await openHome(page,{beforeLoad:async()=>{
    await page.route(u=>u.origin===SB&&u.pathname==='/rest/v1/rpc/app_my_features',r=>r.fulfill({json:['telegram']}));
    await page.route(u=>u.origin===SB&&u.pathname==='/rest/v1/app_todo_candidates',r=>{
      const req=r.request(),q=new URL(req.url()).searchParams;
      if(req.method()==='PATCH'){
        const id=q.get('id').replace(/^eq\./,''),from=q.get('status').replace(/^eq\./,''),body=req.postDataJSON(),row=cands.find(c=>c.id===id&&c.status===from);
        if(!row)return r.fulfill({json:[]});
        Object.assign(row,body);return r.fulfill({json:[{id,status:row.status,task_id:row.task_id,decided_at:row.decided_at}]});
      }
      let out=cands;const st=q.get('status');
      if(st==='eq.open')out=out.filter(c=>c.status==='open');else if(st?.startsWith('in.'))out=out.filter(c=>c.status!=='open');
      if(q.get('source_kind')==='eq.telegram')out=out.filter(c=>c.source_kind==='telegram');
      return r.fulfill({json:out});
    });
    await page.route(u=>u.origin===SB&&u.pathname==='/rest/v1/app_todo_feedback',r=>r.request().method()==='POST'?r.fulfill({status:201,json:[{id:'e0000000-0000-4000-8000-000000000001'}]}):r.fulfill({json:[]}));
    await page.route(u=>u.origin===SB&&u.pathname==='/rest/v1/app_feed_items',r=>r.fulfill({json:[]}));
    await page.route(u=>u.origin===SB&&u.pathname==='/rest/v1/app_journal_memorable',r=>r.fulfill({json:[]}));
    await page.route(u=>u.origin===SB&&u.pathname==='/rest/v1/app_record_links',r=>r.fulfill({json:[]}));
    await page.route(u=>u.origin===SB&&u.pathname==='/rest/v1/app_notes',r=>{
      const req=r.request(),q=new URL(req.url()).searchParams;
      if(req.method()!=='GET')return r.fulfill({json:[]});
      if(q.get('metadata'))return r.fulfill({json:[]});
      return r.fulfill({json:notes.filter(n=>!q.get('kind')||'eq.'+n.kind===q.get('kind'))});
    });
    await page.route(u=>u.origin===SB&&u.pathname==='/functions/v1/ai-assist',r=>{
      let body=null;try{body=r.request().postDataJSON();}catch{body=null;}
      if(body?.kind==='journal_memorable')return r.fulfill({json:{ok:true,kind:'journal_memorable',day:body.day,skipped:'fresh'}});
      return r.fallback();
    });
  }});
  await expect(page.locator('#homeView [data-journal-day]')).toBeVisible();
}
// 할 일 칸이 기다림이 아닌 모양으로 그려질 때마다 '잊지 말기' 줄이 있었는지·어디 붙었는지 적는다(화면 열 때 줄이 바뀌거나 자리가 옮겨 가는지 보려고).
const watchBox=page=>page.addInitScript(()=>{
  window.__forgetSeen=[];
  const look=()=>{const box=document.querySelector('#homeView [data-journal-tasks] > [data-journal-group="todo"]');
    if(!box||box.querySelector(':scope > [data-wait]'))return;
    const el=box.querySelector(':scope > [data-home-forget]');
    const v=el?el.textContent+'|'+getComputedStyle(el).position:'';
    if(window.__forgetSeen[window.__forgetSeen.length-1]!==v)window.__forgetSeen.push(v);};
  new MutationObserver(look).observe(document,{subtree:true,childList:true,characterData:true});
});
const line=page=>page.locator('#homeView [data-home-forget]');
const box=page=>page.locator('#homeView [data-journal-tasks] > [data-journal-group="todo"]');
// FORGETWORK(2026-12-14 사용자 결정, 요청 4411): 처리 전 후보는 세지 않는다 — 잊지 말기 2 = 미분류 업데이트 둘(후보 줄이 있어도 0으로 셈).
const two=()=>({cands:[cand(1),cand(2,{status:'dismissed',decided_at:'2026-10-06T05:00:00Z'})],notes:[note(4),note(5)]});
const none=()=>({cands:[cand(1,{status:'tasked',decided_at:'2026-10-06T05:00:00Z'})],notes:[note(1,{archived_at:'2026-10-06T06:00:00Z'})]});
// 폰에서 자판이 올라온 모양(대부분의 안드로이드 브라우저: 보이는 창 높이만 줄어든다 — ui-keyboard-tabbar.spec.mjs와 같은 흉내).
const keyboard=(page,open)=>page.evaluate(open=>{if(open)Object.defineProperty(window.visualViewport,'height',{configurable:true,value:444});else delete window.visualViewport.height;visualViewport.dispatchEvent(new Event('resize'));},open);
const padBottom=page=>page.locator('#homeView').evaluate(el=>parseFloat(getComputedStyle(el).paddingBottom));

// 폰 틀: 하단 탭 바로 위 얇은 줄.
for(const width of [412,344,690]){
  test(`${width}px 폰 틀: 잊지 말기 2 → 하단 탭 바로 위 얇은 줄 '잊지 말기 2 ›', 칸 안에는 없음, 누르면 잊지 말기 화면`,async({page})=>{
    await watchBox(page);
    await fixture(page,{width,...two()});
    await expect(line(page)).toBeVisible();
    await expect(line(page)).toHaveText('잊지 말기 2›');
    const tabs=page.locator('.mobile-tabs');await expect(tabs).toBeVisible();
    const pos=await page.evaluate(()=>{const el=document.querySelector('#homeView [data-home-forget]'),t=document.querySelector('.mobile-tabs').getBoundingClientRect(),r=el.getBoundingClientRect(),b=document.querySelector('#homeView [data-journal-tasks] > [data-journal-group="todo"]').getBoundingClientRect();
      const s=getComputedStyle(el),hit=getComputedStyle(el,'::before');const cx=r.left+r.width/2,cy=r.top+r.height/2,top=document.elementFromPoint(cx,cy);
      return {bottom:r.bottom,tabTop:t.top,h:r.height,left:r.left,right:r.right,vw:innerWidth,pos:s.position,size:parseFloat(s.fontSize),w:Number(s.fontWeight),hit:parseFloat(hit.height),boxBottom:b.bottom,lineTop:r.top,onTop:!!top&&el.contains(top),dot:getComputedStyle(el.querySelector('.journal-forget-dot')).backgroundColor};});
    // 줄 아래끝 = 하단 탭 위끝(±1px), 보이는 높이 약 26px, 화면 폭 가득, 흐린 작은 글자·굵지 않음, 주황 점.
    expect(Math.abs(pos.bottom-pos.tabTop)).toBeLessThanOrEqual(1);
    expect(Math.abs(pos.h-26)).toBeLessThanOrEqual(1);
    expect(pos.left).toBe(0);expect(pos.right).toBe(pos.vw);
    expect(pos.pos).toBe('fixed');
    expect(pos.size).toBeLessThanOrEqual(13);expect(pos.w).toBeLessThan(600);
    expect(pos.dot).not.toBe('rgba(0, 0, 0, 0)');
    // 누르는 범위 44px: 보이는 26px + 위쪽으로만 18px(하단 탭 쪽으로 넘지 않음).
    expect(Math.round(pos.h+pos.hit)).toBeGreaterThanOrEqual(44);
    expect(pos.onTop).toBe(true);
    // 할 일 칸 안에는 없다(칸 아래끝보다 아래, 칸 높이에 들지 않음).
    expect(pos.lineTop).toBeGreaterThanOrEqual(pos.boxBottom);
    // 홈 내용 끝 여백이 줄 높이만큼 더 잡힌다(22 + 26). 원래 끝 여백 22px가 위로 넓힌 누르는 범위(18px)를 덮는다.
    expect(Math.abs(await padBottom(page)-(22+26))).toBeLessThanOrEqual(1);
    // 맨 아래까지 내리면 홈 마지막 칸이 줄의 누르는 범위(줄 위 18px)보다 위에서 끝난다(가리지도 눌리지도 않음).
    await page.evaluate(()=>window.scrollTo({top:document.documentElement.scrollHeight,behavior:'instant'}));
    const end=await page.evaluate(()=>{const v=document.querySelector('#homeView'),kids=[...v.querySelectorAll(':scope > *')].filter(e=>e.getClientRects().length&&getComputedStyle(e).position!=='fixed');
      const last=Math.max(...kids.map(e=>e.getBoundingClientRect().bottom)),r=document.querySelector('#homeView [data-home-forget]').getBoundingClientRect();return {last,hitTop:r.top-18};});
    expect(end.last).toBeLessThanOrEqual(end.hitTop+1);
    // 하단바 점과 같은 값.
    expect(await page.evaluate(()=>document.getElementById('appView').dataset.homeAsks)).toBe('2');
    // 화면 열 때 줄이 늦게 붙거나 숫자·자리가 바뀌지 않았다(칸이 그려진 첫 모양부터 하단 고정 '잊지 말기 2').
    // STAB-main간헐(S73-135): 할 일 칸은 숫자를 기다리지 않는다(띠는 고정 자리라 칸 높이에 들지 않음 — 기다리면 칸이 기다림 모양에서 목록으로 바뀌며 아래 줄을 밀었다).
    // 그래서 숫자를 받기 전 칸에는 띠가 없을 수 있고(''), 받은 뒤에는 처음부터 하단 고정 '잊지 말기 2' 하나 — 숫자·자리가 바뀌거나 생겼다 사라지지 않는다.
    expect(await page.evaluate(()=>window.__forgetSeen.slice(window.__forgetSeen[0]===''?1:0))).toEqual(['잊지 말기 2›|fixed']);
    await line(page).click();
    await expect(page.locator('#basketView [data-forget-section]')).toBeVisible();
    await expect(page.locator('#basketView [data-forget-section] .nbx-list [data-nbx-row]')).toHaveCount(2);
    // 다른 화면(잊지 말기·일정)에는 줄이 없다(하단 탭 위 자리에 다른 줄만).
    await expect(line(page)).toBeHidden();
    await page.evaluate(()=>window.KPTURouter.go('calendar'));
    await expect.poll(()=>page.evaluate(()=>window.KPTURouter.current)).toBe('calendar');
    await expect(page.locator('#calendarView')).toBeVisible();
    await expect(line(page)).toBeHidden();
  });

  test(`${width}px 폰 틀: 자판이 올라오면 하단 탭과 함께 줄도 숨고, 내리면 돌아온다`,async({page})=>{
    await fixture(page,{width,...two()});
    await expect(line(page)).toBeVisible();
    // 홈 '오늘 한 일' 입력칸에 쓰는 중(자판 감지는 accessibility-dialog.js 한 곳).
    await page.locator('#homeView #journalLineInput').focus();
    await keyboard(page,true);
    await expect(page.locator('body')).toHaveClass(/kptu-mobile-keyboard/);
    await expect(page.locator('.mobile-tabs')).toBeHidden();
    await expect(line(page)).toBeHidden();
    await keyboard(page,false);
    await expect(page.locator('.mobile-tabs')).toBeVisible();
    await expect(line(page)).toBeVisible();
  });

  test(`${width}px 폰 틀: 잊지 말기 0 → 줄도 자리도 없음, 홈 아래 여백 그대로`,async({page})=>{
    await watchBox(page);
    await fixture(page,{width,...none()});
    await expect(box(page).locator(':scope > [data-wait]')).toHaveCount(0);
    await page.waitForLoadState('networkidle');
    await expect(line(page)).toHaveCount(0);
    expect(await padBottom(page)).toBe(22);
    expect(await page.evaluate(()=>window.__forgetSeen)).toEqual(['']);
  });
}

// PC 틀(하단 탭 없음): NAV-잊지말기홈맨아래 — 칸 맨 아래 줄 대신 홈 맨 아래 늘 있는 입구 하나(같은 모양).
const end=page=>page.locator('#homeView [data-home-forget-end]');
for(const width of [884,1280]){
  test(`${width}px PC 틀: 잊지 말기 2 → 칸 맨 아래 줄은 보이지 않고 홈 맨 아래 '잊지 말기 2 ›' 한 줄, 누르면 잊지 말기 화면`,async({page})=>{
    await watchBox(page);
    await fixture(page,{width,...two()});
    await expect(page.locator('.mobile-tabs')).toBeHidden();
    await expect(line(page)).toBeHidden();
    await expect(end(page)).toBeVisible();
    await expect(end(page)).toHaveText('잊지 말기 2›');
    const look=await end(page).evaluate(el=>{const s=getComputedStyle(el),dot=getComputedStyle(el.querySelector('.journal-forget-dot'));
      return {h:el.getBoundingClientRect().height,pos:s.position,w:Number(s.fontWeight),size:parseFloat(s.fontSize),border:s.borderTopStyle,dot:dot.backgroundColor};});
    expect(look.pos).toBe('static');
    expect(look.h).toBeGreaterThanOrEqual(44);
    expect(look.w).toBeLessThan(600);
    expect(look.size).toBeLessThanOrEqual(13);
    expect(look.border).toBe('solid');
    expect(look.dot).not.toBe('rgba(0, 0, 0, 0)');
    expect(await page.evaluate(()=>document.getElementById('appView').dataset.homeAsks)).toBe('2');
    await end(page).scrollIntoViewIfNeeded();
    await end(page).click();
    await expect(page.locator('#basketView [data-forget-section]')).toBeVisible();
    await expect(page.locator('#basketView [data-forget-section] .nbx-list [data-nbx-row]')).toHaveCount(2);
  });

  test(`${width}px PC 틀: 잊지 말기 0 → 줄도 자리도 없음, 화면 열 때 줄이 생겼다 사라지지 않음`,async({page})=>{
    await watchBox(page);
    await fixture(page,{width,...none()});
    await expect(box(page).locator(':scope > [data-wait]')).toHaveCount(0);
    await page.waitForLoadState('networkidle');
    await expect(line(page)).toHaveCount(0);
    expect(await page.evaluate(()=>window.__forgetSeen)).toEqual(['']);
  });
}
