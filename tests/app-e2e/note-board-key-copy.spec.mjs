import { test, expect } from '@playwright/test';
import { boardFixture, nbNode, nbEditor, nbBox } from './helpers/note-board-fixture.mjs';

// BOARD-키지우기·복붙(사용자 2026-11-28, standard-interactions.md B7·B8). 이름·글은 지어낸 것.
// B7: 상자를 고른 상태(고치는 중 아님)면 초점이 어디 있든(상자 둘레를 마우스로 누름·막대 단추를 누름) Delete·Backspace = 지우기, [되돌리기].
// B8: 고른 상자(그 아래 가지째) Ctrl+C·Ctrl+X → Ctrl+V = 새 상자(글·꾸미기 같음, 골라짐), 다른 보드에도, Ctrl+Z로 되돌리기. 서버에 저장.
test.describe.configure({ timeout: 60000 });
test.use({ permissions: ['clipboard-read', 'clipboard-write'] });
const BID = 'bk112800';
const SEED = [
  { id: 'S1', board_id: BID, body: '복사할 주제', x: 300, y: 380, w: 220, h: 90, color: 3, font: 3, shape: 'rect', stroke: 2 },
  { id: 'S2', board_id: BID, body: '아래 가지', parent_id: 'S1', ord: 1, x: 0, y: 0 },
  { id: 'S4', board_id: BID, body: '남는 주제', x: 300, y: 640 },
];
const bar = page => page.locator('[data-note-board] .nb-node-bar');
const posts = calls => calls.filter(c => c.method === 'POST').map(c => c.body);
// 화면에는 저장 중 칸이 먼저 보인다 — 서버 흉내가 그 저장 요청을 받을 때까지 기다린다.
const postsAt = async (calls, n) => { await expect.poll(() => posts(calls).length).toBeGreaterThanOrEqual(n); return posts(calls); };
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
  const [root, kid] = await postsAt(textCalls, 2);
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
  const roots = (await postsAt(textCalls, 6)).filter(b => b.body === '남는 주제').map(b => [b.x, b.y]);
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
  const back = (await postsAt(textCalls, 1)).find(b => b.body === '남는 주제'), got = await nbBox(nbNode(page, '남는 주제'));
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
  expect((await postsAt(textCalls, 2)).map(b => [b.board_id, b.body])).toEqual([['bk112900', '복사할 주제'], ['bk112900', '아래 가지']]);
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

// ---- B8 넓힘(사용자 2026-11-28 21:27 "선택 가능한 모든 것이 복붙이 가능해야 해", 21:28 "노트, 사진 등을 보드에서 복붙하더라도 실제 파일이나 노트가 2개 3개 되는 건 아냐") ----
// 섞어 고른 것(글자·도형·상자·노트 카드) + 고른 칸끼리 이어진 선. 한쪽만 고른 선은 빠진다. 카드는 같은 노트를 그 보드에 한 번 더 놓을 뿐(노트 수 그대로).
const OTHER = 'bk112900';
const MIX = [
  { id: 'M1', board_id: BID, body: '글자 칸', x: 40, y: 420, kind: 'label', shape: 'plain' },
  { id: 'M2', board_id: BID, body: '', x: 40, y: 470, kind: 'shape', shape: 'rect', w: 120, h: 60, color: 2 },
  { id: 'M3', board_id: BID, body: '왼쪽 주제', x: 40, y: 570 },
  { id: 'M9', board_id: BID, body: '먼 주제', x: 420, y: 500 },
];
const MIX_LINKS = [
  { id: 'L1', board_id: BID, from_text: 'M3', to_note: 'n1', shape: 'elbow', dash: 'dashed', ends: 'both' }, // 고른 칸끼리 → 함께
  { id: 'L2', board_id: BID, from_text: 'M3', to_text: 'M9', shape: 'curve', bend_x: 0.5, bend_y: -0.3 },     // 한쪽(M9)이 밖 → 뺌
  { id: 'L3', board_id: BID, from_x: 420, from_y: 760, to_x: 600, to_y: 760, shape: 'line', ends: 'end', color: 3, width: 4 }, // 두 끝이 점(따로 고르면 복사)
];
// 왼쪽 칸(글자·도형·주제·카드)만 덮는 사각형 고르기.
async function pickLeft(page) {
  const s = await page.locator('[data-nb-scroll]').boundingBox(), card = await nbBox(page.locator('[data-note-board] [data-nb-card="n1"]')), far = await nbBox(nbNode(page, '먼 주제'));
  const label = await nbBox(nbNode(page, '글자 칸'));
  const x0 = Math.max(s.x + 4, Math.min(card.x, label.x) - 12), y0 = label.y - 12, x1 = Math.min(far.x - 20, Math.max(card.x + card.width, label.x + 200) + 8), y1 = card.y + card.height + 8;
  await page.mouse.move(x0, y0); await page.mouse.down(); await page.mouse.move(x1, y1, { steps: 10 }); await page.mouse.up();
  await expect(page.locator('[data-nb-sel-count]')).toHaveText('4개 선택');
}
const linkPosts = calls => calls.filter(c => c.method === 'POST').map(c => c.body);
const cards = page => page.locator('[data-note-board] [data-nb-card]');

