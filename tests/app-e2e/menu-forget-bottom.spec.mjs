// NAV-잊지말기메뉴맨아래(2026-11-30 17:34 사용자 결정 "잊지말기는 생각해보니 알림이 있을 때만 들어갈 수 있으면 안될 거 같고 그냥 항상 들어갈 수 있는 입구도
// 있긴 해야할듯. 메뉴 최하단이 좋을 것 같고 / 폰 홈화면에서는 내가 요구한 알림이 있을 때 하단바 위에 얇은 띠가 생기는건 그대로 진행"):
// - [잊지 말기]는 메뉴에 늘 있다. 처음 구성에서 자리는 메뉴 맨 아래(아래 칸 끝 = 폰 [메뉴] 창 선 아래 마지막 줄, PC 왼쪽 메뉴 맨 아래 묶음 마지막 줄).
// - 메뉴 순서를 저장한 사람은 그 순서 그대로(옮기면 옮긴 자리). 메뉴 수정 목록·하단바 고르기 후보에 있다.
// - 폰 홈 하단 탭 위 얇은 줄(HOME-잊지말기줄하단)은 있을 때만 그대로. 0이어도 메뉴 줄로 들어간다. 옛 주소 ?view=basket은 그대로.
// 서버는 흉내, 글은 모두 지어낸 것.
import {test,expect} from '@playwright/test';
import {openHome} from './helpers/home-entry.mjs';
import {accountButton} from './helpers/shell-navigation.mjs';
const SB='https://xmlkxfjeagycwttklxjw.supabase.co';
const cid=n=>`c0000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const uid=n=>`10000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const cand=(n,over={})=>({id:cid(n),kind:'request',summary:`가짜 요청 ${n}`,due:null,source_kind:'telegram',source_id:`a0000000-0000-4000-8000-${String(n).padStart(12,'0')}`,source_day:'2026-10-06',evidence:'근거',project_id:null,organization_id:null,status:'open',task_id:null,task_due:null,created_at:`2026-10-06T0${n}:00:00Z`,decided_at:null,...over});
const base={workspace_id:'w',kind:'basket',title:null,created_at:'2026-10-06T00:00:00Z',updated_at:'2026-10-06T00:00:00Z',archived_at:null,ai_export_allowed:true,metadata:{},attachments:[]};
const note=(n,over={})=>({...base,id:uid(n),raw_text:`지어낸 메모 ${n}`,occurred_at:`2026-10-06T0${n}:30:00Z`,...over});
const two=()=>({cands:[cand(1),cand(2,{status:'dismissed',decided_at:'2026-10-06T05:00:00Z'})],notes:[note(4)]});
const none=()=>({cands:[cand(1,{status:'tasked',decided_at:'2026-10-06T05:00:00Z'})],notes:[note(1,{archived_at:'2026-10-06T06:00:00Z'})]});

