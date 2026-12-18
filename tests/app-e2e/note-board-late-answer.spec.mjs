import { test, expect } from '@playwright/test';
import { boardFixture, nbNode, nbEditor, nbCenter, SB } from './helpers/note-board-fixture.mjs';

// STAB110b(흔들림 이슈 3827·3842·3868·3907·4075·4076·4385): 보드 서버 답이 늦게 와도 사람이 한 일을 빼앗거나 버리지 않는다.
// - 연 직후(상자·선 목록을 아직 읽는 중) 누른 [글자]는 버리지 않고 다 읽은 뒤 입력칸을 연다('불러오지 못했어요' 없이).
// - 새 칸 저장 답이 늦게 와도, 그사이 다른 칸을 쓰거나 고른 사람의 초점·고른 칸을 그 새 칸으로 가져가지 않는다.
// - 칸을 끄는 도중 다른 칸의 저장 답이 와도 끌기가 이어지고 놓은 자리가 저장된다.
// 답 늦추기는 문(gate)으로 — 대기 시간을 늘리지 않고 순서를 정해 둔다. 이름·글은 지어낸 것.
test.use({ hasTouch: true });
const BID = 'blate001';
const SEED = [{ id: 'R1', board_id: BID, body: '시작 칸', x: 420, y: 300 }];
const TEXTS = u => u.origin === SB && u.pathname === '/rest/v1/app_note_board_texts';
// method 요청을 차례로 붙잡아 두는 문: open(i)를 부르면 i번째(0부터) 요청을 그때 원래 서버 흉내로 넘긴다.
async function gate(page, method) {
  const held = [];
  await page.route(TEXTS, async r => {
    if (r.request().method() !== method) return r.fallback();
    let open; const wait = new Promise(z => { open = z; }); held.push(open);
    await wait; return r.fallback();
  });
  return { open: (i = 0) => held[i](), seen: () => held.length };
}

test('연 직후 상자 목록을 읽는 중 누른 [글자]도 다 읽은 뒤 입력칸이 열린다 (1280)', async ({ page }) => {
  const { errors } = await boardFixture(page, 1280, { bid: BID, seed: SEED, open: false });
  const load = await gate(page, 'GET');
  await page.locator('[data-read-bar-item="board"]:visible').click();
  await expect(page.locator('[data-note-board] [data-nb-card]')).toHaveCount(1);
  await expect.poll(load.seen).toBe(1); // 상자 목록 읽기가 아직 끝나지 않음
  await page.locator('[data-nb-add-label]').click();
  await expect(nbEditor(page)).toHaveCount(0);
  load.open(0);
  await expect(nbEditor(page)).toBeFocused();
  await expect(nbEditor(page)).toHaveAttribute('aria-label', '새 글자');
  await expect(page.getByText('불러오지 못했어요')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('새 칸 저장 답이 늦어도 그사이 쓴 다음 칸에서 초점을 가져가지 않는다 (1280)', async ({ page }) => {
  const { errors, textRows } = await boardFixture(page, 1280, { bid: BID, seed: SEED });
  const posts = await gate(page, 'POST');
  await page.locator('[data-nb-add-text]').click();
  await expect(nbEditor(page)).toBeFocused();
  await page.keyboard.type('먼저 칸'); await page.keyboard.press('Enter');
  await expect.poll(posts.seen).toBe(1); // '먼저 칸' 저장 답은 아직
  await page.locator('[data-nb-add-text]').click();
  await expect(nbEditor(page)).toBeFocused();
  await page.keyboard.type('다음 칸'); await page.keyboard.press('Enter');
  await expect.poll(posts.seen).toBe(2); // '다음 칸' 저장 답도 아직 — 쓰던 칸이 닫혀 초점은 바탕
  posts.open(0); // '먼저 칸' 답이 먼저 온다
  await expect(nbNode(page, '먼저 칸')).not.toHaveClass(/nb-pending/);
  posts.open(1);
  await expect(nbNode(page, '다음 칸')).not.toHaveClass(/nb-pending/);
  // 늦은 답 뒤 초점·고른 칸은 마지막에 쓴 '다음 칸'(예전에는 '먼저 칸'으로 넘어가 판이 움직이고 다음 Tab·누름이 엉뚱한 칸으로 갔다).
  await expect(nbNode(page, '다음 칸').locator('.nb-tx')).toBeFocused();
  await expect(nbNode(page, '먼저 칸')).not.toHaveClass(/nb-sel/);
  await page.keyboard.press('Tab');
  await expect(nbEditor(page)).toBeFocused();
  await page.keyboard.type('아래 칸'); await page.keyboard.press('Enter');
  await expect.poll(posts.seen).toBe(3); posts.open(2);
  await expect.poll(() => textRows.find(t => t.body === '아래 칸')?.parent_id).toBe(textRows.find(t => t.body === '다음 칸')?.id);
  expect(errors).toEqual([]);
});

test('칸을 끄는 도중 다른 칸의 저장 답이 와도 끌기가 이어지고 놓은 자리가 저장된다 (1280)', async ({ page }) => {
  const { errors, textRows } = await boardFixture(page, 1280, { bid: BID, seed: SEED });
  const late = await gate(page, 'POST');
  await page.locator('[data-nb-add-text]').click();
  await expect(nbEditor(page)).toBeFocused();
  await page.keyboard.type('저장 중 칸'); await page.keyboard.press('Enter');
  await expect.poll(late.seen).toBe(1);
  const c = await nbCenter(nbNode(page, '시작 칸'));
  await page.mouse.move(c.x, c.y); await page.mouse.down();
  await page.mouse.move(c.x - 40, c.y + 60, { steps: 6 });
  late.open(0); // 끄는 도중 '저장 중 칸'의 저장 답
  await expect(nbNode(page, '저장 중 칸')).not.toHaveClass(/nb-pending/);
  await page.mouse.move(c.x - 120, c.y + 140, { steps: 6 });
  await page.mouse.up();
  await expect.poll(() => textRows.find(t => t.id === 'R1').y).toBeGreaterThan(360);
  expect(textRows.find(t => t.id === 'R1').x).toBeLessThan(360);
  expect(errors).toEqual([]);
});