test('B8 PC: 섞어 고른 것(글자·도형·주제·노트 카드) Ctrl+C → 다른 보드 Ctrl+V = 모두 + 고른 칸끼리 선, 카드는 같은 노트를 놓기만(노트 수 그대로) (1280)', async ({ page }) => {
  const { errors, textCalls, linkCalls, linkRows, rows } = await boardFixture(page, 1280, { bid: BID, seed: MIX, links: MIX_LINKS, boards: [{ id: OTHER, name: '둘째 보드' }] });
  await pickLeft(page);
  await page.keyboard.press('Control+c');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('가 노트\n글자 칸\n왼쪽 주제');
  await page.locator('[data-nbb] .nbb-chip', { hasText: '둘째 보드' }).click();
  await expect(cards(page)).toHaveCount(0);
  await page.keyboard.press('Control+v');
  await expect(nbNode(page, '글자 칸')).toHaveCount(1);
  await expect(nbNode(page, '왼쪽 주제')).toHaveCount(1);
  await expect(page.locator('[data-nb-texts] [data-nb-text][data-kind="shape"]')).toHaveCount(1);
  await expect(cards(page)).toHaveCount(1);
  expect(rows).toHaveLength(1); // 노트는 그대로 한 개
  await expect.poll(() => rows[0].metadata?.boards?.[OTHER] ?? null).not.toBe(null);
  expect(rows[0].metadata.boards[BID]).toMatchObject({ x: 40, y: 640 }); // 원래 보드 자리 그대로
  const made = await postsAt(textCalls, 3);
  expect(made.map(b => [b.board_id, b.kind ?? 'topic', b.body]).sort()).toEqual([[OTHER, 'label', '글자 칸'], [OTHER, 'shape', ''], [OTHER, 'topic', '왼쪽 주제']]);
  expect(made.find(b => b.kind === 'shape')).toMatchObject({ shape: 'rect', w: 120, h: 60, color: 2 });
  await expect.poll(() => linkPosts(linkCalls).length).toBe(1);
  await expect(page.getByText('4개를 붙였어요')).toBeVisible(); // 다 붙인 뒤
  expect(linkPosts(linkCalls)).toHaveLength(1); // 한쪽만 고른 L2·점 끝 L3은 빠짐
  const left = made.find(b => b.body === '왼쪽 주제');
  await expect.poll(() => linkRows.filter(l => l.board_id === OTHER).length).toBe(1);
  const line = linkRows.find(l => l.board_id === OTHER);
  expect(line).toMatchObject({ to_note: 'n1', shape: 'elbow', dash: 'dashed', ends: 'both' });
  expect(line.from_text).toBeTruthy(); expect(left).toBeTruthy();
  await expect(page.locator('[data-nb-sel-count]')).toHaveText('4개 선택'); // 붙인 것이 골라짐
  // 되돌리기 = 붙인 상자·선이 빠지고 카드는 이 보드에서만 빠진다(노트는 그대로)
  await page.getByRole('button', { name: '되돌리기' }).last().click();
  await expect(cards(page)).toHaveCount(0);
  await expect(nbNode(page, '왼쪽 주제')).toHaveCount(0);
  await expect.poll(() => rows[0].metadata?.boards?.[OTHER] ?? null).toBe(null);
  expect(rows).toHaveLength(1);
  expect(errors).toEqual([]);
});

