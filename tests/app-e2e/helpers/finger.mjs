// S73-137 UI-PC줄⋯없앰(기준표 C11): 줄 ⋯는 손가락 기기에만 그린다(app/input-kind.mjs — 폭이 아니라 입력 방식).
// 폰 폭(760px 이하)을 '폰'으로 여는 시험은 손가락 기기여야 한다 — 마우스로 412px 창을 열면 '좁은 PC 창'이라 ⋯가 없다.
// 이 도움 함수는 그 쪽(페이지)을 손가락 기기로 바꾼다(Playwright hasTouch와 같은 CDP 설정, 화면을 그리기 전에 부른다).
// 마우스 클릭·키보드는 그대로 쓸 수 있다(화면의 pointer·hover 판정만 손가락 기기).
export async function finger(page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
}
// 폰 폭이면 손가락 기기로(넓은 폭은 그대로 마우스 PC).
export async function fingerIfPhone(page, width) {
  if (Number(width) <= 760) await finger(page);
}
// PCM2 꾹 누르기(손가락): 줄 가운데를 손가락으로 ms 동안 움직이지 않고 누른 뒤 뗀다(CDP 손가락 — 화면에는 pointerType 'touch').
export async function holdTouch(locator, ms = 650) {
  const page = locator.page();
  // Playwright 클릭처럼 누르기 전에 확인한다: 줄이 다시 그려지는 중이면(늦게 온 자료) 새 줄을 다시 찾고, 두 번 잰 자리가 같고
  // 그 자리 맨 위 요소가 그 줄(안)일 때만 손가락을 댄다 — 자리를 잰 뒤 화면이 바뀌어 다른 곳을 누르던 것을 막는다.
  let at = null;
  for (let i = 0; i < 40 && !at; i++) {
    try {
      await locator.scrollIntoViewIfNeeded({ timeout: 2000 });
      const a = await locator.boundingBox({ timeout: 2000 });
      await page.waitForTimeout(50);
      const b = await locator.boundingBox({ timeout: 2000 });
      if (a && b && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height) {
        const x = b.x + Math.min(b.width / 2, 40), y = b.y + b.height / 2;
        if (await locator.evaluate((el, [px, py]) => { const hit = document.elementFromPoint(px, py); return !!hit && (hit === el || el.contains(hit)); }, [x, y])) at = { x, y };
      }
    } catch { /* 다시 그려지는 중 — 다시 찾는다 */ }
    if (!at) await page.waitForTimeout(100);
  }
  if (!at) throw new Error('꾹 누를 줄을 찾지 못함');
  const { x, y } = at;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] });
  await page.waitForTimeout(ms);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}
// 줄 메뉴 열기(기기 가리지 않음): 그 줄 안 ⋯가 보이면(손가락 폰) 누르고, 없으면 — 마우스가 있으면 그 줄 우클릭,
// 마우스 없는 넓은 화면(펼친 폴드)이면 그 줄 꾹 누르기: 꾹 누르기 = 메뉴인 줄(PCM2)은 바로 메뉴, 꾹 누르기 = 고르기인 줄(PCM3)은
// 고른 뒤 고르기 막대 [메뉴]를 누른다(그 줄의 우클릭 메뉴와 같은 메뉴).
// row: 줄 Locator, dots: 그 줄 안 ⋯ 선택자.
// PCM3 고르기 막대 [메뉴](app/select-bar.js)와 열린 줄 메뉴 상자.
// 사진 폴더 고르기는 사진 화면 자기 막대(공용 고르기 막대가 아님)의 [메뉴](PCM5 — 줄 ⋯가 없는 줄은 그 줄 우클릭과 같은 메뉴).
export const SEL_BAR_MENU = '.kptu-selbar .kptu-sb-menu, [data-photos-fact]:not([hidden]) [data-photos-fact-more]';
const OPEN_MENUS = '#rowMenu, #luMorePanel, #luFolderMenu, #noteDocMenu, #forgetRowMenu, #forgetSendSheet, #rdRowMenu, #photosFolderMenu, #photosPhoneFolderMenu, #photosGdFolderMenu, [role="menu"]';
export async function openRowMenuOn(row, dots) {
  // 줄이 그려진 뒤에 ⋯가 있는지 본다(STAB-main간헐 #4132): 줄 목록이 아직 기다림 표시면 ⋯ 개수가 0이라, 그때 고르면 '⋯ 없는 줄' 길로 잘못 들어가
  // 폰에서는 줄 내용을 꾹 누른다 — ⋯가 있는 줄은 꾹 누르기 메뉴가 없어 손을 떼면 그냥 누르기(출처 열기)가 되어 다른 화면으로 넘어갔다(CPU가 느린 CI 러너).
  await row.first().waitFor({ state: 'visible' });
  const more = row.locator(dots).first();
  const fine = await row.page().evaluate(() => matchMedia('(any-pointer:fine)').matches);
  // 손가락 기기(마우스 없음)는 손가락으로 ⋯를 짧게 누른다 — 손가락 흉내 페이지에 마우스 클릭을 보내면 기기 흉내와 어긋나 메뉴가 열리지 않을 때가 있었다.
  if (await more.count() && await more.isVisible()) { if (fine) await more.click(); else await holdTouch(more, 60); return 'dots'; }
  if (!fine) {
    const page = row.page(), barMenu = page.locator(SEL_BAR_MENU).filter({ visible: true }).first();
    // 앞에서 고른 것이 남아 있으면(고르기 중 꾹 누르기 = 고름/풀림) 먼저 고르기를 끝낸다 — 사람이 다른 줄 메뉴를 볼 때 하는 것처럼(Esc = 고르기 끝, W3).
    for (let i = 0; i < 3 && await page.locator('.kptu-selbar:visible').count(); i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(100); }
    await holdTouch(row);
    // 메뉴가 바로 열렸는지(꾹 누르기 = 메뉴), 고르기 막대가 떴는지(꾹 누르기 = 고르기) 먼저 오는 쪽.
    let kind = '';
    for (let i = 0; i < 30 && !kind; i++) {
      if (await page.locator(OPEN_MENUS).filter({ visible: true }).count()) kind = 'hold';
      else if (await barMenu.count()) kind = 'bar';
      else await page.waitForTimeout(100);
    }
    if (kind === 'bar') { await barMenu.tap(); return 'bar'; }
    return 'hold';
  }
  // 따로 스크롤하지 않는다: click이 스스로 화면 안으로 옮기고, 그 사이 줄이 다시 그려지면(서버 설정 도착 등) 새 줄을 다시 찾는다.
  // (전에 부르던 scrollIntoViewIfNeeded는 다시 그려진 순간 떨어진 줄을 잡아 'not attached'로 실패했다 — 반복 시험 80번 중 1번.)
  await row.click({ button: 'right', position: { x: 10, y: 6 } });
  return 'right';
}
