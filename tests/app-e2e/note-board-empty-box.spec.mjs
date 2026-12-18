import { test, expect } from '@playwright/test';
import { boardFixture, nbNode, nbEditor, nbBlank } from './helpers/note-board-fixture.mjs';
import { chooseBasketKind } from './helpers/basket-kind.mjs';

// BOARD-빈상자(요청 3642, 사용자 결정 2026-12-11 "빈 새 상자도 서버에 저장해 그 자리에 남김", standard-interactions.md B27). 이름·글은 지어낸 것.
// 글을 쓰지 않은 새 상자·글자도 칸 밖을 누르면(Enter도) 빈 글로 서버에 저장되고 점선 테두리로 그 자리에 남는다. Esc만 만들기 취소.
// 있던 상자의 글을 모두 지워도 상자는 남는다(빈 글로 저장). 서버 흉내는 빈 글을 그대로 받는다(migration 20261212010000 뒤 서버와 같음).
test.use({ hasTouch: true });
test.describe.configure({ timeout: 60000 });
const BID = 'bk121300';
const SEED = [{ id: 'B1', board_id: BID, body: '있던 상자', x: 300, y: 380 }];
const posts = calls => calls.filter(c => c.method === 'POST').map(c => c.body);
const empties = page => page.locator('[data-nb-texts] [data-nb-text][data-empty]');

test('PC: 빈 새 상자 → 칸 밖 누름 = 빈 글로 저장·점선으로 남음, 다시 열어 글 쓰기, 있던 상자 글을 다 지워도 남음, Esc = 취소 (1280)', async ({ page }) => {
  const { errors, textCalls, textRows } = await boardFixture(page, 1280, { bid: BID, seed: SEED });
  await page.locator('[data-nb-add-text]').click();
  await expect(nbEditor(page)).toBeFocused();
  const blank = await nbBlank(page); await page.mouse.click(blank.x, blank.y);
  await expect.poll(() => posts(textCalls).length).toBe(1);
  expect(posts(textCalls)[0]).toMatchObject({ board_id: BID, body: '' });
  await expect(empties(page)).toHaveCount(1);
  const empty = empties(page);
  // 저장 답이 오면 임시 칸이 저장된 칸으로 바뀌어 다시 그려진다 — 다 그려진 칸에서 잰다.
  await expect.poll(() => empty.evaluate(el => (el.isConnected ? getComputedStyle(el).borderTopStyle : ''))).toBe('dashed');
  await expect(empty.locator('.nb-tx')).toHaveAttribute('aria-label', '빈 상자');
  // 저장 답으로 임시 칸(nb-pending)이 서버 id 칸으로 바뀐 뒤에 초점을 준다 — 그 전에 주면 바뀌어 다시 그려질 때 초점이 사라져 F2가 헛돈다(merge 줄 1/20 실패).
  await expect(empty).toHaveAttribute('data-nb-text', /^T\d+$/);
  await expect(empty).not.toHaveClass(/nb-pending/);
  // 빈 상자에 글 쓰기(F2) → 글로 저장, 점선 사라짐
  await empty.locator('.nb-tx').focus();
  await page.keyboard.press('F2');
  await expect(nbEditor(page)).toBeFocused();
  await page.keyboard.type('나중에 채움'); await page.keyboard.press('Enter');
  await expect(nbNode(page, '나중에 채움')).toHaveCount(1);
  await expect.poll(() => textRows.find(t => t.body === '나중에 채움') ? 1 : 0).toBe(1);
  await expect(empties(page)).toHaveCount(0);
  // 있던 상자 글을 다 지우고 Enter → 빈 글로 저장, 상자는 남음
  await nbNode(page, '있던 상자').locator('.nb-tx').focus();
  await page.keyboard.press('F2');
  await expect(nbEditor(page)).toBeFocused();
  await page.keyboard.press('Control+a'); await page.keyboard.press('Backspace'); await page.keyboard.press('Enter');
  await expect.poll(() => textRows.find(t => t.id === 'B1')?.body).toBe('');
  await expect(page.locator('[data-nb-text="B1"]')).toHaveAttribute('data-empty', '');
  // 새 상자 + Esc = 만들지 않음
  await page.locator('[data-nb-add-text]').click();
  await expect(nbEditor(page)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(nbEditor(page)).toHaveCount(0);
  expect(posts(textCalls)).toHaveLength(1);
  // 다시 열어도 빈 상자 그대로
  await page.reload();
  await expect(page.locator('#appView')).toHaveClass(/kptu-ui-ready/, { timeout: 20000 });
  await page.waitForFunction(() => window.KPTURouter?.go);
  await page.evaluate(() => window.KPTURouter.go('basket'));
  await chooseBasketKind(page, 'note');
  await page.locator('[data-read-bar-item="board"]:visible').click();
  await expect(page.locator('[data-nb-text="B1"]')).toHaveAttribute('data-empty', '');
  expect(errors).toEqual([]);
});

test('폰: [+ 상자] → 빈 곳 톡 = 빈 상자로 저장, 빈 곳 두 번 톡 = 새 상자 하나만 (412)', async ({ page }) => {
  const { errors, textCalls } = await boardFixture(page, 412, { bid: BID, seed: SEED });
  await page.locator('[data-nb-add-text]').tap();
  await expect(nbEditor(page)).toBeFocused();
  const blank = await nbBlank(page); await page.touchscreen.tap(blank.x, blank.y);
  await expect.poll(() => posts(textCalls).length).toBe(1);
  await expect(empties(page)).toHaveCount(1);
  // 빈 곳 빠르게 두 번 = 새 상자 하나(두 번 만들어 앞 것이 빈 상자로 남지 않음)
  const cdp = await page.context().newCDPSession(page), b2 = await nbBlank(page), pt = [{ x: b2.x, y: b2.y, id: 1, radiusX: 1, radiusY: 1, force: 1 }];
  for (let i = 0; i < 2; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt }); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await page.waitForTimeout(80); }
  await expect(nbEditor(page)).toBeFocused();
  await page.keyboard.type('두 번 톡');
  const away = await nbBlank(page); await page.touchscreen.tap(away.x, away.y);
  await expect.poll(() => posts(textCalls).map(b => b.body)).toEqual(['', '두 번 톡']);
  expect(errors).toEqual([]);
});
