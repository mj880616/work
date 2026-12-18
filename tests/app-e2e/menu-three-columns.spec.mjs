import {test,expect} from '@playwright/test';
import {openHome, OPERATOR_MENU_FEATURES} from './helpers/home-entry.mjs';
import {accountButton,clickSettingsRow} from './helpers/shell-navigation.mjs';
// MENU-세칸(2026-10-30 요청): 메뉴 편집 창은 세 칸(폰 하단바 / 위 메뉴 / 아래 붙는 메뉴)이고, 어떤 메뉴든 칸 사이를 끌어 옮긴다.
// S71-32: 하단바·위 메뉴는 목록 하나('여기까지 폰 하단바' 줄로 나뉨), 아래 칸·숨긴 메뉴는 작은 머리 글자로 이어진다.
// 아래 붙는 메뉴 칸은 PC 왼쪽 맨 아래 묶음과 폰 [메뉴] 창 맨 아래(선 아래)를 함께 정한다. 저장은 서버(view_prefs.menu_layout, 흉내 낸 서버)뿐.
const modal=page=>page.locator('#menuEditModal');
const list=(page,name)=>modal(page).locator(`[data-reorder-list="${name}"]`);
const ids=(page,name)=>list(page,name).locator('[data-reorder-id]').evaluateAll(rows=>rows.map(row=>row.dataset.reorderId));
async function openEdit(page,width){
  await clickSettingsRow(page,'[data-menu-edit-open]'); // UIU3(요청 3638 ① B): 메뉴 수정은 설정 화면 줄
  await expect(modal(page)).toBeVisible();
}
// 폰 하단바 순서(MENU-폰막대, 요청 4123번: 숨긴 메뉴 뺀 모든 메뉴, [메뉴] 창에는 메뉴 줄 없음)와 PC 왼쪽 메뉴의 위 줄·맨 아래 묶음.
// 화면 폭과 관계없이 둘 다 같은 저장값으로 그려진다. 하단바에서는 아래 칸도 끝에 이어진다(선 없음).
const sheetOrder=page=>page.evaluate(()=>[...document.querySelectorAll('#appView .mobile-tabs > button:not(#mobileMenuTab)')]
  .map(el=>el.dataset.menuId||el.dataset.view||el.dataset.basketKindNav||'').filter(id=>!['home','note','calendar','life'].includes(id)));
const pcSide=page=>page.evaluate(()=>{
  const nav=document.querySelector('#appNav'),spacer=nav.querySelector('.sidebar-spacer');
  const below=id=>!!(spacer.compareDocumentPosition(nav.querySelector(`.nav-btn[data-menu-id="${id}"],.nav-btn[data-view="${id}"]`))&Node.DOCUMENT_POSITION_FOLLOWING);
  const feed=[...nav.querySelectorAll('.nav-btn.nav-feed')].map(el=>el.dataset.menuId||el.dataset.view);
  const first=nav.querySelector('.nav-feed-first');
  return {moved:below('files'),team:below('team'),feed,first:first?.dataset.menuId||first?.dataset.view||''};
});

