// V90-HM5 FORGET-색으로묶기(2026-12-08 사용자 요청 이슈 #3776, 시안 docs/design/approved/home-forget-color-groups.html '맞아'):
// 잊지 말기 화면을 업무·가족 색으로 묶는다. 앞서 들어간 두 묶음(#3760)의 잔손질.
// - 순서: 업무 · 기억할 것 → 업무 · 잊지 말기 제안 → 가족 · 기억할 것 → 가족 · 잊지 말기 제안(네 덩어리). PC·폰 같은 순서.
// - 머리 줄 앞 ■·● 표시는 없다(바탕색 + '업무'·'가족' 글자로 구분). 머리 줄 글자는 기억할 것 상자 머리와 같은 꼴 '업무 · 잊지 말기 제안 n'.
// - 색: 업무 = 푸른 회색 바탕, 가족 = 옅은 베이지 바탕(밝은·어두운 테마 토큰). 기억할 것 상자·제안 머리 줄·출처 표시가 같은 쪽끼리 같은 바탕.
// - 가족 기능이 없는 작업공간은 업무만(가족 상자·묶음 없음). 접기/펼치기는 그대로(서버 기억은 forget-two-groups.spec).
// 서버는 흉내, 글은 모두 지어낸 것. 폰 412는 손가락 기기(CDP 터치), PC 1280은 마우스.
import {test,expect} from '@playwright/test';
import {openHome} from './helpers/home-entry.mjs';
import {installViewPrefsServer} from './helpers/view-prefs-server.mjs';
import {finger} from './helpers/finger.mjs';
const SB='https://xmlkxfjeagycwttklxjw.supabase.co';
const cid=n=>`c0000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const fid=n=>`a0000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const famId='f0000000-0000-4000-8000-000000000001';
const WORK='a0000000-0000-4000-8000-0000000000a1',FAM='a0000000-0000-4000-8000-0000000000a2';
const N=n=>`b0000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const P=text=>({type:'paragraph',attrs:{style:'body2'},content:text?[{type:'text',text}]:[]});
const DOC=(...lines)=>({v:'ed1',doc:{type:'doc',content:lines.map(P)}});
const note=(n,over)=>({id:N(n),workspace_id:'w',kind:'note',title:`가짜 노트 ${n}`,attachments:[],created_at:'2026-10-01T00:00:00Z',archived_at:null,...over});
const WL=['☐ 예시: 회의 자료 미리 보내기','☐ 예시: 견적 다시 받기','☐ 예시: 방문 일정 확인'];
const FL=['☐ 예시: 집안 준비물 챙기기','☐ 예시: 가상 모임 시간 확인','☐ 예시: 가상 서류 제출'];
const WORKLIST=()=>note(3,{title:'업무 노트',raw_text:WL.join('\n'),doc:DOC(...WL),updated_at:'2026-10-03T00:00:00Z',ai_export_allowed:true,metadata:{work_list:true,folder_id:WORK,folder:'01. 업무메모'}});
const FAMLIST=()=>note(2,{title:'잊지 말기',raw_text:FL.join('\n'),doc:DOC(...FL),updated_at:'2026-10-04T00:00:00Z',ai_export_allowed:false,metadata:{family_list:true,folder_id:FAM,folder:'가족'}});
const FOLDERS=()=>[{id:WORK,parent_id:null,name:'01. 업무메모',sort_order:0,created_at:'2026-10-01T00:00:00Z'},{id:FAM,parent_id:null,name:'가족',sort_order:1,created_at:'2026-10-01T00:00:00Z'}];
const cand=(n,over={})=>({id:cid(n),kind:'request',summary:`가짜 요청 ${n}`,due:null,source_kind:'telegram',source_id:fid(n),source_day:'2026-10-06',evidence:'근거',project_id:null,organization_id:null,status:'open',task_id:null,task_due:null,created_at:`2026-10-06T0${n}:00:00Z`,decided_at:null,...over});
// FORGETWORK(2026-12-14 사용자 결정, 요청 4411): 업무 묶음 줄은 업무 제안(후보) 대신 미분류 업데이트(app_notes kind basket) — 후보 줄은 표에 있어도 그리지 않는다.
const uid=n=>`10000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const UPD=n=>({id:uid(n),workspace_id:'w',kind:'basket',title:null,raw_text:`지어낸 업데이트 ${n}`,occurred_at:`2026-10-06T0${n}:00:00Z`,created_at:'2026-10-06T00:00:00Z',updated_at:'2026-10-06T00:00:00Z',archived_at:null,ai_export_allowed:true,metadata:{},attachments:[]});
const family=()=>[{id:famId,kind:'plan',body:'지어낸 약속 한 줄',said_when:null,firmness:'planned',origin:'telegram',origin_day:'2026-10-05',status:'new',created_at:'2026-10-06T02:30:00Z'}];
const eqv=v=>v?.replace(/^eq\./,'');
async function fixture(page,{width,features=['telegram','family'],rows=[WORKLIST(),FAMLIST(),UPD(1),UPD(3)],scheme='light'}={}){
  await page.setViewportSize({width,height:900});
  await page.emulateMedia({colorScheme:scheme});
  if(width<=760)await finger(page); // 폰 412 = 손가락 기기(마우스로 412px 창을 열면 '좁은 PC 창')
  await installViewPrefsServer(page,null);
  const cands=[cand(1),cand(3,{source_kind:'basket',summary:'지어낸 챙길 것'})];
  await openHome(page,{beforeLoad:async()=>{
    await page.route(u=>u.origin===SB&&u.pathname==='/rest/v1/rpc/app_my_features',r=>r.fulfill({json:features}));
    await page.route(u=>u.origin===SB&&u.pathname==='/rest/v1/app_todo_candidates',r=>{const q=new URL(r.request().url()).searchParams;let out=cands;const st=q.get('status');if(st==='eq.open')out=out.filter(c=>c.status==='open');else if(st?.startsWith('in.'))out=out.filter(c=>c.status!=='open');if(q.get('source_kind')==='eq.telegram')out=out.filter(c=>c.source_kind==='telegram');return r.fulfill({json:out});});
    await page.route(u=>u.origin===SB&&u.pathname==='/rest/v1/app_feed_items',r=>r.fulfill({json:[{id:fid(1),room_key:'room-a',room_label:'가상 지부방'}]}));
    await page.route(u=>u.origin===SB&&u.pathname==='/rest/v1/app_family_notes',r=>r.fulfill({json:family()}));
    await page.route(u=>u.origin===SB&&u.pathname==='/rest/v1/app_note_folders',r=>r.fulfill({json:FOLDERS()}));
    await page.route(u=>u.origin===SB&&u.pathname==='/rest/v1/app_notes',r=>{
      const req=r.request(),q=new URL(req.url()).searchParams;
      if(req.method()!=='GET')return r.fulfill({json:[]});
      const hit=row=>(!q.get('kind')||row.kind===eqv(q.get('kind')))&&(!q.get('id')||row.id===eqv(q.get('id')))
        &&['family_list','family_past','work_list','work_past'].every(k=>!q.get(`metadata->>${k}`)||row.metadata?.[k]===true);
      const out=rows.filter(hit).sort((a,b)=>String(b.updated_at).localeCompare(String(a.updated_at)));
      return r.fulfill({json:q.get('limit')?out.slice(0,Number(q.get('limit'))):out});
    });
    await page.route(u=>u.origin===SB&&['/rest/v1/app_record_links','/rest/v1/app_journal_memorable','/rest/v1/app_note_comments'].includes(u.pathname),r=>r.fulfill({json:[]}));
    await page.route(u=>u.origin===SB&&u.pathname==='/functions/v1/ai-assist',r=>{let b=null;try{b=r.request().postDataJSON();}catch{b=null;}return b?.kind==='journal_memorable'?r.fulfill({json:{ok:true,kind:'journal_memorable',day:b.day,skipped:'fresh'}}):r.fallback();});
  }});
  await page.evaluate(()=>window.KPTURouter.go('basket'));
  await expect(page.locator('#basketView [data-forget-section]')).toBeVisible();
}
const list=page=>page.locator('#basketView [data-forget-section] .nbx-list');
const grp=(page,kind)=>list(page).locator(`[data-nbx-kind="${kind}"]`);
const head=(page,kind)=>grp(page,kind).locator('> details > summary');
const remind=(page,kind)=>page.locator(`#basketView [data-${kind==='work'?'work':'fam'}-remind]`);
// 네 덩어리(업무 기억할 것·업무 제안·가족 기억할 것·가족 제안)가 모두 최종 모양이 될 때까지 기다린다.
const settled=async page=>{
  await expect(remind(page,'work')).toBeVisible();await expect(remind(page,'family')).toBeVisible();
  await expect(head(page,'work')).toHaveText('업무 · 잊지 말기 제안 2');await expect(head(page,'family')).toHaveText('가족 · 잊지 말기 제안 1');
  await expect(grp(page,'family').locator('[data-nbx-row]')).toHaveCount(1);
};
const bg=loc=>loc.evaluate(e=>getComputedStyle(e).backgroundColor);
const fg=loc=>loc.evaluate(e=>getComputedStyle(e).color);

