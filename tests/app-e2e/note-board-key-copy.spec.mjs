import { test, expect } from '@playwright/test';
import { boardFixture, nbNode, nbEditor, nbBox } from './helpers/note-board-fixture.mjs';

// BOARD-키지우기·복붙(사용자 2026-11-28, standard-interactions.md B7·B8). 이름·글은 지어낸 것.
// B7: 상자를 고른 상태(고치는 중 아님)면 초점이 어디 있든(상자 둘레를 마우스로 누름·막대 단추를 누름) Delete·Backspace = 지우기, [되돌리기].
// B8: 고른 상자(그 아래 가지째) Ctrl+C·Ctrl+X → Ctrl+V = 새 상자(글·꾸미기 같음, 골라짐), 다른 보드에도, Ctrl+Z로 되돌리기. 서버에 저장.
test.describe.configure({ timeout: 60000 });
const BID = 'bk112800';
const SEED = [
  { id: 'S1', board_id: BID, body: '복사할 주제', x: 300, y: 380, w: 220, h: 90, color: 3, font: 3, shape: 'rect', stroke: 2 },
  { id: 'S2', board_id: BID, body: '아래 가지', parent_id: 'S1', ord: 1, x: 0, y: 0 },
  { id: 'S4', board_id: BID, body: '남는 주제', x: 300, y: 640 },
];
const bar = page => page.locator('[data-note-board] .nb-node-bar');
const posts = calls => calls.filter(c => c.method === 'POST').map(c => c.body);
// PC 마우스 빈 곳 끌기 = 사각형 고르기(닿은 것을 고름).
async function marquee(page, els, n) {
  const bs = []; for (const el of els) bs.push(await nbBox(el));
  const x0 = Math.min(...bs.map(b => b.x)) - 16, y0 = Math.min(...bs.map(b => b.y)) - 16, x1 = Math.max(...bs.map(b => b.x + b.width)) + 4, y1 = Math.max(...bs.map(b => b.y + b.height)) + 4;
  await page.mouse.move(x0, y0); await page.mouse.down(); await page.mouse.move(x1, y1, { steps: 8 }); await page.mouse.up();
  await expect(page.locator('[data-nb-sel-count]')).toHaveText(`${n}개 선택`);
}
// 판 빈 곳(카드·상자·도구 줄에서 먼 곳) 화면 좌표 — note-board-paste-photo.spec.mjs와 같은 찾기.
const blankAt = (page, fx, fy) => page.locator('[data-nb-scroll]').evaluate((el, { fx, fy }) => {
  const r = el.getBoundingClientRect(), x0 = r.left + r.width * fx, y0 = r.top + r.height * fy;
  for (let d = 0; d < 200; d += 10) for (const [dx, dy] of [[d, 0], [-d, 0], [0, d], [0, -d]]) {
    const x = x0 + dx, y = y0 + dy, hit = document.elementFromPoint(x, y);
    if (!hit || !el.contains(hit) || hit.closest('[data-nb-card],[data-nb-text],.nb-tools,[data-nb-hit],.nb-node-bar,.nb-selbar')) continue;
    const near = [...el.querySelectorAll('[data-nb-card],[data-nb-text]')].some(n => { const b = n.getBoundingClientRect(); return x > b.left - 40 && x < b.right + 40 && y > b.top - 40 && y < b.bottom + 40; });
    if (!near) return { x, y };
  }
  return null;
}, { fx, fy });

