// V89-HM2 FORGET-두묶음(2026-12-08 사용자 결정, 시안 C — docs/design/approved/home-forget-two-groups.html): 잊지 말기 목록을 '업무 n'·'가족 n' 두 묶음(접는 머리 줄)으로 가른다.
// - 가족 기능이 켜진 작업공간(서버 기능 목록 family)에서만. 없으면 머리 줄 없이 지금처럼 한 목록. 묶음 안은 새 것이 위. 홈 입구 줄(합계)은 그대로.
// - 접힘은 서버 view_prefs.forget_shut에만 기억한다(기기 저장 없음). 서버가 칸을 아직 모르면(적용 전) 이번 접속만 접힌다.
// - 색만으로 구분하지 않는다(머리 줄 글자 '업무 · 잊지 말기 제안 n'·숫자 — V90-HM5부터 ■·● 표시는 없고 바탕색은 forget-color-groups.spec). 화면을 열 때 한 번에 최종 모양(머리 줄 구성이 바뀌지 않음). 폰 412·PC 1280.
// 서버는 흉내, 글은 모두 지어낸 것.
import {test,expect} from '@playwright/test';
import {openHome} from './helpers/home-entry.mjs';
import {installViewPrefsServer,leftoverDeviceKeys} from './helpers/view-prefs-server.mjs';
const SB='https://xmlkxfjeagycwttklxjw.supabase.co';
const cid=n=>`c0000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const fid=n=>`a0000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const famId='f0000000-0000-4000-8000-000000000001';
const cand=(n,over={})=>({id:cid(n),kind:'request',summary:`가짜 요청 ${n}`,due:null,source_kind:'telegram',source_id:fid(n),source_day:'2026-10-06',evidence:'근거',project_id:null,organization_id:null,status:'open',task_id:null,task_due:null,created_at:`2026-10-06T0${n}:00:00Z`,decided_at:null,...over});
// FORGETWORK(2026-12-14 사용자 결정, 요청 4411): 업무 묶음 줄은 업무 제안(후보) 대신 미분류 업데이트 — 후보 줄은 표에 있어도 그리지 않는다.
const uid=n=>`10000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const note=n=>({id:uid(n),workspace_id:'w',kind:'basket',title:null,raw_text:`지어낸 업데이트 ${n}`,occurred_at:`2026-10-06T0${n}:00:00Z`,created_at:'2026-10-06T00:00:00Z',updated_at:'2026-10-06T00:00:00Z',archived_at:null,ai_export_allowed:true,metadata:{},attachments:[]});
const family=()=>[{id:famId,kind:'plan',body:'지어낸 약속 한 줄',said_when:null,firmness:'planned',origin:'telegram',origin_day:'2026-10-05',status:'new',created_at:'2026-10-06T02:30:00Z'}];
async function fixture(page,{width,features=['telegram','family'],prefs=null}={}){
  await page.setViewportSize({width,height:900});
  const server=await installViewPrefsServer(page,prefs);
  const cands=[cand(1),cand(3,{source_kind:'basket',summary:'지어낸 챙길 것'})];
  await openHome(page,{beforeLoad:async()=>{
    await page.route(u=>u.origin===SB&&u.pathname==='/rest/v1/rpc/app_my_features',r=>r.fulfill({json:features}));
    await page.route(u=>u.origin===SB&&u.pathname==='/rest/v1/app_todo_candidates',r=>{const q=new URL(r.request().url()).searchParams;let out=cands;const st=q.get('status');if(st==='eq.open')out=out.filter(c=>c.status==='open');else if(st?.startsWith('in.'))out=out.filter(c=>c.status!=='open');if(q.get('source_kind')==='eq.telegram')out=out.filter(c=>c.source_kind==='telegram');return r.fulfill({json:out});});
    await page.route(u=>u.origin===SB&&u.pathname==='/rest/v1/app_feed_items',r=>r.fulfill({json:[{id:fid(1),room_key:'room-a',room_label:'가상 지부방'}]}));
    await page.route(u=>u.origin===SB&&u.pathname==='/rest/v1/app_family_notes',r=>r.fulfill({json:family()}));
    const notes=[note(1),note(3)];
    await page.route(u=>u.origin===SB&&u.pathname==='/rest/v1/app_notes',r=>{const q=new URL(r.request().url()).searchParams;if(r.request().method()!=='GET'||q.get('metadata')||(q.get('kind')&&q.get('kind')!=='eq.basket'))return r.fulfill({json:[]});return r.fulfill({json:notes});});
    await page.route(u=>u.origin===SB&&u.pathname==='/rest/v1/app_record_links',r=>r.fulfill({json:[]}));
    await page.route(u=>u.origin===SB&&u.pathname==='/rest/v1/app_journal_memorable',r=>r.fulfill({json:[]}));
    await page.route(u=>u.origin===SB&&u.pathname==='/functions/v1/ai-assist',r=>{let b=null;try{b=r.request().postDataJSON();}catch{b=null;}return b?.kind==='journal_memorable'?r.fulfill({json:{ok:true,kind:'journal_memorable',day:b.day,skipped:'fresh'}}):r.fallback();});
  }});
  await page.evaluate(()=>window.KPTURouter.go('basket'));
  await expect(page.locator('#basketView [data-forget-section]')).toBeVisible();
  return server;
}
const list=page=>page.locator('#basketView [data-forget-section] .nbx-list');
const grp=(page,kind)=>list(page).locator(`[data-nbx-kind="${kind}"]`);
const head=(page,kind)=>grp(page,kind).locator('> details > summary');
// 목록이 최종 모양(두 묶음, 줄 수 확정)이 될 때까지 기다린다 — 다시 그려지는 중에 요소를 잡지 않게.
const settled=async page=>{await expect(head(page,'work')).toHaveText('업무 · 잊지 말기 제안 2');await expect(head(page,'family')).toHaveText('가족 · 잊지 말기 제안 1');await expect(grp(page,'family').locator('[data-nbx-row]')).toHaveCount(1);};
const rowsBox=(page,kind)=>grp(page,kind).locator('> details > .nbx-group-rows');
const boxLook=loc=>loc.evaluate(e=>{const s=getComputedStyle(e);return {w:parseFloat(s.borderTopWidth),r:parseFloat(s.borderTopLeftRadius),transparent:s.backgroundColor==='rgba(0, 0, 0, 0)'};});

for(const width of [412,1280])test(`가족 기능이 있으면 '업무 n'·'가족 n' 두 묶음, 묶음 안은 새 것이 위, 머리 줄은 모양+글자+숫자 ${width}`,async({page})=>{
  await fixture(page,{width});
  await expect(list(page).locator('[data-nbx-kind]')).toHaveCount(2);
  await expect(head(page,'work')).toHaveText('업무 · 잊지 말기 제안 2');
  await expect(head(page,'family')).toHaveText('가족 · 잊지 말기 제안 1');
  // 업무 묶음 = 미분류 업데이트(03:00 → 01:00, 후보 줄은 없음), 가족 묶음 = 가족 줄. 업무가 위.
  expect(await grp(page,'work').locator('[data-nbx-row]').evaluateAll(ls=>ls.map(l=>l.dataset.nbxRow))).toEqual([`u:${uid(3)}`,`u:${uid(1)}`]);
  expect(await grp(page,'family').locator('[data-nbx-row]').evaluateAll(ls=>ls.map(l=>l.dataset.nbxRow))).toEqual([`f:${famId}`]);
  expect(await list(page).locator('> li').evaluateAll(ls=>ls.map(l=>l.dataset.nbxKind))).toEqual(['work','family']);
  // 색만으로 가르지 않는다: 두 머리 줄의 글자('업무'·'가족')가 다르다. 앞 표시(■·●)는 없다. (머리 줄 보이는 높이·누르는 범위는 아래 별도 시험)
  await expect(list(page).locator('.nbx-gmark')).toHaveCount(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  // 줄 모양·버튼은 그대로(같은 부품): 가족 줄은 [이미 함][참고함][무시] + ⋯ 대신 [보낼 곳](메뉴 항목이 하나뿐, 2026-12-18 사용자 결정).
  await expect(grp(page,'family').locator('[data-nbx-row] [data-nbx-act]')).toHaveText(['이미 함','참고함','무시','보낼 곳']);
});

// V90-HM3 ① 시안 C: 머리 줄 보이는 높이는 시안대로 가늘게(--ds-compact-height 32px 상당, ≤34px), 누르는 범위는 공용 규칙처럼 44px 이상(::after).
for(const width of [412,1280])test(`묶음 머리 줄은 보이는 높이 ≤34px이고 누르는 범위는 ≥44px ${width}`,async({page})=>{
  await fixture(page,{width});
  await settled(page);
  for(const kind of ['work','family']){
    const h=head(page,kind);
    const m=await h.evaluate(e=>{
      const r=e.getBoundingClientRect(),af=getComputedStyle(e,'::after'),cx=r.left+r.width/2;
      const hit=y=>document.elementFromPoint(cx,y)?.closest('summary')===e;
      return {h:r.height,afterH:parseFloat(af.height),hitAbove:hit(r.top-5.5),hitBelow:hit(r.bottom+5.5)};
    });
    expect(m.h,`${kind} 보이는 높이`).toBeLessThanOrEqual(34);
    expect(m.afterH,`${kind} 누르는 범위(::after)`).toBeGreaterThanOrEqual(44);
    expect(m.hitAbove,`${kind} 머리 줄 위쪽 누르는 범위`).toBe(true);
    expect(m.hitBelow,`${kind} 머리 줄 아래쪽 누르는 범위`).toBe(true);
  }
});

// V90-HM3 ② 시안 C: 묶음마다 따로 둥근 박스(머리 줄은 박스 밖 위). 묶음 수 = 박스 수, 두 묶음을 감싸는 바깥 박스는 없다.
for(const width of [412,1280])test(`묶음마다 따로 박스 — 묶음 수 = 박스 수, 머리 줄은 박스 밖 위 ${width}`,async({page})=>{
  await fixture(page,{width});
  await settled(page);
  const groups=await list(page).locator('> [data-nbx-kind]').count();
  expect(groups).toBe(2);
  await expect(list(page).locator('.nbx-group-rows')).toHaveCount(groups);
  // 바깥 목록은 상자 모양이 없다(선·모서리·바탕 없음).
  const outer=await boxLook(list(page));
  expect(outer.w).toBe(0);expect(outer.r).toBe(0);expect(outer.transparent).toBe(true);
  for(const kind of ['work','family']){
    const b=await boxLook(rowsBox(page,kind));
    expect(b.w,`${kind} 박스 선`).toBeGreaterThan(0);expect(b.r,`${kind} 박스 모서리`).toBeGreaterThan(0);expect(b.transparent,`${kind} 박스 바탕`).toBe(false);
    const g=await page.evaluate(k=>{
      const li=document.querySelector(`#basketView [data-forget-section] .nbx-list > [data-nbx-kind="${k}"]`),box=li.querySelector('.nbx-group-rows'),sum=li.querySelector('summary');
      const bx=box.getBoundingClientRect(),sx=sum.getBoundingClientRect(),lx=li.closest('[data-basket-list]').getBoundingClientRect();
      return {inBox:box.contains(sum),headAbove:sx.bottom<=bx.top,fullWidth:Math.abs(bx.width-lx.width)<=1&&Math.abs(sx.width-lx.width)<=1,rows:box.querySelectorAll('[data-nbx-row]').length};
    },kind);
    expect(g.inBox,`${kind} 머리 줄은 박스 밖`).toBe(false);
    expect(g.headAbove,`${kind} 머리 줄이 박스 위`).toBe(true);
    expect(g.fullWidth,`${kind} 머리 줄·박스 폭이 목록 폭`).toBe(true);
    expect(g.rows).toBeGreaterThan(0);
  }
  // 묶음 박스 사이는 따로 떨어져 있다(박스 하나로 이어지지 않음).
  const gap=await page.evaluate(()=>{const a=document.querySelector('#basketView [data-forget-section] [data-nbx-kind="work"] .nbx-group-rows').getBoundingClientRect(),b=document.querySelector('#basketView [data-forget-section] [data-nbx-kind="family"] summary').getBoundingClientRect();return b.top-a.bottom;});
  expect(gap).toBeGreaterThan(0);
});