for(const width of [412,1280])test(`네 덩어리 순서: 업무 기억할 것 → 업무 제안 → 가족 기억할 것 → 가족 제안, 겹치지 않고 가로로 넘치지 않음 ${width}`,async({page})=>{
  await fixture(page,{width});
  await settled(page);
  const tops=await page.evaluate(()=>{
    const sel=['[data-work-remind]','.nbx-list > [data-nbx-kind="work"]','[data-fam-remind]','.nbx-list > [data-nbx-kind="family"]'];
    const root=document.querySelector('#basketView');
    return sel.map(s=>{const r=root.querySelector(s).getBoundingClientRect();return {top:r.top,bottom:r.bottom,left:r.left,right:r.right};});
  });
  for(let i=1;i<tops.length;i++){
    expect(tops[i].top,`${i}번째 덩어리가 앞 덩어리 아래`).toBeGreaterThanOrEqual(tops[i-1].bottom-1);
    expect(Math.abs(tops[i].left-tops[0].left),`${i}번째 덩어리 왼쪽 맞춤`).toBeLessThanOrEqual(1);
    expect(Math.abs(tops[i].right-tops[0].right),`${i}번째 덩어리 오른쪽 맞춤`).toBeLessThanOrEqual(1);
  }
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  // 줄 그림은 한 렌더러(묶음 안 줄 수·순서 그대로): 업무 묶음 2줄(미분류 업데이트, 새 것이 위), 가족 제안 1줄.
  expect(await grp(page,'work').locator('[data-nbx-row]').evaluateAll(ls=>ls.map(l=>l.dataset.nbxRow))).toEqual([`u:${uid(3)}`,`u:${uid(1)}`]);
  await expect(grp(page,'family').locator('[data-nbx-row]')).toHaveCount(1);
});