for (const key of ['Delete', 'Backspace']) {
  test(`B7 PC: 상자 둘레를 눌러 고른 채(막대 떠 있음) ${key} = 지움, [되돌리기] (1280)`, async ({ page }) => {
    const { errors, textRows } = await boardFixture(page, 1280, { bid: BID, seed: SEED });
    const n = nbNode(page, '복사할 주제'), b = await nbBox(n);
    await page.mouse.click(b.x + 8, b.y + b.height - 8); // 글(.nb-tx) 밖, 상자 안쪽 둘레 — 초점은 상자에 가지 않는다
    await expect(n).toHaveClass(/nb-sel/);
    await expect(bar(page)).toBeVisible();
    await page.keyboard.press(key);
    await expect(n).toHaveCount(0);
    await expect(nbNode(page, '아래 가지')).toHaveCount(0);
    await expect.poll(() => textRows.map(t => t.body).sort()).toEqual(['남는 주제']);
    await expect(page.locator('.kptu-ask')).toHaveCount(0);
    await page.getByRole('button', { name: '되돌리기' }).click();
    await expect(nbNode(page, '복사할 주제')).toHaveCount(1);
    await expect(nbNode(page, '아래 가지')).toHaveCount(1);
    expect(errors).toEqual([]);
  });
  test(`B7 PC: 막대 단추(가+)를 누른 뒤에도 ${key} = 고른 상자 지움 (1280)`, async ({ page }) => {
    const { errors, textRows } = await boardFixture(page, 1280, { bid: BID, seed: SEED });
    await nbNode(page, '남는 주제').locator('.nb-tx').click();
    await bar(page).locator('[data-nb-font="1"]').click();
    await expect(bar(page)).toBeVisible();
    await page.keyboard.press(key);
    await expect(nbNode(page, '남는 주제')).toHaveCount(0);
    await expect.poll(() => textRows.some(t => t.body === '남는 주제')).toBe(false);
    expect(errors).toEqual([]);
  });
}

test('B7 PC: 고치는 중 Delete·Backspace는 글자만(상자 그대로) (1280)', async ({ page }) => {
  const { errors, textCalls } = await boardFixture(page, 1280, { bid: BID, seed: SEED });
  await nbNode(page, '남는 주제').locator('.nb-tx').click();
  await page.keyboard.press('F2');
  await expect(nbEditor(page)).toBeFocused();
  await page.keyboard.press('Backspace'); await page.keyboard.press('Home'); await page.keyboard.press('Delete');
  await page.keyboard.press('Enter');
  await expect(nbNode(page, '는 주')).toHaveCount(1);
  expect(textCalls.filter(c => c.method === 'DELETE')).toHaveLength(0);
  expect(errors).toEqual([]);
});

test('B8 PC: 상자 Ctrl+C → Ctrl+V = 아래 가지째 새 상자(글·꾸미기 같음, 24px 비켜서, 골라짐), Ctrl+Z로 빠짐 (1280)', async ({ page }) => {
  const { errors, textRows, textCalls } = await boardFixture(page, 1280, { bid: BID, seed: SEED });
  await nbNode(page, '복사할 주제').locator('.nb-tx').click();
  await page.keyboard.press('Control+c');
  await page.keyboard.press('Control+v');
  await expect(nbNode(page, '복사할 주제')).toHaveCount(2);
  await expect(nbNode(page, '아래 가지')).toHaveCount(2);
  const [root, kid] = posts(textCalls);
  expect(root).toMatchObject({ board_id: BID, body: '복사할 주제', parent_id: null, x: 324, y: 404, color: 3, font: 3, shape: 'rect', stroke: 2, w: 220, h: 90 });
  const made = textRows.find(t => t.body === '복사할 주제' && t.id !== 'S1');
  expect(kid).toMatchObject({ board_id: BID, body: '아래 가지', parent_id: made.id });
  await expect(page.locator(`[data-nb-text="${made.id}"]`)).toHaveClass(/nb-sel/);
  await expect(page.locator('[data-nb-text="S1"]')).not.toHaveClass(/nb-sel/);
  await page.locator('[data-nb-scroll]').focus().catch(() => {});
  await page.keyboard.press('Control+z');
  await expect(nbNode(page, '복사할 주제')).toHaveCount(1);
  await expect(nbNode(page, '아래 가지')).toHaveCount(1);
  await expect.poll(() => textRows.map(t => t.id).sort()).toEqual(['S1', 'S2', 'S4']);
  expect(errors).toEqual([]);
});

