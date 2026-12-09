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
  // 줄이 다시 그려지는 중이면(늦게 온 자료) 새 줄을 다시 찾는다 — locator는 부를 때마다 다시 찾는다.
  let b = null;
  for (let i = 0; i < 5 && !b; i++) {
    try { await locator.scrollIntoViewIfNeeded({ timeout: 2000 }); b = await locator.boundingBox({ timeout: 2000 }); } catch { await page.waitForTimeout(100); }
  }
  if (!b) throw new Error('꾹 누를 줄을 찾지 못함');
  const x = b.x + Math.min(b.width / 2, 40), y = b.y + b.height / 2;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] });
  await page.waitForTimeout(ms);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}
// 줄 메뉴 열기(기기 가리지 않음): 그 줄 안 ⋯가 보이면(손가락 폰) 누르고, 없으면 — 마우스가 있으면 그 줄 우클릭,
// 마우스 없는 넓은 화면(펼친 폴드, PCM2 꾹 누르기 = 메뉴)이면 그 줄 꾹 누르기.
// row: 줄 Locator, dots: 그 줄 안 ⋯ 선택자.
export async function openRowMenuOn(row, dots) {
  const more = row.locator(dots).first();
  const fine = await row.page().evaluate(() => matchMedia('(any-pointer:fine)').matches);
  // 손가락 기기(마우스 없음)는 손가락으로 ⋯를 짧게 누른다 — 손가락 흉내 페이지에 마우스 클릭을 보내면 기기 흉내와 어긋나 메뉴가 열리지 않을 때가 있었다.
  if (await more.count() && await more.isVisible()) { if (fine) await more.click(); else await holdTouch(more, 60); return 'dots'; }
  if (!fine) { await holdTouch(row); return 'hold'; }
  // 따로 스크롤하지 않는다: click이 스스로 화면 안으로 옮기고, 그 사이 줄이 다시 그려지면(서버 설정 도착 등) 새 줄을 다시 찾는다.
  // (전에 부르던 scrollIntoViewIfNeeded는 다시 그려진 순간 떨어진 줄을 잡아 'not attached'로 실패했다 — 반복 시험 80번 중 1번.)
  await row.click({ button: 'right', position: { x: 10, y: 6 } });
  return 'right';
}