for(const width of [1440,884,412]){
  // NAV-파일·읽기합침(2026-11-29): 처음 구성의 아래 칸은 비었다(통화·텔레그램은 내 프로필 줄, 아스날은 [읽기] 안). 빈 아래 칸으로도 끌어 넣는다.
  test(`메뉴 편집 세 칸 (${width}px): 파일을 빈 아래 칸으로 끌고(NAV-잊지말기메뉴뺌: 잊지 말기는 메뉴 칸이 아님. NAV-파일안브리핑: 자료 요약은 메뉴 칸이 아님. S71-61: HWP 편집은 메뉴가 아님) 조직·사업을 키보드로 오가며, 새로고침에도 그대로, [처음대로]`,async({page})=>{
    test.setTimeout(90000);
    await page.setViewportSize({width,height:900});
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    // MULTI-하단바기본노트: 저장값 없는 새 계정으로 연다(처음대로가 새 기본 구성으로 돌아가는지까지 본다).
    const {prefs}=await openHome(page,{features:OPERATOR_MENU_FEATURES,menuLayout:null});
    // MENU125: 6칸이라 위 메뉴는 [조직·사업] 하나 — 끌 줄로 하단바 칸 [파일]을 쓴다(옛 [읽기] 자리).
    // 처음 모양: 폰 하단바 끝이 파일(기본 하단바 마지막)·조직·사업(위 메뉴).
    expect(await sheetOrder(page)).toEqual(['files','team']);
    await openEdit(page,width);
    await expect(modal(page).locator('.me-bar-line')).toContainText('폰 하단바 · 숨긴 메뉴 빼고 모두') /* MENU-폰막대 */;await expect(modal(page).locator('.me-one > .me-sub')).toHaveText([/^아래 붙는 메뉴/,/^숨긴 메뉴/]);
    expect(await ids(page,'tail')).toEqual([]);
    await expect(modal(page).locator('[data-menu-edit-preview]')).toHaveCount(0); // S71-32: PC 왼쪽 메뉴 미리보기 상자 없음(같은 순서라 겹쳤다)

    // 끌기: 하단바 칸 [파일]의 ⠿을 잡아 빈 아래 칸으로.
    const handle=list(page,'bar').locator('[data-reorder-id="files"] [data-reorder-handle]');
    await handle.scrollIntoViewIfNeeded();
    const from=await handle.boundingBox(),to=await list(page,'tail').boundingBox();
    await page.mouse.move(from.x+from.width/2,from.y+from.height/2);await page.mouse.down();
    await page.mouse.move(from.x+from.width/2,from.y+from.height/2+10,{steps:3});
    await page.mouse.move(from.x+from.width/2,to.y+Math.max(2,to.height/2),{steps:6});await page.mouse.up();
    await expect.poll(()=>ids(page,'tail')).toEqual(['files']);

    // 키보드: 위 메뉴 맨 아래 [조직·사업] ⠿에서 아래 화살표 = 아래 칸 맨 위, 위 화살표 = 다시 위 메뉴 맨 아래.
    const team=()=>modal(page).locator('[data-reorder-id="team"] [data-reorder-handle]');
    await team().focus();await page.keyboard.press('ArrowDown');
    await expect.poll(()=>ids(page,'tail')).toEqual(['team','files']);
    await team().focus();await page.keyboard.press('ArrowUp');
    await expect.poll(()=>ids(page,'tail')).toEqual(['files']);
    expect((await ids(page,'rest')).at(-1)).toBe('team');

    // 서버 저장 모양은 {bar, rest}뿐이고 아래 칸은 rest 안 'bottom' 표시 뒤(DB 검사가 받는 모양 그대로).
    await expect.poll(()=>prefs.value?.menu_layout?.rest).toEqual(['team','bottom','files']);
    expect(prefs.value.menu_layout.bar).toEqual(['home','note','calendar','life']);
    expect(Object.keys(prefs.value.menu_layout).sort()).toEqual(['bar','rest']);
    await modal(page).locator('[data-close="menuEditModal"]').click();
    await expect(modal(page)).toBeHidden();

    const check=async()=>{
      await expect.poll(()=>sheetOrder(page)).toEqual(['team','files']);
      await expect.poll(()=>pcSide(page)).toEqual({moved:true,team:false,feed:['files'],first:'files'});
    };
    await check();
    // 새로고침(다른 기기와 같은 길: 서버에서 다시 읽음)해도 그대로.
    await page.reload();
    await expect(page.locator('#appView')).toHaveClass(/kptu-ui-ready/,{timeout:20000});
    await check();

    // [처음대로]: 하단바 기본 + 위 메뉴 기본 + 빈 아래 칸, 서버 칸은 비운다.
    await openEdit(page,width);
    await modal(page).locator('[data-menu-edit-reset]').click();
    await expect.poll(()=>ids(page,'tail')).toEqual([]);
    expect(await ids(page,'rest')).toEqual(['team']);
    await expect.poll(()=>prefs.value?.menu_layout??null).toBeNull();
    await modal(page).locator('[data-close="menuEditModal"]').click();
    await expect.poll(()=>pcSide(page)).toEqual({moved:false,team:false,feed:[],first:''});
    expect(await sheetOrder(page)).toEqual(['files','team']);
    expect(errors).toEqual([]);
  });
}
