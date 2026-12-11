import {test,expect} from '@playwright/test';
import {openHome,OPERATOR_MENU_FEATURES} from './helpers/home-entry.mjs';
// UIU3 설정 화면(요청 3638 ① B, 2026-12-10 사용자 결정 — docs/design/ui-unify-3638.md · docs/design/approved/settings-full-list-3638.md):
// 오른쪽 위 [⚙ 설정](폰은 [메뉴] 창 '설정' 줄) → 내 프로필처럼 전체 화면 줄 목록(?view=settings).
// 계정 메뉴의 설정 줄(화면 색·메뉴 수정·업데이트 소식·의견 보내기·앱 정보, 운영자 가입자 현황·받은 의견)은 이 화면으로 옮겼다 — 두 곳에 두지 않는다.
// 화면은 열 때 한 번에 최종 모양으로 그린다(운영자 줄이 늦게 끼어들지 않음).
const OPERATOR=[...OPERATOR_MENU_FEATURES,'dev_inbox'];
const MOVED='[data-theme-open],[data-menu-edit-open],[data-whatsnew-open],[data-feedback-open],[data-app-info-open],[data-signups-open],[data-feedback-inbox]';
const USER_GROUPS=[['화면',['화면 색','메뉴 수정']],['도움',['업데이트 소식','의견 보내기','앱 정보']]];
const OP_GROUPS=[...USER_GROUPS,['운영자',['가입자 현황','받은 의견']]];
const shownNames=locator=>locator.evaluateAll(list=>list.filter(el=>el.getClientRects().length).map(el=>(el.querySelector('.account-action-name')||el).textContent.trim()).filter(n=>!/앱 설치|내려받기|PC 도우미|파일 올리기/.test(n)));
// 화면에 보이는 묶음 제목과 줄 이름(묶음마다).
const groupsOf=page=>page.locator('#settingsView [data-st-root]').evaluate(root=>[...root.querySelectorAll('.sl-group')].map(g=>[
  (g.previousElementSibling?.classList.contains('sl-group-title')?g.previousElementSibling.textContent:g.querySelector('.sl-group-title')?.textContent||'').trim(),
  [...g.querySelectorAll('.sl-label')].map(l=>l.textContent.trim())]));

