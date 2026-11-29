// HOME-잊지말기한줄(2026-11-29 사용자 결정 시안 B, docs/design/approved/home-forget-line.md): 홈 '오늘 할 일' 칸 맨 아래 흐린 작은 한 줄
// '잊지 말기 n ›'(작은 주황 점 + 글자). 줄 전체가 눌리고 누르면 잊지 말기 화면. 0이면 줄도 자리도 없다.
// 숫자는 하단바 점·PC 메뉴 숫자와 같은 주인(home-asks.js). 화면을 열 때 숫자를 받은 뒤 칸을 한 번에 그린다(줄이 늦게 붙거나 빠지는 깜박임 없음).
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
// 할 일 칸이 기다림이 아닌 모양으로 그려질 때마다 '잊지 말기' 줄이 있었는지 적는다(화면 열 때 줄 수가 바뀌는지 보려고).
const watchBox=page=>page.addInitScript(()=>{
  window.__forgetSeen=[];
  const look=()=>{const box=document.querySelector('#homeView [data-journal-tasks] > [data-journal-group="todo"]');
    if(!box||box.querySelector(':scope > [data-wait]'))return;
    const v=box.querySelector(':scope > [data-home-forget]')?.textContent||'';
    if(window.__forgetSeen[window.__forgetSeen.length-1]!==v)window.__forgetSeen.push(v);};
  new MutationObserver(look).observe(document,{subtree:true,childList:true,characterData:true});
});
const line=page=>page.locator('#homeView [data-journal-tasks] > [data-journal-group="todo"] > [data-home-forget]');
const box=page=>page.locator('#homeView [data-journal-tasks] > [data-journal-group="todo"]');

for(const width of [412,1280]){
  test(`${width}px: 잊지 말기 2 → 칸 맨 아래 '잊지 말기 2 ›' 한 줄, 누르면 잊지 말기 화면`,async({page})=>{
    await watchBox(page);
    await fixture(page,{width,cands:[cand(1),cand(2,{status:'dismissed',decided_at:'2026-10-06T05:00:00Z'})],notes:[note(4)]});
    await expect(line(page)).toBeVisible();
    await expect(line(page)).toHaveText('잊지 말기 2›');
    // 칸 맨 아래(마지막 자식), 흐린 작은 글자·굵지 않음, 누르는 범위 44px 이상, 주황 점.
    expect(await box(page).evaluate(b=>b.lastElementChild?.matches('[data-home-forget]'))).toBe(true);
    const look=await line(page).evaluate(el=>{const s=getComputedStyle(el),dot=getComputedStyle(el.querySelector('.journal-forget-dot'));
      return {h:el.getBoundingClientRect().height,w:Number(s.fontWeight),size:parseFloat(s.fontSize),border:s.borderTopStyle,dot:dot.backgroundColor,warn:getComputedStyle(document.body).getPropertyValue('--kptu-warning').trim()};});
    expect(look.h).toBeGreaterThanOrEqual(44);
    expect(look.w).toBeLessThan(600);
    expect(look.size).toBeLessThanOrEqual(13);
    expect(look.border).toBe('solid');
    expect(look.dot).not.toBe('rgba(0, 0, 0, 0)');
    // 하단바 점·PC 메뉴 숫자와 같은 값.
    expect(await page.evaluate(()=>document.getElementById('appView').dataset.homeAsks)).toBe('2');
    // 화면 열 때 줄이 늦게 붙거나 숫자가 바뀌지 않았다(칸이 그려진 첫 모양부터 '잊지 말기 2').
    expect(await page.evaluate(()=>window.__forgetSeen)).toEqual(['잊지 말기 2›']);
    await line(page).click();
    await expect(page.locator('#basketView [data-forget-section]')).toBeVisible();
    await expect(page.locator('#basketView [data-forget-section] .nbx-list [data-nbx-row]')).toHaveCount(2);
  });

  test(`${width}px: 잊지 말기 0 → 줄도 자리도 없음, 화면 열 때 줄이 생겼다 사라지지 않음`,async({page})=>{
    await watchBox(page);
    await fixture(page,{width,cands:[cand(1,{status:'tasked',decided_at:'2026-10-06T05:00:00Z'})],notes:[note(1,{archived_at:'2026-10-06T06:00:00Z'})]});
    await expect(box(page).locator(':scope > [data-wait]')).toHaveCount(0);
    await page.waitForLoadState('networkidle');
    await expect(line(page)).toHaveCount(0);
    expect(await page.evaluate(()=>window.__forgetSeen)).toEqual(['']);
  });
}