test('B8 PC: 여러 개 고르고 Ctrl+C·V = 모두, 또 붙이면 또 비켜서 (1280)', async ({ page }) => {
  const { errors, textCalls } = await boardFixture(page, 1280, { bid: BID, seed: SEED });
  await marquee(page, [nbNode(page, '복사할 주제'), nbNode(page, '남는 주제')], 2);
  await page.keyboard.press('Control+c');
  await page.keyboard.press('Control+v');
  await expect(nbNode(page, '남는 주제')).toHaveCount(2);
  await expect(nbNode(page, '아래 가지')).toHaveCount(2);
  await expect(page.locator('[data-nb-sel-count]')).toHaveText('2개 선택');
  await page.keyboard.press('Control+v');
  await expect(nbNode(page, '남는 주제')).toHaveCount(3);
  const roots = posts(textCalls).filter(b => b.body === '남는 주제').map(b => [b.x, b.y]);
  expect(roots).toEqual([[324, 664], [348, 688]]);
  expect(errors).toEqual([]);
});

test('B8 PC: Ctrl+X = 복사 + 지우기, 빈 곳을 누르고 Ctrl+V = 그 자리에 (1280)', async ({ page }) => {
  const { errors, textRows, textCalls } = await boardFixture(page, 1280, { bid: BID, seed: SEED });
  await nbNode(page, '남는 주제').locator('.nb-tx').click();
  await page.keyboard.press('Control+x');
  await expect(nbNode(page, '남는 주제')).toHaveCount(0);
  await expect.poll(() => textRows.some(t => t.body === '남는 주제')).toBe(false);
  const p = await blankAt(page, 0.75, 0.3);
  expect(p).toBeTruthy();
  await page.mouse.click(p.x, p.y);
  await page.keyboard.press('Control+v');
  await expect(nbNode(page, '남는 주제')).toHaveCount(1);
  const back = posts(textCalls).find(b => b.body === '남는 주제'), got = await nbBox(nbNode(page, '남는 주제'));
  expect(back.x).not.toBe(324); // 원래 자리에서 비켜 선 것이 아니라 누른 자리
  expect(Math.abs(got.x - p.x)).toBeLessThanOrEqual(4);
  expect(Math.abs(got.y - p.y)).toBeLessThanOrEqual(4);
  expect(errors).toEqual([]);
});

test('B8 PC: 다른 보드에 붙이기 = 그 보드에 새 상자 (1280)', async ({ page }) => {
  const { errors, textCalls } = await boardFixture(page, 1280, { bid: BID, seed: SEED, boards: [{ id: 'bk112900', name: '둘째 보드' }] });
  await nbNode(page, '복사할 주제').locator('.nb-tx').click();
  await page.keyboard.press('Control+c');
  await page.locator('[data-nbb] .nbb-chip', { hasText: '둘째 보드' }).click();
  await expect(page.locator('[data-nbb] .nbb-chip', { hasText: '둘째 보드' })).toHaveAttribute('aria-pressed', 'true');
  await expect(nbNode(page, '복사할 주제')).toHaveCount(0);
  await page.keyboard.press('Control+v');
  await expect(nbNode(page, '복사할 주제')).toHaveCount(1);
  await expect(nbNode(page, '아래 가지')).toHaveCount(1);
  expect(posts(textCalls).map(b => [b.board_id, b.body])).toEqual([['bk112900', '복사할 주제'], ['bk112900', '아래 가지']]);
  expect(errors).toEqual([]);
});

test('B8 PC: 고치는 중 Ctrl+V는 입력칸에 글자만(새 상자 없음) (1280)', async ({ page }) => {
  const { errors, textCalls } = await boardFixture(page, 1280, { bid: BID, seed: SEED });
  await nbNode(page, '남는 주제').locator('.nb-tx').click();
  await page.keyboard.press('Control+c');
  await page.keyboard.press('F2');
  await expect(nbEditor(page)).toBeFocused();
  await page.keyboard.press('End');
  await page.keyboard.press('Control+v');
  await expect(nbEditor(page)).toHaveValue('남는 주제남는 주제');
  expect(posts(textCalls)).toHaveLength(0);
  expect(errors).toEqual([]);
});