for(const width of [412,1280])test(`머리 줄 앞 ■·● 표시가 없고, 글자는 '업무 · 잊지 말기 제안 n'·'가족 · 잊지 말기 제안 n' ${width}`,async({page})=>{
  await fixture(page,{width});
  await settled(page);
  await expect(page.locator('#basketView .nbx-gmark')).toHaveCount(0);
  for(const el of [head(page,'work'),head(page,'family'),remind(page,'work').locator('.nbx-head'),remind(page,'family').locator('.nbx-head')]){
    const t=await el.evaluate(e=>e.textContent);
    expect(t,'머리 줄 글자').not.toMatch(/[■●]/);
  }
  await expect(remind(page,'work').locator('.nbx-head')).toContainText('업무 · 기억할 것');
  await expect(remind(page,'family').locator('.nbx-head')).toContainText('가족 · 기억할 것');
  // 읽기 프로그램 이름도 모양 기호 없이 글자 그대로.
  expect(await list(page).evaluate(e=>e.innerHTML.includes('■')||e.innerHTML.includes('●'))).toBe(false);
});

for(const scheme of ['light','dark'])for(const width of [412,1280])test(`업무·가족 바탕색이 서로 다르고, 기억할 것 상자 = 같은 쪽 제안 머리 줄 = 출처 표시 바탕 (${scheme}) ${width}`,async({page})=>{
  await fixture(page,{width,scheme});
  await settled(page);
  const wHead=await bg(head(page,'work')),fHead=await bg(head(page,'family'));
  const wBox=await bg(remind(page,'work')),fBox=await bg(remind(page,'family'));
  const clear='rgba(0, 0, 0, 0)';
  for(const c of [wHead,fHead,wBox,fBox])expect(c,'바탕색이 있다').not.toBe(clear);
  expect(wHead,'업무·가족 제안 머리 줄 바탕이 다름').not.toBe(fHead);
  expect(wBox,'업무·가족 기억할 것 상자 바탕이 다름').not.toBe(fBox);
  expect(wBox,'업무 기억할 것 = 업무 제안 머리').toBe(wHead);
  expect(fBox,'가족 기억할 것 = 가족 제안 머리').toBe(fHead);
  // 머리 줄 글자색도 같은 쪽끼리 같다(머리 줄 ↔ 기억할 것 상자 머리).
  expect(await fg(remind(page,'work').locator('.nbx-head'))).toBe(await fg(head(page,'work')));
  expect(await fg(remind(page,'family').locator('.nbx-head'))).toBe(await fg(head(page,'family')));
  // 출처 표시(가족) 바탕도 같은 쪽 색. FORGETWORK: 업무 묶음 줄(미분류 업데이트)은 출처 꼬리표가 없다(업무 제안 꼬리표 텔레그램·AI 제안은 줄과 함께 없앰).
  await expect(grp(page,'work').locator('.nbx-src')).toHaveCount(0);
  const fSrc=grp(page,'family').locator('.nbx-src').first();
  await expect(fSrc).toBeVisible();
  expect(await bg(fSrc),'가족 출처 표시 = 가족 바탕').toBe(fHead);
});