async function fixture(page,{width,cands,notes,query='',menuLayout}){
  await page.setViewportSize({width,height:900});
  const opts={query,beforeLoad:async()=>{
    await page.route(u=>u.origin===SB&&u.pathname==='/rest/v1/rpc/app_my_features',r=>r.fulfill({json:['telegram']}));
    await page.route(u=>u.origin===SB&&u.pathname==='/rest/v1/app_todo_candidates',r=>{
      const q=new URL(r.request().url()).searchParams;
      if(r.request().method()!=='GET')return r.fulfill({json:[]});
      let out=cands;const st=q.get('status');
      if(st==='eq.open')out=out.filter(c=>c.status==='open');else if(st?.startsWith('in.'))out=out.filter(c=>c.status!=='open');
      if(q.get('source_kind')==='eq.telegram')out=out.filter(c=>c.source_kind==='telegram');
      return r.fulfill({json:out});
    });
    await page.route(u=>u.origin===SB&&u.pathname==='/rest/v1/app_todo_feedback',r=>r.fulfill({json:[]}));
    await page.route(u=>u.origin===SB&&u.pathname==='/rest/v1/app_feed_items',r=>r.fulfill({json:[]}));
    await page.route(u=>u.origin===SB&&u.pathname==='/rest/v1/app_journal_memorable',r=>r.fulfill({json:[]}));
    await page.route(u=>u.origin===SB&&u.pathname==='/rest/v1/app_record_links',r=>r.fulfill({json:[]}));
    await page.route(u=>u.origin===SB&&u.pathname==='/rest/v1/app_notes',r=>{
      const req=r.request(),q=new URL(req.url()).searchParams;
      if(req.method()!=='GET'||q.get('metadata'))return r.fulfill({json:[]});
      return r.fulfill({json:notes.filter(n=>!q.get('kind')||'eq.'+n.kind===q.get('kind'))});
    });
    await page.route(u=>u.origin===SB&&u.pathname==='/functions/v1/ai-assist',r=>{
      let body=null;try{body=r.request().postDataJSON();}catch{body=null;}
      if(body?.kind==='journal_memorable')return r.fulfill({json:{ok:true,kind:'journal_memorable',day:body.day,skipped:'fresh'}});
      return r.fallback();
    });
  }};
  if(menuLayout!==undefined)opts.menuLayout=menuLayout;
  const got=await openHome(page,opts);
  await expect(page.locator('#appView')).toHaveClass(/kptu-ui-ready/,{timeout:20000});
  return got;
}
const line=page=>page.locator('#homeView [data-home-forget]');
const keyOf=el=>el.dataset.reorderId||el.dataset.menuId||el.dataset.view||(el.dataset.basketKindNav?'note':'');
// 폰 [메뉴] 창: 보이는 메뉴 칸 이름 순서와 아래 칸 선 자리.
const sheetRows=page=>page.locator('#mobileMenu nav[aria-label="더 보기"]').evaluate(nav=>[...nav.children].map(el=>el.matches('[data-menu-tail-line]')?'|':(el.dataset.reorderId||el.dataset.menuId||el.dataset.view||'')));
// PC 왼쪽 메뉴: 보이는 머리 줄 순서와 빈 공간(맨 아래 묶음 경계) 자리.
const sideRows=page=>page.locator('#appNav').evaluate(nav=>[...nav.children].filter(el=>el.matches('.sidebar-spacer')||(el.matches('.nav-btn:not(.nav-home-mid):not(.nav-quick-links)')&&el.getClientRects().length)).map(el=>el.matches('.sidebar-spacer')?'|':(el.dataset.menuId||el.dataset.view||(el.dataset.basketKindNav?'note':''))));
async function openEdit(page,width){
  await accountButton(page).click();
  const panel=page.locator(width<=760?'#mobileMenu':'#sidebarAccountPanel');
  await expect(panel).toBeVisible();
  await panel.locator('[data-menu-edit-open]').click();
  await expect(page.locator('#menuEditModal')).toBeVisible();
}
async function openSheet(page){
  await page.locator('#mobileMenuTab').click();
  await expect(page.locator('#mobileMenu')).toBeVisible();
}

test('412px 새 계정: 폰 [메뉴] 창 맨 아래(선 아래 마지막 줄)가 잊지 말기, 누르면 잊지 말기 화면',async({page})=>{
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await fixture(page,{width:412,...two(),menuLayout:null});
  await openSheet(page);
  const rows=await sheetRows(page);
  expect(rows.at(-1)).toBe('basket');
  expect(rows.at(-2)).toBe('|');
  expect(rows.filter(r=>r==='basket')).toHaveLength(1);
  const last=page.locator('#mobileMenu nav[aria-label="더 보기"] > button').last();
  await expect(last).toHaveText('잊지 말기');
  await last.click();
  await expect.poll(()=>page.evaluate(()=>window.KPTURouter.current)).toBe('basket');
  await expect(page.locator('#basketView')).toHaveAttribute('data-kind','memo');
  expect(errors).toEqual([]);
});

test('1280px 새 계정: PC 왼쪽 메뉴 맨 아래 묶음 마지막 줄이 잊지 말기, 누르면 잊지 말기 화면',async({page})=>{
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await fixture(page,{width:1280,...two(),menuLayout:null});
  const rows=await sideRows(page);
  expect(rows.at(-1)).toBe('basket');
  expect(rows.at(-2)).toBe('|');
  const item=page.locator('#appNav .nav-btn[data-view="basket"]');
  await expect(item).toBeVisible();await expect(item).toHaveText('잊지 말기');
  await item.click();
  await expect.poll(()=>page.evaluate(()=>window.KPTURouter.current)).toBe('basket');
  await expect(page.locator('#basketView')).toBeVisible();
  expect(errors).toEqual([]);
});