for(const who of ['운영자','일반 사용자']){
  test(`설정 화면 (PC 1280 · ${who}): 오른쪽 위 [⚙ 설정] → 전체 화면 줄 목록, 계정 메뉴에는 설정 줄이 없다`,async({page})=>{
    test.setTimeout(90000);
    const operator=who==='운영자';
    await page.setViewportSize({width:1280,height:900});
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await openHome(page,operator?{features:OPERATOR}:{features:[],menuLayout:null});

    // 오른쪽 위 줄: [+ 추가] | [⚙ 설정] | 계정 ▾ 순서.
    const add=page.locator('[data-app-topline] [data-quick-add]'),open=page.locator('[data-app-topline] [data-settings-open]'),account=page.locator('[data-app-topline] .account-trigger');
    await expect(open).toBeVisible();await expect(open).toHaveText(/설정/);
    const [a,s,t]=await Promise.all([add,open,account].map(l=>l.boundingBox()));
    expect(a.x).toBeLessThan(s.x);expect(s.x).toBeLessThan(t.x);

    // 계정 메뉴: 내 프로필 · 잠금 · 로그아웃(옮긴 줄 없음, '설정' 줄도 없음).
    await account.click();
    const panel=page.locator('#sidebarAccountPanel');await expect(panel).toBeVisible();
    await expect.poll(()=>shownNames(panel.locator('.account-action'))).toEqual(['내 프로필','잠금','로그아웃']);
    await expect(panel.locator(MOVED)).toHaveCount(0);
    await expect(panel.locator('[data-settings-open]')).toHaveCount(0);
    await page.keyboard.press('Escape');await expect(panel).toBeHidden();

    // [⚙ 설정] → 설정 화면. 처음 보일 때 이미 최종 줄 구성이고 그 뒤로 바뀌지 않는다.
    await open.click();
    const view=page.locator('#settingsView');
    await expect(view).toBeVisible();
    await expect(page).toHaveURL(/[?&]view=settings\b/);
    await expect(page.locator('[data-topline-where] [aria-current="page"]')).toHaveText('설정');
    const first=await groupsOf(page);
    expect(first).toEqual(operator?OP_GROUPS:USER_GROUPS);
    await page.waitForTimeout(1500);
    expect(await groupsOf(page)).toEqual(first);
    // 운영자 줄만 운영자 표시(공용 ds-ops-only).
    expect(await view.locator('.sl-row.ds-ops-only .sl-label').allTextContents()).toEqual(operator?['가입자 현황','받은 의견']:[]);
    // 옮긴 줄은 앱 전체에 한 벌(설정 화면)뿐.
    await expect(page.locator(MOVED)).toHaveCount(operator?7:5);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await page.screenshot({path:`test-results/settings-view-pc-${operator?'op':'user'}.png`});

    // [화면 색] → 화면 색 창, Esc로 닫으면 누른 줄로 초점이 돌아온다.
    const theme=view.locator('[data-theme-open]');
    await theme.click();await expect(page.locator('#themeModal')).toBeVisible();
    await page.keyboard.press('Escape');await expect(page.locator('#themeModal')).toBeHidden();await expect(theme).toBeFocused();
    // [메뉴 수정] → 메뉴 수정 창.
    await view.locator('[data-menu-edit-open]').click();await expect(page.locator('#menuEditModal')).toBeVisible();
    await page.keyboard.press('Escape');await expect(page.locator('#menuEditModal')).toBeHidden();
    // [업데이트 소식] → 그 화면, 뒤로가기 = 설정 화면.
    await view.locator('[data-whatsnew-open]').click();await expect(page.locator('#whatsnewView')).toBeVisible();
    await page.goBack();await expect(view).toBeVisible();
    if(operator){await view.locator('[data-signups-open]').click();await expect(page.locator('#signupsView')).toBeVisible();await page.goBack();await expect(view).toBeVisible()}
    expect(errors).toEqual([]);
  });
}

for(const who of ['운영자','일반 사용자']){
  test(`설정 화면 (폰 412 · ${who}): [메뉴] 창 '설정' 줄(내 프로필 다음) → 같은 줄 목록`,async({page})=>{
    test.setTimeout(90000);
    const operator=who==='운영자';
    await page.setViewportSize({width:412,height:915});
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await openHome(page,operator?{features:OPERATOR}:{features:[],menuLayout:null});
    await page.locator('#mobileMenuTab').click();
    const sheet=page.locator('#mobileMenu');await expect(sheet).toBeVisible();
    await expect.poll(()=>shownNames(sheet.locator('.mobile-menu-settings .account-action'))).toEqual(['내 프로필','설정','잠금']);
    await expect.poll(()=>shownNames(sheet.locator('.mobile-menu-ops .account-action'))).toEqual([]); // MENU-폰막대(요청 4123번): 로그아웃은 내 프로필 맨 아래
    await expect(sheet.locator(MOVED)).toHaveCount(0);
    await sheet.locator('[data-settings-open]').click();
    await expect(sheet).toBeHidden();
    const view=page.locator('#settingsView');await expect(view).toBeVisible();
    await expect(page.locator('[data-mobile-view-name]')).toHaveText('설정');
    const first=await groupsOf(page);
    expect(first).toEqual(operator?OP_GROUPS:USER_GROUPS);
    await page.waitForTimeout(1500);
    expect(await groupsOf(page)).toEqual(first);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    // 마지막 줄이 하단바에 가리지 않는다.
    const last=await view.locator('.sl-row').last().boundingBox(),bar=await page.locator('.mobile-tabs').boundingBox();
    expect(last.y+last.height).toBeLessThanOrEqual(bar.y+1);
    await page.screenshot({path:`test-results/settings-view-phone-${operator?'op':'user'}.png`});
    await view.locator('[data-theme-open]').click();await expect(page.locator('#themeModal')).toBeVisible();
    await page.goBack();await expect(page.locator('#themeModal')).toBeHidden();await expect(view).toBeVisible();
    await page.goBack();await expect(view).toBeHidden();
    expect(errors).toEqual([]);
  });
}
