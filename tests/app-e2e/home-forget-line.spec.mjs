// HOME-잊지말기한줄(2026-11-29 사용자 결정 시안 B, docs/design/approved/home-forget-line.md): 홈 '오늘 할 일' 칸 맨 아래 흐린 작은 한 줄
// '잊지 말기 n ›'(작은 주황 점 + 글자). 줄 전체가 눌리고 누르면 잊지 말기 화면. 0이면 줄도 자리도 없다.
// 숫자는 하단바 점·PC 메뉴 숫자와 같은 주인(home-asks.js). 화면을 열 때 숫자를 받은 뒤 칸을 한 번에 그린다(줄이 늦게 붙거나 빠지는 깜박임 없음).
// HOME-잊지말기줄하단(2026-11-30 사용자 결정): 폰 틀(760px 이하 — 하단 탭이 있는 폭: 폰 412·접은 폴드 344·펼친 폴드 기본 폭 690)에서는
// 같은 줄이 하단 탭 바로 위 얇은 줄(보이는 높이 26px)로 자리를 옮기고, 할 일 칸 안에는 남지 않는다. 자판이 올라오면 하단 탭과 함께 숨고, 다른 화면에는 없다.
// PC 틀(761px~ — 하단 탭 없음: '화면 크기 작게' 펼친 폴드 884·PC 1280)은 칸 맨 아래 한 줄 그대로.
// NAV-잊지말기홈맨아래(2026-11-30 23:41 사용자 결정): 메뉴에서 잊지 말기를 뺀 대신 홈 내용 맨 아래 늘 있는 입구(같은 부품). PC 틀은 그 입구가 같은 길이라
// 칸 맨 아래 줄은 보이지 않고 맨 아래 입구 하나다(폰 틀 띠는 그대로 — menu-drop-forget.spec.mjs).
// HOME-오늘한장 TODAY-1(2026-12-12 사용자 결정 2·7): 입구는 홈 '오늘 한 장' 칸(일정 칸 아래 줄들) 맨 끝 하나뿐이다 — 폰 하단 탭 위 띠와 할 일 칸 맨 아래 줄은 없앴다(같은 길 중복).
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
const end=page=>page.locator('#homeView [data-home-forget-end]');
// FORGETWORK(2026-12-14 사용자 결정, 요청 4411): 처리 전 후보는 세지 않는다 — 잊지 말기 2 = 미분류 업데이트 둘(후보 줄이 있어도 0으로 셈).
const two=()=>({cands:[cand(1),cand(2,{status:'dismissed',decided_at:'2026-10-06T05:00:00Z'})],notes:[note(4),note(5)]});
const none=()=>({cands:[cand(1,{status:'tasked',decided_at:'2026-10-06T05:00:00Z'})],notes:[note(1,{archived_at:'2026-10-06T06:00:00Z'})]});
const padBottom=page=>page.locator('#homeView').evaluate(el=>parseFloat(getComputedStyle(el).paddingBottom));

for(const width of [412,344,690,884,1280]){
  test(`${width}px: 잊지 말기 2 → '오늘 한 장' 맨 끝 입구 '잊지 말기 2 ›' 하나(하단 탭 위 띠·할 일 칸 줄 없음), 누르면 잊지 말기 화면`,async({page})=>{
    await fixture(page,{width,...two()});
    await expect(end(page)).toBeVisible();
    await expect(end(page)).toHaveText('잊지 말기 2›');
    // 같은 길은 하나: 홈 안 잊지 말기 줄은 이 입구 하나, 화면에 고정된 띠 없음.
    await expect(page.locator('#homeView .journal-forget-line')).toHaveCount(1);
    await expect(page.locator('#homeView [data-home-forget]')).toHaveCount(0);
    const look=await end(page).evaluate(el=>{const s=getComputedStyle(el),dot=getComputedStyle(el.querySelector('.journal-forget-dot')),sheet=el.closest('[data-today-sheet]');
      return {inSheet:!!sheet,last:!!sheet&&sheet.lastElementChild.contains(el),h:el.getBoundingClientRect().height,pos:s.position,w:Number(s.fontWeight),size:parseFloat(s.fontSize),dot:dot.backgroundColor};});
    expect(look.inSheet).toBe(true);expect(look.last).toBe(true);
    expect(look.pos).toBe('static');
    expect(look.h).toBeGreaterThanOrEqual(44);
    expect(look.w).toBeLessThan(600);
    expect(look.size).toBeLessThanOrEqual(13);
    expect(look.dot).not.toBe('rgba(0, 0, 0, 0)');
    // 띠 자리만큼 더 잡던 홈 끝 여백도 없다(폰 22px 그대로).
    if(width<=760)expect(await padBottom(page)).toBe(22);
    expect(await page.evaluate(()=>document.getElementById('appView').dataset.homeAsks)).toBe('2');
    await end(page).scrollIntoViewIfNeeded();
    await end(page).click();
    await expect(page.locator('#basketView [data-forget-section]')).toBeVisible();
    await expect(page.locator('#basketView [data-forget-section] .nbx-list [data-nbx-row]')).toHaveCount(2);
  });

  test(`${width}px: 잊지 말기 0 → 입구는 그대로 '잊지 말기 ›'(점 없음), 다른 줄 없음`,async({page})=>{
    await fixture(page,{width,...none()});
    await expect(end(page)).toHaveText('잊지 말기›');
    await expect(end(page).locator('.journal-forget-dot')).toHaveCount(0);
    await expect(page.locator('#homeView .journal-forget-line')).toHaveCount(1);
    if(width<=760)expect(await padBottom(page)).toBe(22);
  });
}
