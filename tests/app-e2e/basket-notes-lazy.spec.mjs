// STAB113c: 정리함(잊지 말기) 바로 열기는 노트 쪽 묶음(basket-notes.js — 보드·블로그·공유 등 정적 사슬 약 140개 파일)을 기다리지 않는다.
// 전에는 basket.js가 그 묶음을 정적으로 불러, ?view=basket&note= 가 부하 없이도 약 1.4초(파일 약 450개) 걸리고 CI 부하에서 5초를 넘겨
// 바구니 시험이 흔들렸다(main 시험 깨짐). 노트 쪽은 처음 보일 때 불러오되, 화면은 한 번에 최종 모양으로(AGENTS.md 4절):
// 노트 쪽은 다 붙은 뒤에 보이고(그 전에는 지금 쪽 그대로), 노트 쪽으로 바로 들어오는 주소(pane=note)도 빈 노트 쪽을 먼저 보이지 않는다.
// (pane=note로 들어올 때 잊지 말기 목록이 잠깐 그려지는 것은 이 고침 전부터 있던 일이라 여기서 보지 않는다 — PR 본문 범위 밖 발견.)
// 시험 방법: basket-notes.js 응답을 붙잡아 두고(풀기 전에는 노트 쪽 묶음이 없다) 화면이 무엇을 그리는지 본다.
import {testOrigin} from './helpers/test-origin.mjs';
import {test,expect} from '@playwright/test';
import {openHome} from './helpers/home-entry.mjs';
import {openKindMenu,basketKindButton} from './helpers/basket-kind.mjs';
const SB='https://xmlkxfjeagycwttklxjw.supabase.co',stamp='2026-10-05T01:00:00Z';
const n='10000000-0000-4000-8000-0000000000c1';
async function fixture(page){
  await openHome(page);
  const note={id:n,workspace_id:'w',occurred_at:stamp,updated_at:stamp,raw_text:'합성 잊지 말기 한 줄',ai_export_allowed:true,archived_at:null,attachments:[]};
  await page.route(SB+'/rest/v1/app_notes?**',route=>{const q=new URL(route.request().url()).searchParams;const kind=q.get('kind');return route.fulfill({json:kind&&kind!=='eq.basket'?[]:[note]});});
  await page.route(SB+'/rest/v1/app_record_links?**',route=>route.fulfill({json:[]}));
  // 노트 쪽 묶음을 붙잡는다(쉬는 틈 미리 받기 요청도 같이). release()로 푼다.
  let release;const held=new Promise(resolve=>{release=resolve;});const asked=[];
  await page.route(/\/app\/basket-notes\.js(\?.*)?$/,async route=>{asked.push(route.request().url());await held;await route.continue();});
  // 정리함 모양을 적는다(노트 쪽이 비어 있는 채 잠깐이라도 보였는지, 잊지 말기 목록이 보였는지).
  await page.addInitScript(()=>{
    const seen=window.__basketSeen={emptyNote:false,memoShown:false};
    const look=()=>{const v=document.querySelector('#basketView');if(!v||v.hidden||!v.offsetParent)return;
      if(v.dataset.kind==='memo'&&v.querySelector('[data-forget-section]')?.offsetParent)seen.memoShown=true;
      if(v.dataset.kind==='note'&&!v.querySelector('[data-note-host] [data-note-list]'))seen.emptyNote=true;};
    new MutationObserver(look).observe(document,{subtree:true,childList:true,attributes:true,attributeFilter:['data-kind','hidden','class']});
  });
  return {release,asked};
}
for(const width of [390,1280])test.describe(`노트 쪽 묶음은 노트 쪽을 볼 때 ${width}`,()=>{
  test.beforeEach(async({page})=>{await page.setViewportSize({width,height:900});});
  test('잊지 말기 바로 열기는 노트 쪽 묶음 없이 열린다',async({page})=>{
    const f=await fixture(page);
    await page.goto(testOrigin+'/app/?view=basket&note='+n);
    await expect(page.locator('[data-basket-text]')).toHaveValue('합성 잊지 말기 한 줄');
    await expect(page.locator('#basketView')).toHaveAttribute('data-kind','memo');
    expect(await page.locator('[data-note-host] [data-note-list]').count()).toBe(0);
    f.release();
  });
  test('[노트]를 누르면 묶음이 다 붙은 뒤 한 번에 노트 쪽으로 바뀐다',async({page})=>{
    const f=await fixture(page);
    await page.goto(testOrigin+'/app/?view=basket');
    await expect(page.locator('#basketView [data-forget-section]')).toBeVisible();
    await openKindMenu(page,'note');await basketKindButton(page,'note').click();
    // 묶음이 오기 전: 지금 쪽(잊지 말기) 그대로, 빈 노트 쪽을 먼저 보이지 않는다.
    await expect.poll(()=>f.asked.length).toBeGreaterThan(0);
    await expect(page.locator('#basketView')).toHaveAttribute('data-kind','memo');
    f.release();
    await expect(page.locator('#basketView')).toHaveAttribute('data-kind','note');
    await expect(page.locator('[data-note-host] [data-note-list]')).toBeVisible();
    expect(new URL(page.url()).searchParams.get('pane')).toBe('note');
    expect(await page.evaluate(()=>window.__basketSeen.emptyNote)).toBe(false);
  });
  test('노트 쪽 주소로 바로 들어오면 빈 노트 쪽 없이 노트 목록이 한 번에 보인다',async({page})=>{
    const f=await fixture(page);
    await page.goto(testOrigin+'/app/?view=basket&pane=note');
    await expect.poll(()=>f.asked.length).toBeGreaterThan(0);
    f.release();
    await expect(page.locator('#basketView')).toHaveAttribute('data-kind','note');
    await expect(page.locator('[data-note-host] [data-note-list]')).toBeVisible();
    expect(await page.evaluate(()=>window.__basketSeen.emptyNote)).toBe(false);
  });
  test('정리함을 떠나 있는 동안 노트 쪽을 붙여 두어, 다른 화면이 노트 쪽을 부탁하면 돌아올 때 노트 쪽이 바로 보인다',async({page})=>{
    const f=await fixture(page);f.release();
    await page.goto(testOrigin+'/app/?view=basket');
    await expect(page.locator('#basketView [data-forget-section]')).toBeVisible();
    // 정리함 첫 화면에서는 노트 쪽을 붙이지 않는다.
    expect(await page.locator('[data-note-host] [data-note-list]').count()).toBe(0);
    await page.evaluate(()=>window.KPTURouter.go('calendar'));
    await expect(page.locator('#basketView')).toBeHidden();
    await expect(page.locator('[data-note-host] [data-note-list]')).toBeAttached();
    await page.evaluate(()=>import('./basket-note-tasks.js').then(m=>m.requestBasketKind('note')));
    await page.evaluate(()=>{window.__basketSeen.memoShown=false;window.KPTURouter.go('basket');});
    await expect(page.locator('#basketView')).toHaveAttribute('data-kind','note');
    await expect(page.locator('[data-note-host] [data-note-list]')).toBeVisible();
    expect(await page.evaluate(()=>window.__basketSeen)).toEqual({emptyNote:false,memoShown:false});
  });
});