for(const width of [412,1280])test(`가족 기능이 없으면 업무만 — 가족 상자·묶음 없음, 업무 기억할 것이 목록 위 ${width}`,async({page})=>{
  await fixture(page,{width,features:['telegram'],rows:[WORKLIST(),UPD(1),UPD(3)]});
  await expect(remind(page,'work')).toBeVisible();
  await expect(list(page).locator('[data-nbx-row]')).toHaveCount(2);
  await expect(list(page).locator('[data-nbx-kind]')).toHaveCount(0);
  await expect(remind(page,'family')).toBeHidden();
  await expect(page.locator('#basketView .nbx-gmark')).toHaveCount(0);
  const at=await page.evaluate(()=>({b:document.querySelector('#basketView [data-work-remind]').getBoundingClientRect().bottom,l:document.querySelector('#basketView [data-forget-section]').getBoundingClientRect().top}));
  expect(at.b).toBeLessThanOrEqual(at.l+1);
});

for(const width of [412,1280])test(`접기/펼치기는 그대로 — 접어도 네 덩어리 순서·기억할 것 상자는 그대로 ${width}`,async({page})=>{
  await fixture(page,{width});
  await settled(page);
  const order=()=>page.evaluate(()=>{const root=document.querySelector('#basketView');return ['[data-work-remind]','.nbx-list > [data-nbx-kind="work"]','[data-fam-remind]','.nbx-list > [data-nbx-kind="family"]'].map(s=>Math.round(root.querySelector(s).getBoundingClientRect().top));});
  const before=await order();
  expect(before).toEqual([...before].sort((a,b)=>a-b));
  await head(page,'work').click();
  await expect(grp(page,'work').locator('details')).not.toHaveAttribute('open','');
  await expect(grp(page,'work').locator('[data-nbx-row]').first()).toBeHidden();
  await expect(remind(page,'work')).toBeVisible();await expect(remind(page,'family')).toBeVisible();
  const shut=await order();
  expect(shut).toEqual([...shut].sort((a,b)=>a-b));
  expect(shut[0]).toBe(before[0]); // 업무 기억할 것 상자는 제자리
  expect(shut[2]).toBeLessThan(before[2]); // 접힌 만큼 가족 쪽이 올라온다
  await head(page,'work').click();
  await expect(grp(page,'work').locator('details')).toHaveAttribute('open','');
  await expect(grp(page,'work').locator('[data-nbx-row]')).toHaveCount(2);
  expect(await order()).toEqual(before);
  await head(page,'family').click();
  await expect(grp(page,'family').locator('[data-nbx-row]')).toBeHidden();
  await expect(remind(page,'family')).toBeVisible();
  await head(page,'family').click();
  await expect(grp(page,'family').locator('[data-nbx-row]')).toHaveCount(1);
  // 머리 줄은 키보드로도 접고 편다(네이티브 <details>).
  await head(page,'family').focus();
  await page.keyboard.press('Enter');
  await expect(grp(page,'family').locator('details')).not.toHaveAttribute('open','');
});
