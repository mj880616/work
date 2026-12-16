import { test, expect } from '@playwright/test';
import { boardFixture, nbNode, nbBox, nbCenter } from './helpers/note-board-fixture.mjs';

// BOARD-공통동작(요청 3642 ③, 사용자 결정 2026-12-11 "③ 남은 공통 동작 한 묶음, 계획 그대로", standard-interactions.md B25). 이름·글은 지어낸 것.
// 칸 종류(노트 카드·상자·글자·도형·선)를 가리지 않는 한 곳: Ctrl+A 전체 고르기 · Ctrl+D 복제 · Ctrl+]·[ 순서(Shift = 맨 앞·뒤, 카드와 상자 한 순서)
// · 폰 막대 [복사][붙여넣기][복제](키보드 없는 손가락 화면). 서버에 저장(서버 흉내), 기기 저장 없음.
test.use({ hasTouch: true });
test.describe.configure({ timeout: 60000 });
const BID = 'bk121100';
// 상자 id는 서버 흉내가 새로 매기는 'T…'와 겹치지 않게 'B…'. 카드 n1은 (40,640) z 0 — 글자 L1을 그 위에 겹쳐 둔다(같은 z면 상자가 위).
const SEED = [
  { id: 'B1', board_id: BID, body: '첫 상자', x: 300, y: 380 },
  { id: 'B2', board_id: BID, body: '아래 가지', parent_id: 'B1', ord: 1, x: 0, y: 0 },
  { id: 'L1', board_id: BID, body: '카드 위 글자', x: 50, y: 650, kind: 'label', shape: 'plain', z: 0 },
  { id: 'S1', board_id: BID, body: '', x: 640, y: 380, kind: 'shape', shape: 'ellipse', w: 120, h: 80, z: 1 },
];
const LINKS = [{ id: 'P1', board_id: BID, from_x: 420, from_y: 760, to_x: 600, to_y: 760, shape: 'line', ends: 'end' }];
const posts = calls => calls.filter(c => c.method === 'POST').map(c => c.body);
const patches = calls => calls.filter(c => c.method === 'PATCH').map(c => c.body);
const card = page => page.locator('[data-note-board] [data-nb-card="n1"]');
const zi = l => l.evaluate(el => Number(getComputedStyle(el).zIndex));
const bar = page => page.locator('[data-note-board] .nb-node-bar');
// 폰 막대는 한 줄(B29)이라 넘친 단추는 [… 더 보기] 줄에 있다 — 거기 있으면 먼저 펴고 누른다.
const tapBar = async (page, sel) => {
  const b = bar(page).locator(sel);
  if (await b.getAttribute('data-nb-folded') !== null && !(await b.isVisible())) await bar(page).locator('.nb-bar-main [data-nb-bar-open="more"]').tap();
  await expect(b).toBeVisible();
  await b.tap();
};

test('PC: Ctrl+A = 카드·상자·글자·도형·선 모두 고름 → Delete 한 번에 지우고 되돌리기로 모두 돌아옴 (1280)', async ({ page }) => {
  const { errors, textRows, linkRows, rows } = await boardFixture(page, 1280, { bid: BID, seed: SEED, links: LINKS });
  await nbNode(page, '첫 상자').locator('.nb-tx').focus();
  await page.keyboard.press('Control+a');
  // 카드 1 + 보이는 상자 4(첫 상자·아래 가지·글자·도형) + 선 1
  await expect(page.locator('[data-nb-sel-count]')).toHaveText('6개 선택');
  await expect(page.locator('[data-note-board] [data-nb-line="P1"]')).toHaveClass(/nb-line-sel/);
  await expect(card(page)).toHaveClass(/nb-multi/);
  await page.keyboard.press('Delete');
  await expect(page.locator('[data-note-board] [data-nb-text]')).toHaveCount(0);
  await expect(card(page)).toHaveCount(0);
  await expect.poll(() => [textRows.length, linkRows.length]).toEqual([0, 0]);
  expect(rows).toHaveLength(1); // 노트는 그대로(보드에서 빼기만)
  await page.keyboard.press('Control+z');
  await expect(nbNode(page, '첫 상자')).toHaveCount(1);
  await expect(card(page)).toHaveCount(1);
  await expect.poll(() => linkRows.length).toBe(1);
  expect(errors).toEqual([]);
});

