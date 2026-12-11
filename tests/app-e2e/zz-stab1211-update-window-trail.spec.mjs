import {test,expect} from '@playwright/test';
import {openHome } from './helpers/home-entry.mjs';
import {openWriteFromEntry} from './helpers/write-opener.mjs';
import {typeInto} from './helpers/note-editor.mjs';
// ED③ 업데이트(설계 11.4 순서 3): 업데이트를 쓰는 곳(상단 줄 [+ 추가] → [업데이트], 홈·바구니 [크게])은 새 편집기 창(#edWindow)을 연다.
// 위쪽 [기록할 곳 ▾]에서 고른 곳(없으면 바구니)으로, 바구니·여러 곳 저장은 글자와 서식(doc)을 함께, 조직 기록 한 곳도 서식까지.
// MTG-프로젝트합치기 3단계: 사업영역(프로젝트) 한 곳은 진행 기록이 아니라 서식을 담은 정리함 업데이트 1건 + 그 사업영역 연결이다.
// 저장하면 닫힌다(저장하고 닫기). 저장 경로는 기존 그대로.
const SB='https://xmlkxfjeagycwttklxjw.supabase.co';
const win=page=>page.locator('#edWindow');
const text=page=>win(page).locator('.ed-window-body .ProseMirror');
const sheet=page=>page.locator('#edwPlaceSheet');
async function fixture(page,width){
 await page.setViewportSize({width,height:844});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
 const home=await openHome(page),notes=[],orgs=[],projects=[],links=[];
 await page.route(u=>u.origin===SB&&u.pathname==='/rest/v1/app_notes',r=>{
  if(r.request().method()!=='POST')return r.fallback();
  const body=r.request().postDataJSON();notes.push(body);
  return r.fulfill({status:201,json:[{id:'new-'+notes.length,kind:'basket',occurred_at:'2026-10-06T01:00:00Z',updated_at:'2026-10-06T01:00:00Z',created_at:'2026-10-06T01:00:00Z',title:null,attachments:[],metadata:{},archived_at:null,ai_export_allowed:true,...body}]});
 });
 await page.route(u=>u.origin===SB&&u.pathname==='/rest/v1/app_suborganization_updates',r=>r.request().method()==='POST'?(orgs.push(r.request().postDataJSON()),r.fulfill({status:201,json:[]})):r.fallback());
 await page.route(u=>u.origin===SB&&u.pathname==='/rest/v1/app_project_progress_updates',r=>r.request().method()==='POST'?(projects.push(r.request().postDataJSON()),r.fulfill({status:201,json:[]})):r.fallback());
 await page.route(u=>u.origin===SB&&u.pathname==='/rest/v1/rpc/app_basket_confirm_links',r=>{links.push(r.request().postDataJSON());return r.fulfill({json:{ok:true,created:1,existing:0}});});
 return {...home,errors,notes,orgs,projects,links};
}

async function openWriter(page,width){
 await openWriteFromEntry(page,width);
 await expect(win(page)).toBeVisible();return win(page);
}
const fits=page=>page.evaluate(()=>{const h=document.querySelector('#edWindow .ed-window-head');return !!h&&h.scrollWidth<=h.clientWidth&&document.documentElement.scrollWidth<=innerWidth;});