test('가족 기능이 없으면 머리 줄 없이 지금처럼 한 목록',async({page})=>{
  await fixture(page,{width:412,features:['telegram']});
  await expect(list(page).locator('[data-nbx-row]')).toHaveCount(2);
  await expect(list(page).locator('[data-nbx-kind]')).toHaveCount(0);
  await expect(list(page).locator('[data-forget-src="family"]')).toHaveCount(0);
  // V90-HM3: 머리 줄이 없는 한 목록은 지금처럼 바깥 상자 하나(묶음별 상자로 바뀌지 않음).
  const b=await boxLook(list(page));
  expect(b.w).toBeGreaterThan(0);expect(b.r).toBeGreaterThan(0);expect(b.transparent).toBe(false);
});

test('접힘은 서버 view_prefs.forget_shut에 기억하고, 새로 열어도 그대로 — 기기 저장 없음',async({page})=>{
  const server=await fixture(page,{width:412});
  await head(page,'family').click();
  await expect(grp(page,'family').locator('details')).not.toHaveAttribute('open','');
  await expect(grp(page,'family').locator('[data-nbx-row]')).toBeHidden();
  await expect.poll(()=>server.value?.forget_shut).toEqual(['family']);
  await head(page,'work').click();
  await expect.poll(()=>server.value?.forget_shut?.slice().sort()).toEqual(['family','work']);
  await head(page,'work').click();
  await expect.poll(()=>server.value?.forget_shut).toEqual(['family']);
  expect(await leftoverDeviceKeys(page)).toEqual([]); // 기기 저장 없음(저장은 서버 view_prefs.forget_shut 하나)
  // 서버에 접힘이 있으면 열 때부터 접힌 모양(펼친 채 그렸다가 접히지 않음).
  await page.reload();
  await expect(page.locator('#basketView [data-forget-section]')).toBeVisible();
  await expect(grp(page,'family').locator('details')).not.toHaveAttribute('open','');
  await expect(grp(page,'work').locator('details')).toHaveAttribute('open','');
});