test('PC: Ctrl+D = 고른 것 복제(상자는 가지째·16px 옆·골라짐, 점 끝 선도), Ctrl+Z로 빠짐 (1280)', async ({ page }) => {
  const { errors, textCalls, linkCalls } = await boardFixture(page, 1280, { bid: BID, seed: SEED, links: LINKS });
  await nbNode(page, '첫 상자').locator('.nb-tx').focus(); // 초점 = 고르기(고치기 아님)
  await page.keyboard.press('Control+d');
  await expect(nbNode(page, '첫 상자')).toHaveCount(2);
  await expect(nbNode(page, '아래 가지')).toHaveCount(2);
  await expect.poll(() => posts(textCalls).length).toBe(2);
  const top = posts(textCalls).find(b => b.body === '첫 상자');
  expect([top.x, top.y, top.board_id]).toEqual([316, 396, BID]);
  await expect(page.getByText('복제했어요')).toBeVisible();
  await expect(page.locator('[data-nb-text="B1"]')).not.toHaveClass(/nb-sel/); // 복제한 것이 골라짐
  await expect(page.locator('[data-nb-texts] [data-nb-text].nb-sel')).toHaveCount(1);
  await page.keyboard.press('Control+z');
  await expect(nbNode(page, '첫 상자')).toHaveCount(1);
  // 점 끝 선 하나를 골라 Ctrl+D = 선 복제
  await page.locator('[data-note-board] [data-nb-hit="P1"]').focus(); await page.keyboard.press('Enter');
  await expect(page.locator('.nb-link-menu')).toBeVisible();
  await page.keyboard.press('Control+d');
  await expect.poll(() => posts(linkCalls).length).toBe(1);
  expect(posts(linkCalls)[0]).toMatchObject({ board_id: BID, from_x: 436, from_y: 776, to_x: 616, to_y: 776 });
  expect(errors).toEqual([]);
});

// 앞 시험의 늦은 알림(선 복제 '복제했어요')이 이 알림을 덮지 않게 따로 연다.
test('PC: 카드만 골라 Ctrl+D = 같은 노트 카드는 한 보드에 한 장 → 알림, 새 카드 없음 (1280)', async ({ page }) => {
  const { errors, rows } = await boardFixture(page, 1280, { bid: BID, seed: SEED, links: LINKS });
  await card(page).locator('.nb-open').focus();
  await page.keyboard.press('Control+d');
  await expect(page.getByText('같은 보드에는 같은 노트 카드를 한 장만 둘 수 있어요.')).toBeVisible();
  await expect(page.locator('[data-note-board] [data-nb-card]')).toHaveCount(1);
  expect(rows).toHaveLength(1);
  expect(errors).toEqual([]);
});

test('PC: Ctrl+]·Ctrl+[ 순서 — 카드와 글자가 한 순서(카드를 글자 위로·아래로), Shift = 맨 앞·뒤, 서버에 저장 (1280)', async ({ page }) => {
  const { errors, textCalls, rows } = await boardFixture(page, 1280, { bid: BID, seed: SEED, links: LINKS });
  const label = nbNode(page, '카드 위 글자');
  // 같은 z(0)면 글자가 카드 위
  expect(await zi(label)).toBeGreaterThan(await zi(card(page)));
  // 카드를 골라 Ctrl+] = 한 칸 앞 → 글자 위
  const cb = await nbBox(card(page));
  await page.mouse.click(cb.x + cb.width - 6, cb.y + cb.height - 6);
  await expect(card(page)).toHaveClass(/nb-sel/);
  await page.keyboard.press('Control+]');
  await expect.poll(async () => (await zi(card(page))) > (await zi(label))).toBe(true);
  await expect.poll(() => rows[0].metadata?.boards?.[BID]?.z).toBe(1);
  // Ctrl+Shift+] = 맨 앞(도형 z 1보다도 위)
  await page.keyboard.press('Control+Shift+BracketRight');
  await expect.poll(() => rows[0].metadata?.boards?.[BID]?.z).toBe(2);
  // 글자를 골라 Ctrl+Shift+] = 맨 앞 → 카드 위로 다시
  await label.locator('.nb-tx').focus(); // 카드 밑이라 누를 수 없음 — 키보드로 고른다
  await page.keyboard.press('Control+Shift+BracketRight');
  await expect.poll(() => patches(textCalls).some(b => b.z === 2)).toBe(true);
  await expect.poll(async () => (await zi(label)) > (await zi(card(page)))).toBe(true);
  // Ctrl+[ = 한 칸 뒤 → 카드 아래
  await page.keyboard.press('Control+[');
  await expect.poll(async () => (await zi(label)) < (await zi(card(page)))).toBe(true);
  // 되돌리기 = 다시 카드 위
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await zi(label)) > (await zi(card(page)))).toBe(true);
  // 막대 […] [뒤로] = 맨 뒤(같은 한 곳)
  await bar(page).locator('[data-nb-bar-open="more"]').click();
  await bar(page).locator('[data-nb-z="-1"]').click();
  await expect.poll(async () => (await zi(label)) < (await zi(card(page)))).toBe(true);
  await expect.poll(() => patches(textCalls).some(b => b.z === -1)).toBe(true); // 서버에 저장
  expect(errors).toEqual([]);
});