test('B8 PC: 같은 보드에 붙이면 카드는 이미 있어 빼고(노트 하나에 카드 한 장), 상자·글자·도형만 비켜서 새로 (1280)', async ({ page }) => {
  const { errors, textCalls, linkCalls, rows } = await boardFixture(page, 1280, { bid: BID, seed: MIX, links: MIX_LINKS });
  await pickLeft(page);
  await page.keyboard.press('Control+c');
  await page.keyboard.press('Control+v');
  await expect(nbNode(page, '왼쪽 주제')).toHaveCount(2);
  await expect(nbNode(page, '글자 칸')).toHaveCount(2);
  await expect(page.locator('[data-nb-texts] [data-nb-text][data-kind="shape"]')).toHaveCount(2);
  await expect(cards(page)).toHaveCount(1);
  await expect(page.getByText(/같은 노트 카드 1장은 이미 이 보드에 있어/)).toBeVisible();
  expect(rows).toHaveLength(1);
  expect(linkPosts(linkCalls)).toHaveLength(0); // 카드 쪽 끝이 붙지 않았으니 그 선도 없음
  const left = (await postsAt(textCalls, 3)).find(b => b.body === '왼쪽 주제');
  expect([left.x, left.y]).toEqual([40 + 24, 570 + 24]); // 원래 자리에서 24px 비켜서
  expect(errors).toEqual([]);
});

test('B8·B7 PC: 섞어 고른 것 Ctrl+X = 상자 지우고 카드는 보드에서 빼기(노트 그대로) → Ctrl+V = 카드도 다시 (1280)', async ({ page }) => {
  const { errors, textRows, rows, linkRows } = await boardFixture(page, 1280, { bid: BID, seed: MIX, links: MIX_LINKS });
  await pickLeft(page);
  await page.keyboard.press('Control+x');
  await expect(cards(page)).toHaveCount(0);
  await expect(nbNode(page, '왼쪽 주제')).toHaveCount(0);
  await expect.poll(() => textRows.map(t => t.body).sort()).toEqual(['먼 주제']);
  await expect.poll(() => rows[0].metadata?.boards?.[BID] ?? null).toBe(null);
  expect(rows).toHaveLength(1);
  await page.keyboard.press('Control+v');
  await expect(cards(page)).toHaveCount(1);
  await expect(nbNode(page, '왼쪽 주제')).toHaveCount(1);
  await expect(nbNode(page, '글자 칸')).toHaveCount(1);
  await expect.poll(() => rows[0].metadata?.boards?.[BID] ?? null).not.toBe(null);
  await expect.poll(() => linkRows.filter(l => l.to_note === 'n1').length).toBe(1);
  expect(errors).toEqual([]);
});

test('B8 PC: 점 끝 선 하나를 골라 Ctrl+C·V = 같은 모양 선이 비켜서 새로 (1280)', async ({ page }) => {
  const { errors, linkCalls } = await boardFixture(page, 1280, { bid: BID, seed: MIX, links: MIX_LINKS });
  const hit = page.locator('[data-note-board] [data-nb-hit="L3"]');
  await hit.focus(); await page.keyboard.press('Enter'); // 선 고르기 = 선 메뉴
  await expect(page.locator('.nb-link-menu')).toBeVisible();
  await page.keyboard.press('Control+c');
  await page.locator('[data-nb-scroll]').focus().catch(() => {});
  await page.keyboard.press('Control+v');
  await expect.poll(() => linkPosts(linkCalls).length).toBe(1);
  expect(linkPosts(linkCalls)[0]).toMatchObject({ board_id: BID, from_x: 444, from_y: 784, to_x: 624, to_y: 784, shape: 'line', ends: 'end', color: 3, width: 4 });
  expect(errors).toEqual([]);
});

test('B7 PC: 카드 하나·선 하나를 고른 채 Delete = 보드에서 빼기·선 지우기(노트 그대로) (1280)', async ({ page }) => {
  const { errors, rows, linkRows } = await boardFixture(page, 1280, { bid: BID, seed: MIX, links: MIX_LINKS });
  await page.locator('[data-note-board] [data-nb-card="n1"] .nb-open').focus();
  await page.keyboard.press('Delete');
  await expect(cards(page)).toHaveCount(0);
  await expect.poll(() => rows[0].metadata?.boards?.[BID] ?? null).toBe(null);
  expect(rows).toHaveLength(1);
  await page.locator('[data-note-board] [data-nb-hit="L3"]').focus(); await page.keyboard.press('Enter');
  await expect(page.locator('.nb-link-menu')).toBeVisible();
  await page.keyboard.press('Delete');
  await expect.poll(() => linkRows.some(l => l.id === 'L3')).toBe(false);
  expect(errors).toEqual([]);
});
