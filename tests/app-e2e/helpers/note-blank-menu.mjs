import { expect } from '@playwright/test';

// V91-NM1(이슈 #3788, 2026-12-08 사용자 "이 ... 은 거의 쓰질 않아 아예 없애줘" / "빈칸에서 우클릭하면 다 나와"):
// 노트 화면 머리 ⋯ 단추는 없다. 그 메뉴(빈 곳 메뉴)는 목록 빈 곳 우클릭(PC 마우스)·꾹 누르기(폰·손가락)로 연다.
// 시험은 이 도우미 하나로 빈 곳을 찾아 연다(화면마다 따로 자리를 재지 않는다).

// 빈 곳 = 노트 목록 칸 안에서 줄·단추·입력칸·보드 판·메뉴가 아닌 자리. 아래에서 위로 훑어 처음 만나는 자리(목록 아래 빈 칸이 먼저).
export async function noteBlankPoint(page) {
  const at = await page.evaluate(() => {
    const list = [...document.querySelectorAll('#basketView [data-note-list]')].find(el => el.offsetParent);
    if (!list) return null;
    const SKIP = 'button,a[href],input,textarea,select,label,summary,[contenteditable="true"],[role="button"],[role="treeitem"],[data-reorder-id],.ft-row,[data-note-row],#noteDocMenu,[data-home-quick],[data-nx-select-bar],[data-note-detail],[data-note-board],[data-nbb],[data-nbb-side],[data-ctx-trash],nav,header,[role="dialog"]';
    const BLANK = '#noteRows,.nx-pane,[data-nx-body],[data-note-list],[data-nx-here],.nx-recent,.note-list-head,[data-nl-ph],.nl-ph-lead,.nl-ph-acts';
    const r = list.getBoundingClientRect();
    const xs = [0.5, 0.8, 0.95, 0.65].map(f => Math.round(r.left + r.width * f));
    const blank = (x, y) => { const el = document.elementFromPoint(x, y); return !!el && !el.closest(SKIP) && ((list.contains(el) && el.matches(BLANK)) || (!list.contains(el) && el.contains(list))); };
    // 손가락은 점이 아니라 둥근 자리(반지름 몇 px)로 닿는다 — 위아래·옆 12px도 빈 곳인 자리만(붙어 있는 입력 줄·막대를 건드리지 않게).
    const roomy = (x, y) => [[0, 0], [0, -12], [0, 12], [-12, 0], [12, 0]].every(([dx, dy]) => blank(x + dx, y + dy));
    for (let y = window.innerHeight - 16; y > Math.max(0, r.top) + 12; y -= 6) {
      for (const x of xs) if (roomy(x, y)) return { x, y };
    }
    return null;
  });
  expect(at, '노트 목록에 빈 곳이 있어야 한다').not.toBeNull();
  return at;
}

// 빈 곳 메뉴를 연다: PC(761px~)는 마우스 우클릭, 손가락 폰은 꾹(0.7초) 누른 뒤 뗀다(CDP 터치).
export async function openNoteBlankMenu(page, { touch } = {}) {
  const width = page.viewportSize()?.width || 1280;
  // 손가락 기기(hasTouch)의 폰 폭은 꾹 누르기, 그 밖(PC·손가락 없는 기기)은 마우스 우클릭.
  const finger = touch ?? (width < 761 && await page.evaluate(() => navigator.maxTouchPoints > 0));
  const { x, y } = await noteBlankPoint(page);
  if (!finger) await page.mouse.click(x, y, { button: 'right' });
  else {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, radiusX: 4, radiusY: 4, force: 1, id: 1 }] });
    await page.waitForTimeout(700);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach().catch(() => {});
  }
  const menu = page.locator('#noteDocMenu');
  await expect(menu).toBeVisible();
  return menu;
}