test('PC: 마우스로 고른 막대에는 [복사][붙여넣기][복제]가 없다(키로 한다) (1280)', async ({ page }) => {
  const { errors } = await boardFixture(page, 1280, { bid: BID, seed: SEED, links: LINKS });
  await nbNode(page, '첫 상자').locator('.nb-tx').click();
  await expect(bar(page)).toBeVisible();
  await expect(bar(page).locator('[data-nb-bar-copy]')).toBeHidden();
  await expect(bar(page).locator('[data-nb-bar-dup]')).toBeHidden();
  expect(errors).toEqual([]);
});

test('폰: 손가락으로 고른 막대 [복제]·[복사]→[붙여넣기] = 새 상자, 카드 막대에도 같은 단추 (390)', async ({ page }) => {
  const { errors, textCalls } = await boardFixture(page, 390, { bid: BID, seed: SEED, links: LINKS });
  await page.locator('[data-nb-fit]').tap();
  const n = nbNode(page, '첫 상자');
  await n.locator('.nb-tx').tap();
  await expect(bar(page)).toBeVisible();
  await tapBar(page, '[data-nb-bar-dup]');
  await expect(nbNode(page, '첫 상자')).toHaveCount(2);
  await expect.poll(() => posts(textCalls).filter(b => b.body === '첫 상자').length).toBe(1);
  await expect(page.getByText('복제했어요')).toBeVisible(); // 복제가 끝난 뒤(늦은 '복제했어요'가 '복사했어요'를 덮지 않게)
  // 복제한 상자가 골라진 채 [복사] → [붙여넣기]
  await tapBar(page, '[data-nb-bar-copy]');
  await expect(page.getByText(/복사했어요/)).toBeVisible();
  await tapBar(page, '[data-nb-bar-paste]');
  await expect(nbNode(page, '첫 상자')).toHaveCount(3);
  // 카드를 손가락으로 고르면 같은 막대 단추
  const c = await nbCenter(card(page));
  await page.touchscreen.tap(c.x, c.y);
  await expect(card(page)).toHaveClass(/nb-sel/);
  await expect(bar(page).locator('[data-nb-bar-copy]:not([hidden])')).toHaveCount(1);
  // 가로 넘침 없음
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  expect(errors).toEqual([]);
});

