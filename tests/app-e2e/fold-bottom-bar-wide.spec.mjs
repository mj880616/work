import {test,expect} from '@playwright/test';
import {openHome,OPERATOR_MENU_FEATURES} from './helpers/home-entry.mjs';
// FBB1 펼친폴드하단바(요청 #3951, 2026-12-09 사용자 "폴드 펼침 화면은 하단바에 메뉴 2개 더 넣어도될거같은"):
// 펼친 폴드(600~760px, 폰 틀)의 하단바는 저장된 칸 + [메뉴 수정] 사용자 순서의 그 다음 2칸(위 메뉴 → 아래 붙는 메뉴)이고, 그 2칸은 [메뉴] 창에서 빠진다.
// 접은 폰(412px)은 그대로. 761px~(884 포함)는 PC 틀이라 하단바가 없다(FMN1 시험 menu-sheet-fold-right.spec.mjs).
// 화면을 열 때 한 번에 최종 칸 수이고, 접기·펼치기(폭 바꾸기)는 같은 그리기 한 곳이 맞춘다.
const USER={bar:['home','note','calendar','team','photos'],rest:['read','files','bottom']};
const barIds=page=>page.locator('#appView .mobile-tabs > button').evaluateAll(list=>list.map(el=>el.id==='mobileMenuTab'?'menu':el.dataset.menuId||el.dataset.basketKindNav||el.dataset.view));
const sheetIds=page=>page.locator('#mobileMenu nav[aria-label="더 보기"] button').evaluateAll(list=>list.map(el=>el.dataset.menuId||el.dataset.basketKindNav||el.dataset.view));
// 앱 화면이 공개된(kptu-shell-ready) 뒤 하단바가 보이는 동안 본 칸 수를 모두 적는다(처음 보일 때부터 — 나중에 칸 수가 바뀌는 깜박임이 있으면 둘 이상).
const watchCounts=page=>page.addInitScript(()=>{
  const seen=window.__fbbCounts=[];
  const tick=()=>{const bar=document.querySelector('#appView .mobile-tabs');const app=document.getElementById('appView');if(bar&&bar.getClientRects().length&&app&&!app.closest('.hidden,[hidden]')&&app.matches('.kptu-shell-ready,.kptu-ui-ready')&&getComputedStyle(app).visibility!=='hidden'){const n=bar.querySelectorAll(':scope > button').length;if(seen.at(-1)!==n)seen.push(n);}requestAnimationFrame(tick);};
  requestAnimationFrame(tick);
});
async function openSheet(page){
  await page.locator('#mobileMenuTab').click();
  await expect(page.locator('#mobileMenu')).toBeVisible();
}
async function closeSheet(page){await page.goBack();await expect(page.locator('#mobileMenu')).toBeHidden();}

for(const width of [700,760]){
  test(`펼친 폴드 ${width}px: 하단바 8칸(저장된 5칸 + 다음 2칸 + 메뉴), 그 2칸은 [메뉴] 창에서 빠짐, 처음부터 8칸`,async({page})=>{
    test.setTimeout(90000);
    await page.setViewportSize({width,height:820});
    await watchCounts(page);
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await openHome(page,{features:OPERATOR_MENU_FEATURES,menuLayout:USER});
    await expect.poll(()=>barIds(page)).toEqual(['home','note','calendar','team','photos','read','files','menu']);
    expect(await page.evaluate(()=>window.__fbbCounts)).toEqual([8]);
    // 칸이 고르게 한 줄(8칸), 가로 넘침 없음, 이름이 잘리지 않음.
    expect(await page.locator('#appView .mobile-tabs').evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length)).toBe(8);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    expect(await page.locator('#appView .mobile-tabs > button span').evaluateAll(list=>list.every(s=>s.scrollWidth<=s.clientWidth+1))).toBe(true);
    await openSheet(page);
    const sheet=await sheetIds(page);
    expect(sheet).not.toContain('read');expect(sheet).not.toContain('files');
    await closeSheet(page);
    // 더 들어온 칸을 누르면 그 화면이고 그 칸이 켜진다.
    await page.locator('#appView .mobile-tabs [data-menu-id="files"]').click();
    await expect(page.locator('#appView .mobile-tabs [data-menu-id="files"]')).toHaveAttribute('aria-current','page');
    expect(errors).toEqual([]);
  });
}

test('펼친 폴드 700px · 저장값 없는 기본 구성: 처음 모양(접은 폰 6칸)을 첫 화면 전에 8칸으로(읽기·조직·사업이 더 들어옴)',async({page})=>{
  test.setTimeout(90000);
  await page.setViewportSize({width:700,height:820});
  await watchCounts(page);
  await openHome(page,{features:OPERATOR_MENU_FEATURES,menuLayout:null});
  await expect.poll(()=>barIds(page)).toEqual(['home','note','calendar','files','photos','read','team','menu']);
  expect(await page.evaluate(()=>window.__fbbCounts)).toEqual([8]);
  await openSheet(page);
  expect(await sheetIds(page)).toEqual([]);
  await closeSheet(page);
});

test('접은 폰 412px: 하단바 6칸 그대로, [메뉴] 창에 읽기·파일',async({page})=>{
  test.setTimeout(90000);
  await page.setViewportSize({width:412,height:844});
  await watchCounts(page);
  await openHome(page,{features:OPERATOR_MENU_FEATURES,menuLayout:USER});
  await expect.poll(()=>barIds(page)).toEqual(['home','note','calendar','team','photos','menu']);
  expect(await page.evaluate(()=>window.__fbbCounts)).toEqual([6]);
  await openSheet(page);
  expect(await sheetIds(page)).toEqual(['read','files']);
  await closeSheet(page);
});

test('접기·펼치기(폭 412 → 700 → 412): 칸 수와 [메뉴] 창 목록이 폭 따라 바뀌고 저장값은 그대로',async({page})=>{
  test.setTimeout(90000);
  await page.setViewportSize({width:412,height:844});
  await openHome(page,{features:OPERATOR_MENU_FEATURES,menuLayout:USER});
  await expect.poll(()=>barIds(page)).toEqual(['home','note','calendar','team','photos','menu']);
  await page.setViewportSize({width:700,height:820});
  await expect.poll(()=>barIds(page)).toEqual(['home','note','calendar','team','photos','read','files','menu']);
  await openSheet(page);
  expect(await sheetIds(page)).toEqual([]);
  await closeSheet(page);
  // 펼친 채 [읽기] 화면에 있다가 접으면 그 칸은 [메뉴] 창으로 돌아가고 하단바에서는 아무 칸도 켜지지 않는다(전과 같은 규칙).
  await page.locator('#appView .mobile-tabs [data-menu-id="read"]').click();
  await expect(page.locator('#appView .mobile-tabs [data-menu-id="read"]')).toHaveAttribute('aria-current','page');
  await page.setViewportSize({width:412,height:844});
  await expect.poll(()=>barIds(page)).toEqual(['home','note','calendar','team','photos','menu']);
  expect(await page.locator('#appView .mobile-tabs [aria-current="page"]').count()).toBe(0);
  await openSheet(page);
  expect(await sheetIds(page)).toEqual(['read','files']);
  await closeSheet(page);
  // 저장값(하단바 5칸)은 바뀌지 않았다.
  expect(await page.evaluate(()=>window.KPTUMenuLayout.current().bar)).toEqual(['home','note','calendar','team','photos']);
});