for(const width of [412,1280]){
  test(`${width}px 새 계정: 메뉴 수정 목록 맨 아래에 잊지 말기가 있고 옮길 수 있는 칸이다`,async({page})=>{
    await fixture(page,{width,...two(),menuLayout:null});
    await openEdit(page,width);
    const modal=page.locator('#menuEditModal');
    const ids=await modal.locator('[data-reorder-id]').evaluateAll(rows=>rows.filter(r=>r.getClientRects().length).map(row=>row.dataset.reorderId));
    expect(ids.filter(id=>id==='basket')).toHaveLength(1);
    expect(ids.at(-1)).toBe('basket');
  });

  test(`${width}px: 잊지 말기 2 → 홈 잊지 말기 줄(${width<=760?'하단 탭 바로 위':'오늘 할 일 칸 아래'})도 그대로 들어간다`,async({page})=>{
    await fixture(page,{width,...two(),menuLayout:null});
    await expect(line(page)).toBeVisible();
    await expect(line(page)).toHaveText('잊지 말기 2›');
    expect(await line(page).evaluate(el=>getComputedStyle(el).position)).toBe(width<=760?'fixed':'static');
    await line(page).click();
    await expect.poll(()=>page.evaluate(()=>window.KPTURouter.current)).toBe('basket');
    await expect(page.locator('#basketView [data-forget-section] .nbx-list [data-nbx-row]')).toHaveCount(2);
  });

  test(`${width}px: 잊지 말기 0 → 홈 줄은 없고 메뉴 맨 아래 줄로 늘 들어간다`,async({page})=>{
    await fixture(page,{width,...none(),menuLayout:null});
    await page.waitForLoadState('networkidle');
    await expect(page.locator('#homeView [data-journal-tasks] > [data-journal-group="todo"] > [data-wait]')).toHaveCount(0);
    await expect(line(page)).toHaveCount(0);
    if(width<=760){
      await openSheet(page);
      await page.locator('#mobileMenu nav[aria-label="더 보기"] > button[data-view="basket"]').click();
    }else{
      await page.locator('#appNav .nav-btn[data-view="basket"]').click();
    }
    await expect.poll(()=>page.evaluate(()=>window.KPTURouter.current)).toBe('basket');
    await expect(page.locator('#basketView')).toBeVisible();
  });

  test(`${width}px: 옛 주소 ?view=basket으로 열면 잊지 말기 화면`,async({page})=>{
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await fixture(page,{width,...two(),query:'?view=basket',menuLayout:null});
    await expect.poll(()=>page.evaluate(()=>window.KPTURouter.current)).toBe('basket');
    await expect(page.locator('#basketView')).toBeVisible();
    await expect(page.locator('#basketView')).toHaveAttribute('data-kind','memo');
    expect(errors).toEqual([]);
  });
}

// 메뉴 순서를 저장한 사람은 그 순서 그대로(사용자 순서가 이긴다): 하단바에 잊지 말기를 둔 사람은 하단바 그 자리에, 서버 값은 고치지 않는다.
test('412px 저장값 하단바 [홈·잊지 말기·일정…] → 잊지 말기는 하단바 그 자리 그대로, 서버 값 그대로',async({page})=>{
  const {prefs}=await fixture(page,{width:412,...two()});
  const tabs=await page.locator('#appView .mobile-tabs > button').evaluateAll(list=>list.map(b=>b.id==='mobileMenuTab'?'menu':b.dataset.menuId||b.dataset.view||b.dataset.basketKindNav));
  expect(tabs.slice(0,2)).toEqual(['home','basket']);
  await openSheet(page);
  expect((await sheetRows(page)).includes('basket')).toBe(false);
  expect(prefs.patches).toEqual([]);
});

// 화면을 열 때 메뉴 구성이 바뀌지 않는다(한 번에 그리기): 처음 모양(index.html)이 기본 구성과 같아 PC 왼쪽 메뉴 순서가 화면이 보인 뒤 한 번도 바뀌지 않는다.
test('1280px 새 계정: 화면이 보인 뒤 PC 왼쪽 메뉴 순서가 바뀌지 않는다(잊지 말기는 처음부터 맨 아래)',async({page})=>{
  await page.addInitScript(()=>{
    window.__sideSeen=[];
    const look=()=>{
      if(!document.querySelector('#appView.kptu-ui-ready'))return;
      const nav=document.querySelector('#appNav');if(!nav)return;
      const v=[...nav.children].filter(el=>el.matches('.sidebar-spacer,.nav-btn')).map(el=>el.matches('.sidebar-spacer')?'|':(el.dataset.menuId||el.dataset.view||el.dataset.basketKindNav||'')).join(',');
      if(window.__sideSeen[window.__sideSeen.length-1]!==v)window.__sideSeen.push(v);
    };
    new MutationObserver(look).observe(document,{subtree:true,childList:true,attributes:true,attributeFilter:['class']});
  });
  await fixture(page,{width:1280,...two(),menuLayout:null});
  await page.waitForLoadState('networkidle');
  const seen=await page.evaluate(()=>window.__sideSeen);
  expect(seen).toHaveLength(1);
  expect(seen[0].split(',').slice(-3)).toEqual(['|','basket','']);
});