// 검증 판정 '남은 문제'(PR #4150): 폰에서 카드를 고른 막대가 한 줄(40px) → 두 줄(74px)로 커졌다. 막대 첫 줄은 늘 한 줄(B29),
// 넘치는 단추는 덜 쓰는 것부터 [… 더 보기] 줄로 — 그 줄에서 눌러도 같은 일.
const barLines = page => bar(page).evaluate(el => {
  const main = el.querySelector('.nb-bar-main'), v = [...main.children].filter(b => !b.hidden && b.offsetWidth);
  return { tops: new Set(v.map(b => b.offsetTop)).size, h: Math.round(el.getBoundingClientRect().height), inside: v.every(b => b.getBoundingClientRect().right <= el.getBoundingClientRect().right + 0.5) };
});
for (const w of [412, 390]) {
  test(`폰: 손가락으로 고른 카드·상자 막대는 한 줄(40px 이하), 넘친 단추는 [… 더 보기] 줄에서 같은 일 (${w})`, async ({ page }) => {
    const { errors } = await boardFixture(page, w, { bid: BID, seed: SEED, links: LINKS });
    await page.locator('[data-nb-fit]').tap();
    const c = await nbCenter(card(page));
    await page.touchscreen.tap(c.x, c.y);
    await expect(card(page)).toHaveClass(/nb-sel/);
    await expect(bar(page).locator('[data-nb-bar-copy]')).toHaveCount(1);
    expect(await barLines(page)).toEqual({ tops: 1, h: expect.any(Number), inside: true });
    expect((await barLines(page)).h).toBeLessThanOrEqual(40);
    // 넘친 단추는 [… 더 보기] 줄에 — 펴면 보이고, 노트 메뉴 […]·[삭제]는 첫 줄에 그대로
    const more = bar(page).locator('.nb-bar-main [data-nb-bar-open="more"]');
    await expect(more).toBeVisible();
    await expect(bar(page).locator('.nb-bar-main [data-nb-bar-note]')).toBeVisible();
    await expect(bar(page).locator('.nb-bar-main [data-nb-bar-del]')).toBeVisible();
    await more.tap();
    const row = bar(page).locator('[data-nb-bar-row="more"]');
    await expect(row).toBeVisible();
    await expect(row.locator('[data-nb-folded]').first()).toBeVisible();
    await expect(row.locator(':scope > :not([data-nb-folded]):visible')).toHaveCount(0); // 카드 [더 보기] 줄 = 접힌 단추만
    // 첫 줄·접힌 단추를 합치면 [복사][붙여넣기][복제]가 모두 있다
    for (const k of ['copy', 'paste', 'dup']) await expect(bar(page).locator(`[data-nb-bar-${k}]:visible`)).toHaveCount(1);
    // 재검증 남은 문제 ②: 카드 막대의 [더 보기]는 노트 메뉴 […]와 다른 모양([▾]) — 첫 줄에 같은 글자 단추가 둘이 아니다
    await expect(more).toHaveText('▾');
    await expect(bar(page).locator('.nb-bar-main [data-nb-bar-note]')).toHaveText('…');
    // ③: 글자 크기 [가−][가+]는 첫 줄에 그대로(한 번 더 누르지 않음)
    for (const f of ['-1', '1']) await expect(bar(page).locator(`.nb-bar-main [data-nb-font="${f}"]`)).toBeVisible();
    // 상자를 고르면 접은 단추가 제자리로 돌아와 다시 잰다 — 상자 막대도 한 줄
    await nbNode(page, '첫 상자').locator('.nb-tx').tap();
    await expect(bar(page).locator('[data-nb-bar-child]')).toHaveCount(1);
    expect((await barLines(page)).tops).toBe(1);
    expect((await barLines(page)).h).toBeLessThanOrEqual(40);
    for (const f of ['-1', '1']) await expect(bar(page).locator(`.nb-bar-main [data-nb-font="${f}"]`)).toBeVisible(); // ③ 상자도 글자 크기는 첫 줄
    await expect(bar(page).locator('.nb-bar-main [data-nb-bar-open="more"]')).toHaveText('…'); // 상자 막대는 […] 하나라 그대로
    await bar(page).locator('.nb-bar-main [data-nb-bar-open="more"]').tap();
    // ①: 펼쳐도 [복제]는 하나(첫 줄 또는 접힌 [복제]만, [더 보기] 줄의 같은 [복제]는 손가락 막대에선 빠짐)
    await expect(bar(page).locator('button:visible', { hasText: /^복제$/ })).toHaveCount(1);
    const dup = bar(page).locator('[data-nb-bar-dup]');
    await expect(dup).toBeVisible();
    await dup.tap();
    await expect(nbNode(page, '첫 상자')).toHaveCount(2);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    expect(errors).toEqual([]);
  });
}