for(const width of [412,1280])test(`서버에 저장된 접힘으로 열면 처음부터 그 모양, 열 때 머리 줄 구성이 바뀌지 않음 ${width}`,async({page})=>{
  await page.addInitScript(()=>{window.__seen=[];const look=()=>{const l=document.querySelector('#basketView [data-forget-section] .nbx-list');if(!l)return;const v=[...l.querySelectorAll(':scope > li')].map(x=>(x.dataset.nbxKind||'?')+(x.querySelector('details')?.open?'+':'-')).join(',')+'|'+l.querySelectorAll('[data-nbx-row]').length;if(window.__seen[window.__seen.length-1]!==v)window.__seen.push(v);};new MutationObserver(look).observe(document,{subtree:true,childList:true,attributes:true});});
  await fixture(page,{width,prefs:{forget_shut:['family']}});
  await expect(head(page,'family')).toBeVisible();
  await expect(grp(page,'family').locator('details')).not.toHaveAttribute('open','');
  const seen=await page.evaluate(()=>window.__seen.filter(v=>!v.startsWith('|')&&!v.endsWith('|0')));
  // 한 번에 최종 모양: 두 묶음이 그려진 뒤로는 '업무 열림·가족 접힘'과 줄 수가 같은 모양만 나온다(한 목록 → 두 묶음, 펼침 → 접힘 깜박임 없음).
  expect(new Set(seen.map(v=>v.split('|')[0]))).toEqual(new Set(['work+,family-']));
});

test('서버가 접힘 칸을 아직 모르면(적용 전) 이번 접속만 접히고, 다른 줄·묶음은 그대로 동작',async({page})=>{
  await page.setViewportSize({width:412,height:900});
  const server=await installViewPrefsServer(page,null,{denyKeys:['forget_shut']});
  expect(server).toBeTruthy();
  await fixture(page,{width:412});
  await head(page,'family').click();
  await expect(grp(page,'family').locator('[data-nbx-row]')).toBeHidden();
  await expect(head(page,'work')).toHaveText('업무 · 잊지 말기 제안 2');
  await expect(grp(page,'work').locator('[data-nbx-row]')).toHaveCount(2);
});
