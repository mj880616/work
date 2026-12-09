import {test,expect} from '@playwright/test';
import {openHome,OPERATOR_MENU_FEATURES} from './helpers/home-entry.mjs';
// FMN1 메뉴창오른쪽(요청 #3948, 2026-12-09 사용자): 펼친 폴드(600~760px, 폰 틀)에서 하단바 [메뉴] 창은 화면 가로 전체가 아니라
// [메뉴] 단추가 있는 오른쪽 아래에 붙은 좁은 창(폭은 내용만큼, 줄이 세로로 쌓임)이다. 하단바를 가리지 않고, 뒤로가기로 닫힌다.
// 접은 폰(412px)은 그대로 가로 전체 판. 884px('화면 크기 작게' 폴드·작은 노트북)는 PC 틀이라 하단바·[메뉴] 단추가 없다.
const OPERATOR=[...OPERATOR_MENU_FEATURES,'dev_inbox'];
// FBB1(펼친 폴드는 하단바 +2칸, 그 2칸은 창에서 빠짐): 창 안 메뉴 칸이 둘 넘게 남도록 하단바는 세 칸으로 둔다(조직·사업은 위 메뉴로).
const LAYOUT={bar:['home','note','calendar'],rest:['pages','library','basket','reading','files','brief','hwp','photos','outside','bottom','calls','telegram','arsenal']};
const rect=locator=>locator.evaluate(el=>{const r=el.getBoundingClientRect();return {top:r.top,bottom:r.bottom,left:r.left,right:r.right,width:r.width};});

async function openSheet(page){
  const panel=page.locator('#mobileMenu .mobile-menu-panel');
  await page.locator('#mobileMenuTab').click();
  await expect(page.locator('#mobileMenu')).toBeVisible();
  await expect.poll(()=>panel.evaluate(el=>el.getAnimations().length)).toBe(0);
  return panel;
}
// 보이는 줄들의 가로 자리(왼쪽 끝 값 모음). 세로로 쌓였으면 한 묶음 안 줄들의 왼쪽 끝이 모두 같다.
const lefts=locator=>locator.evaluateAll(list=>list.filter(el=>el.getClientRects().length).map(el=>Math.round(el.getBoundingClientRect().left)));

for(const width of [700,760]){
  test(`메뉴 창 (펼친 폴드 ${width}px): 오른쪽 절반 안·하단바 위 좁은 창, 줄이 세로로 쌓이고 뒤로가기로 닫힘`,async({page})=>{
    test.setTimeout(90000);
    await page.setViewportSize({width,height:820});
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await openHome(page,{features:OPERATOR,menuLayout:LAYOUT});
    // 열기 직전 모양을 재 두고, 열린 첫 장면(애니메이션 시작)부터 오른쪽에 있는지 본다 — 열 때 한 번에 최종 모양.
    await page.locator('#mobileMenuTab').click();
    const first=await rect(page.locator('#mobileMenu .mobile-menu-panel'));
    expect(first.left).toBeGreaterThanOrEqual(width/2);
    await page.goBack();await expect(page.locator('#mobileMenu')).toBeHidden();

    const panel=await openSheet(page);
    const box=await rect(panel),bar=await rect(page.locator('.mobile-tabs')),tab=await rect(page.locator('#mobileMenuTab'));
    // 오른쪽 절반 안, 오른쪽 끝에 붙음([메뉴] 단추 위), 하단바 위(가리지 않음).
    expect(box.left).toBeGreaterThanOrEqual(width/2);
    expect(width-box.right).toBeLessThanOrEqual(16);
    expect(box.bottom).toBeLessThanOrEqual(bar.top);
    expect(bar.top-box.bottom).toBeLessThanOrEqual(16);
    expect(box.left).toBeLessThan(tab.right);expect(box.right).toBeGreaterThan(tab.left);
    // 하단바 [메뉴] 단추는 창에 가리지 않는다(그 자리 맨 위 요소가 단추).
    expect(await page.evaluate(({x,y})=>!!document.elementFromPoint(x,y)?.closest('#mobileMenuTab'),{x:(tab.left+tab.right)/2,y:(tab.top+tab.bottom)/2})).toBe(true);

    // 세로로 쌓임: 설정 링크·메뉴 칸 줄은 왼쪽 끝이 모두 같고(한 줄에 하나), 메뉴 칸은 한 열.
    const settingLefts=await lefts(page.locator('#mobileMenu .mobile-menu-settings .account-action'));
    expect(settingLefts.length).toBeGreaterThan(3);expect(new Set(settingLefts).size).toBe(1);
    const navLefts=await lefts(page.locator('#mobileMenu nav button'));
    expect(navLefts.length).toBeGreaterThan(1);expect(new Set(navLefts).size).toBe(1);
    const opsLefts=await lefts(page.locator('#mobileMenu .mobile-menu-ops .account-action'));
    expect(new Set(opsLefts).size).toBe(1);
    // 글자가 잘리지 않음(창 폭이 내용만큼) · 가로 넘침 없음.
    expect(await page.locator('#mobileMenu :is(.account-action,nav button)').evaluateAll(list=>list.filter(el=>el.getClientRects().length).every(el=>{const s=el.querySelector('span:not(.account-ver)')||el;return s.scrollWidth<=s.clientWidth+1;}))).toBe(true);
    expect(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await page.screenshot({path:`test-results/menu-sheet-fold-right-${width}.png`});

    // 바깥(어두운 바탕 왼쪽) 누르면 닫힘, 다시 열고 뒤로가기로 닫힘.
    await page.mouse.click(20,200);await expect(page.locator('#mobileMenu')).toBeHidden();
    await openSheet(page);await page.goBack();await expect(page.locator('#mobileMenu')).toBeHidden();
    expect(errors).toEqual([]);
  });
}

test('메뉴 창 (접은 폰 412px): 그대로 가로 전체 판, 하단바 위, 뒤로가기로 닫힘',async({page})=>{
  test.setTimeout(90000);
  await page.setViewportSize({width:412,height:844});
  await openHome(page,{features:OPERATOR,menuLayout:LAYOUT});
  const panel=await openSheet(page);
  const box=await rect(panel),bar=await rect(page.locator('.mobile-tabs'));
  expect(box.left).toBe(0);expect(box.right).toBe(412);
  expect(box.bottom).toBeLessThanOrEqual(bar.top+1);
  // 메뉴 칸은 두 열 그대로.
  expect(await panel.locator('nav').evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length)).toBe(2);
  await page.goBack();await expect(page.locator('#mobileMenu')).toBeHidden();
});

test('884px(PC 틀): 하단바·[메뉴] 단추가 없어 이 창은 열리지 않는다(왼쪽 메뉴)',async({page})=>{
  await page.setViewportSize({width:884,height:820});
  await openHome(page,{features:OPERATOR,menuLayout:LAYOUT});
  await expect(page.locator('#mobileMenuTab')).toBeHidden();
  await expect(page.locator('#appView>.app-nav')).toBeVisible();
});