// STAB-1211 진단 전용(merge 금지): update-window 1280 시험을 그대로 10벌 돌리며 페이지 이동·뒤로가기 순서를 기록한다(#4112).
for(const copy of [1,2,3,4,5,6,7,8,9,10])for(const width of [1280]){


 test(`[+ 추가] → [업데이트]: [기록할 곳 ▾]에서 조직을 선택하면 조직 기록에도 서식까지, 정리함도 서식까지 ${width} 진단${copy}`,async({page})=>{
  const trail=[];const T0=Date.now();
  page.on('framenavigated',fr=>{if(fr===page.mainFrame())trail.push(`${Date.now()-T0} NAV ${fr.url()}`)});
  page.on('console',m=>{if(m.text().startsWith('TRAIL '))trail.push(`${Date.now()-T0} ${m.text().slice(6)}`)});
  page.on('crash',()=>trail.push(`${Date.now()-T0} CRASH`));
  page.on('framedetached',fr=>trail.push(`${Date.now()-T0} DETACH ${fr.url()}`));
  page.on('frameattached',fr=>trail.push(`${Date.now()-T0} ATTACH ${fr.url()}`));
  page.on('load',()=>trail.push(`${Date.now()-T0} LOAD`));page.on('domcontentloaded',()=>trail.push(`${Date.now()-T0} DCL`));
  page.on('request',r=>{if(r.isNavigationRequest())trail.push(`${Date.now()-T0} NAVREQ ${r.method()} ${r.url()}`)});
  await page.addInitScript(()=>{
    const say=m=>console.info('TRAIL '+m),where=()=>new Error().stack.split('\n').slice(3,6).map(x=>x.trim().replace(/^at /,'').replace(/http:\/\/127\.0\.0\.1:8123\/app\//g,'')).join(' < ');
    const idx=()=>window.navigation?.currentEntry?.index;
    const b=history.back.bind(history),g=history.go.bind(history),p=history.pushState.bind(history),r=history.replaceState.bind(history);
    history.back=()=>{say(`back@${idx()} ${JSON.stringify(history.state)} ${where()}`);b()};
    history.go=d=>{say(`go(${d})@${idx()} ${where()}`);g(d)};
    history.pushState=(s,...a)=>{p(s,...a);say(`push@${idx()} ${JSON.stringify(s)}`)};
    history.replaceState=(s,...a)=>{r(s,...a);say(`replace@${idx()} ${JSON.stringify(s)}`)};
    addEventListener('popstate',e=>say(`pop@${idx()} ${JSON.stringify(e.state)}`));
    addEventListener('pagehide',()=>say('pagehide '+where()));
    addEventListener('beforeunload',()=>say('beforeunload'));
    window.addEventListener('kptu:session-changed',e=>say('session-changed '+!!e.detail?.session));
  });
  test.info().annotations.push({type:'trail',description:''});
  const flush=()=>{test.info().annotations.at(-1).description=trail.join('\n');console.log('TRAIL-DUMP\n'+trail.join('\n'))};
  page.on('close',flush);
  const f=await fixture(page,width);
  trail.push(`${Date.now()-T0} MARK ${await page.evaluate(()=>{window.__stabMark='m'+Math.random().toString(36).slice(2);return window.__stabMark})}`);
  const e=await openWriter(page,width);
  await expect(e.locator('[data-edw-place]')).toContainText('잊지 말기(미분류)');
  await typeInto(page,text(page),'쓰기에서 조직으로');
  await e.locator('[data-edw-place]').click();await expect(sheet(page)).toBeVisible();
  await sheet(page).getByRole('button',{name:'테스트 조직',exact:true}).first().click();await sheet(page).getByRole('button',{name:'저장',exact:true}).click();
  await expect(e.locator('[data-edw-place]')).toContainText('테스트 조직');
  expect(await fits(page)).toBe(true);
  await e.locator('[data-edw-save]').click();await expect(win(page)).toHaveCount(0);
  await expect(page.locator('#toast')).toContainText('테스트 조직 기록에 저장했어요.');
  expect(f.orgs).toHaveLength(1);expect(f.orgs[0]).toMatchObject({organization_id:'o',raw_text:'쓰기에서 조직으로',created_by:'home-test'});expect(f.orgs[0].doc).toMatchObject({v:'ed1'});expect(f.notes).toEqual([]);
  // The next [+ 추가] → [업데이트] starts again at the basket, and a basket save carries the form.
  trail.push(`${Date.now()-T0} EVAL-START (second open)`);let again;try{again=await openWriter(page,width)}catch(err){trail.push(`${Date.now()-T0} EVAL-ERROR ${String(err.message).split('\n')[0]}`);await page.waitForTimeout(1500);try{trail.push(`${Date.now()-T0} AFTER `+JSON.stringify(await page.evaluate(()=>({href:location.href,mark:window.__stabMark||null,len:history.length,idx:window.navigation?.currentEntry?.index,state:history.state,win:!!document.querySelector('#edWindow:not(.hidden)'),ready:document.querySelector('#appView')?.className}))))}catch(e2){trail.push('AFTER-ERR '+e2.message.split('\n')[0])}flush();throw err}
  await expect(again.locator('[data-edw-place]')).toContainText('잊지 말기(미분류)');
  await typeInto(page,text(page),'정리함 업데이트');
  await again.locator('[data-edw-save]').click();await expect(win(page)).toHaveCount(0);
  expect(f.notes).toHaveLength(1);expect(f.notes[0]).toMatchObject({workspace_id:'w',raw_text:'정리함 업데이트'});expect(f.notes[0].doc).toMatchObject({v:'ed1'});expect(f.notes[0].kind).toBeUndefined();
  flush();
  expect(f.errors).toEqual([]);
 });
}

