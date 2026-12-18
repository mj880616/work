import { test, expect } from '@playwright/test';
import { boardFixture, nbNode, nbEditor, nbBox, nbCenter, nbBlank, SB } from './helpers/note-board-fixture.mjs';
import { chooseBasketKind } from './helpers/basket-kind.mjs';

// BOARD-화면이동·다시실행(사용자 2026-11-28, standard-interactions.md B11·B12). 이름·글은 지어낸 것.
// B11 화면 옮기기(PC): 빈 곳 왼쪽 끌기 = 사각형 고르기(그대로), 가운데 단추 끌기 = 판 이동(그대로), Ctrl+빈 곳 왼쪽 끌기 = 판 이동(손 모양),
//     더하기는 Shift+끌기만, Shift+휠 = 좌우, 휠 = 위아래. 폰 손가락 끌기 = 판 이동 그대로.
// B12 다시 실행: Ctrl+Y(보조 Ctrl+Shift+Z) = 방금 되돌린 일을 다시(서버에도), 새 일을 하면 다시 실행 없음, 되돌린 알림에 [다시 실행].
test.describe.configure({ timeout: 60000 });
test.use({ permissions: ['clipboard-read', 'clipboard-write'], hasTouch: true, trace: 'retain-on-failure' }); // 실패하면 CI 아티팩트(test-results)에 trace가 남는다(main 간헐 실패 #3537 근거 확보).
// 글 상자 저장(PATCH) 요청이 앱에서 나간 시각·내용 기록. 실패하면 첨부해 어떤 요청이 안 나갔는지 보게 한다.
function recordPatches(page) {
  const t0 = Date.now(), patches = [];
  page.on('request', r => { if (r.method() === 'PATCH' && r.url().startsWith(SB + '/rest/v1/app_note_board_texts')) patches.push({ ms: Date.now() - t0, id: new URL(r.url()).searchParams.get('id'), body: r.postDataJSON() }); });
  return patches;
}
const attachPatches = (patches, info) => info.attach('patch-timeline', { body: JSON.stringify(patches, null, 1), contentType: 'application/json' });
const BID = 'bk112801';
const SEED = [
  { id: 'P1', board_id: BID, body: '첫 상자', x: 300, y: 380 },
  { id: 'P2', board_id: BID, body: '둘째 상자', x: 300, y: 520 },
];
const viewOf = page => page.locator('[data-nb-board]').evaluate(el => { const m = /translate\(([-\d.]+)px,\s*([-\d.]+)px\)/.exec(el.style.transform); return { x: Number(m[1]), y: Number(m[2]) }; });
const selCount = page => page.locator('[data-nb-sel-count]');
const panning = page => page.locator('[data-note-board]').evaluate(el => el.classList.contains('nb-panning'));
const rowBy = (rows, body) => rows.find(t => t.body === body);
async function reopen(page) {
  await page.reload();
  await expect(page.locator('#appView')).toHaveClass(/kptu-ui-ready/, { timeout: 20000 });
  await page.waitForFunction(() => window.KPTURouter?.go);
  await page.evaluate(() => window.KPTURouter.go('basket'));
  await chooseBasketKind(page, 'note');
  await page.locator('[data-read-bar-item="board"]:visible').click();
  await expect(page.locator('[data-note-board] [data-nb-card]')).toHaveCount(1);
}

test('B11 PC: Ctrl+빈 곳 끌기 = 판 이동(손 모양, 사각형·고르기 없음), 가운데 단추 그대로, 빈 곳 끌기 = 사각형 (1280)', async ({ page }) => {
  const { errors, textCalls } = await boardFixture(page, 1280, { bid: BID, seed: SEED });
  const blank = await nbBlank(page);
  // Ctrl+빈 곳 왼쪽 끌기 → 판이 손을 따라 옮겨지고, 끄는 동안 손 모양(nb-panning), 사각형·고른 것 없음.
  let v0 = await viewOf(page);
  await page.mouse.move(blank.x, blank.y);
  await page.keyboard.down('Control'); await page.mouse.down();
  await page.mouse.move(blank.x - 120, blank.y - 80, { steps: 8 });
  expect(await panning(page)).toBe(true);
  expect(await page.locator('[data-note-board]').evaluate(el => getComputedStyle(el.querySelector('[data-nb-scroll]')).cursor)).toBe('grabbing');
  await expect(page.locator('.marquee-box, [data-marquee]')).toHaveCount(0);
  await page.mouse.up(); await page.keyboard.up('Control');
  let v1 = await viewOf(page);
  expect(Math.round(v1.x - v0.x)).toBe(-120); expect(Math.round(v1.y - v0.y)).toBe(-80);
  await expect(selCount(page)).toBeHidden();
  expect(await page.locator('[data-nb-text].nb-sel, [data-nb-card].nb-sel, [data-nb-text].nb-multi, [data-nb-card].nb-multi').count()).toBe(0);
  expect(textCalls.filter(c => c.method !== 'GET')).toHaveLength(0); // 판 이동은 아무것도 저장하지 않는다
  // 가운데 단추 끌기 그대로.
  const b2 = await nbBlank(page); v0 = await viewOf(page);
  await page.mouse.move(b2.x, b2.y); await page.mouse.down({ button: 'middle' });
  await page.mouse.move(b2.x + 60, b2.y + 40, { steps: 6 }); await page.mouse.up({ button: 'middle' });
  v1 = await viewOf(page);
  expect(Math.round(v1.x - v0.x)).toBe(60); expect(Math.round(v1.y - v0.y)).toBe(40);
  // 빈 곳 왼쪽 끌기(키 없음) = 사각형 고르기 그대로, 판은 그대로.
  const a = await nbBox(nbNode(page, '첫 상자')), b = await nbBox(nbNode(page, '둘째 상자'));
  v0 = await viewOf(page);
  await page.mouse.move(Math.min(a.x, b.x) - 20, Math.min(a.y, b.y) - 20); await page.mouse.down();
  await page.mouse.move(Math.max(a.x + a.width, b.x + b.width) + 6, Math.max(a.y + a.height, b.y + b.height) + 6, { steps: 8 }); await page.mouse.up();
  await expect(selCount(page)).toHaveText('2개 선택');
  expect(await viewOf(page)).toEqual(v0);
  expect(errors).toEqual([]);
});

test('B11 PC: 더하기는 Shift+끌기 하나 — Ctrl+끌기는 더하지 않고 판만 옮김 (1280)', async ({ page }) => {
  const { errors } = await boardFixture(page, 1280, { bid: BID, seed: SEED });
  await nbNode(page, '첫 상자').locator('.nb-tx').click();
  await expect(nbNode(page, '첫 상자')).toHaveClass(/nb-sel/);
  const around = async (text, mods) => {
    const b = await nbBox(nbNode(page, text));
    for (const m of mods) await page.keyboard.down(m);
    await page.mouse.move(b.x + b.width + 60, b.y + b.height + 50); await page.mouse.down(); // 오른쪽 아래 빈 곳에서 시작(위 상자·막대에서 먼 곳)
    await page.mouse.move(b.x - 6, b.y - 6, { steps: 8 }); await page.mouse.up();
    for (const m of mods) await page.keyboard.up(m);
  };
  // Ctrl+빈 곳에서 시작한 끌기 = 판 이동 — 고른 것 그대로(더하기 없음).
  const v0 = await viewOf(page);
  await around('둘째 상자', ['Control']);
  expect(await viewOf(page)).not.toEqual(v0);
  await expect(selCount(page)).toBeHidden();
  await expect(nbNode(page, '첫 상자')).toHaveClass(/nb-sel/); // 판만 옮겨졌고 고른 것은 그대로
  // Shift+끌기 = 앞서 고른 것에 더하기.
  await around('둘째 상자', ['Shift']);
  await expect(selCount(page)).toHaveText('2개 선택');
  expect(errors).toEqual([]);
});

test('B11 PC: Shift+휠 = 좌우, 휠 = 위아래 (1280)', async ({ page }) => {
  const { errors } = await boardFixture(page, 1280, { bid: BID, seed: SEED });
  const blank = await nbBlank(page);
  await page.mouse.move(blank.x, blank.y);
  let v0 = await viewOf(page);
  await page.mouse.wheel(0, 100);
  await expect.poll(async () => (await viewOf(page)).y).toBe(v0.y - 100);
  expect((await viewOf(page)).x).toBe(v0.x);
  v0 = await viewOf(page);
  await page.keyboard.down('Shift'); await page.mouse.wheel(0, 100); await page.keyboard.up('Shift');
  await expect.poll(async () => (await viewOf(page)).x).toBe(v0.x - 100);
  expect((await viewOf(page)).y).toBe(v0.y);
  // 트랙패드 가로 밀기(deltaX) = 좌우.
  v0 = await viewOf(page);
  await page.mouse.wheel(80, 0);
  await expect.poll(async () => (await viewOf(page)).x).toBe(v0.x - 80);
  expect(errors).toEqual([]);
});

test('B11 폰 412: 빈 곳 손가락 끌기 = 판 이동 그대로', async ({ page }) => {
  const { errors } = await boardFixture(page, 412, { bid: BID, seed: SEED });
  const cdp = await page.context().newCDPSession(page);
  const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, i) => ({ x: p.x, y: p.y, id: i })) });
  const blank = await nbBlank(page), v0 = await viewOf(page);
  await touch('touchStart', [blank]);
  for (let i = 1; i <= 8; i++) await touch('touchMove', [{ x: blank.x - i * 8, y: blank.y - i * 5 }]);
  await touch('touchEnd', []);
  const v1 = await viewOf(page);
  expect(Math.round(v1.x - v0.x)).toBe(-64); expect(Math.round(v1.y - v0.y)).toBe(-40);
  expect(errors).toEqual([]);
});

test('B12 PC: 새 상자 잇기 → Ctrl+Z → Ctrl+Y 다시 생김(새로고침 뒤에도), Ctrl+Shift+Z도 같음, 알림 [다시 실행] (1280)', async ({ page }) => {
  const { errors, textRows, linkRows } = await boardFixture(page, 1280, { bid: BID, seed: SEED });
  const start = nbNode(page, '첫 상자');
  await start.hover();
  const h = await nbCenter(start.locator('[data-nb-handle="bottom"]'));
  await page.mouse.move(h.x, h.y); await page.mouse.down();
  await page.mouse.move(h.x, h.y + 90, { steps: 4 });
  await page.mouse.move(h.x, h.y + 180, { steps: 6 }); await page.mouse.up();
  await expect(nbEditor(page)).toBeFocused();
  await page.keyboard.type('이은 상자'); await page.keyboard.press('Enter');
  await expect(nbNode(page, '이은 상자')).toHaveCount(1);
  await expect.poll(() => linkRows.length).toBe(1);
  const lines = page.locator('[data-nb-lines] [data-nb-line]');
  // Ctrl+Z → 상자·선 사라짐, 알림에 [다시 실행].
  await page.keyboard.press('Control+z');
  await expect(nbNode(page, '이은 상자')).toHaveCount(0);
  await expect.poll(() => [textRows.length, linkRows.length]).toEqual([2, 0]);
  await expect(page.locator('.kptu-notice-action', { hasText: '다시 실행' })).toBeVisible();
  // Ctrl+Y → 상자·선이 다시(서버에도).
  await page.keyboard.press('Control+y');
  await expect(nbNode(page, '이은 상자')).toHaveCount(1);
  await expect(lines).toHaveCount(1);
  await expect.poll(() => [!!rowBy(textRows, '이은 상자'), linkRows.length]).toEqual([true, 1]);
  expect(linkRows[0]).toMatchObject({ from_text: 'P1', to_text: rowBy(textRows, '이은 상자').id });
  // 다시 한 것도 또 되돌리고(Ctrl+Z), Ctrl+Shift+Z로 다시.
  await page.keyboard.press('Control+z');
  await expect(nbNode(page, '이은 상자')).toHaveCount(0);
  await expect.poll(() => linkRows.length).toBe(0);
  await page.keyboard.press('Control+Shift+z');
  await expect(nbNode(page, '이은 상자')).toHaveCount(1);
  await expect.poll(() => linkRows.length).toBe(1);
  // 새로고침 뒤에도 그대로.
  await reopen(page);
  await expect(nbNode(page, '이은 상자')).toHaveCount(1);
  await expect(page.locator('[data-nb-lines] [data-nb-line]')).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('B12 PC: 알림 [다시 실행] 단추 = Ctrl+Y, 새 일을 하면 다시 실행 없음 (1280)', async ({ page }) => {
  const { errors, textRows } = await boardFixture(page, 1280, { bid: BID, seed: SEED });
  await nbNode(page, '첫 상자').locator('.nb-tx').click();
  await page.keyboard.press('Delete');
  await expect(nbNode(page, '첫 상자')).toHaveCount(0);
  await page.keyboard.press('Control+z');
  await expect(nbNode(page, '첫 상자')).toHaveCount(1);
  const again = page.locator('.kptu-notice-action', { hasText: '다시 실행' });
  await expect(again).toBeVisible();
  await again.click();
  await expect(nbNode(page, '첫 상자')).toHaveCount(0);
  await expect.poll(() => textRows.map(t => t.body)).toEqual(['둘째 상자']);
  // 되돌린 뒤 새 일(둘째 상자 지우기) → Ctrl+Y는 아무것도 하지 않는다.
  await page.keyboard.press('Control+z');
  await expect(nbNode(page, '첫 상자')).toHaveCount(1);
  await nbNode(page, '둘째 상자').locator('.nb-tx').click();
  await page.keyboard.press('Delete');
  await expect(nbNode(page, '둘째 상자')).toHaveCount(0);
  await page.keyboard.press('Control+y');
  await page.waitForTimeout(300);
  await expect(nbNode(page, '첫 상자')).toHaveCount(1);
  await expect.poll(() => textRows.map(t => t.body)).toEqual(['첫 상자']);
  expect(errors).toEqual([]);
});

// 고침 → 되돌리기 → 다시 하기를 서버 답이 오기 전에 이어 해도, 다시 하기 저장 요청이 앞의 같은 요청에 합쳐지지 않고 따로 나가 서버에 마지막 모습이 남는다.
// (runtime-client api의 같은 요청 합치기 때문에 다시 하기가 서버에 안 가던 문제: B12 간헐 실패 #3537의 원인.)
test('B12 PC: 저장 답이 늦어도 Ctrl+Z → Ctrl+Y 저장 요청이 따로 나가 서버에 다시 한 모습이 남는다 (1280)', async ({ page }, info) => {
  const { errors, textRows } = await boardFixture(page, 1280, { bid: BID, seed: SEED });
  const patches = recordPatches(page);
  // 서버 답을 쥐고 있다가 아래에서 놓는다(요청이 나간 채 답을 기다리는 시간을 시험이 정한다 — 시간 맞추기 아님).
  let release; const held = new Promise(z => { release = z; });
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_note_board_texts', async r => { if (r.request().method() === 'PATCH') await held; await r.fallback(); });
  try {
    const n = nbNode(page, '둘째 상자'), c = await nbCenter(n);
    await page.mouse.move(c.x, c.y); await page.mouse.down();
    await page.mouse.move(c.x + 20, c.y + 30, { steps: 6 }); await page.mouse.move(c.x + 60, c.y + 90, { steps: 10 }); await page.mouse.up();
    await expect.poll(() => patches.length, { message: '옮기기 저장 요청이 나감' }).toBe(1);
    await page.keyboard.press('Control+z');
    await expect.poll(() => patches.length, { message: '되돌리기 저장 요청이 나감' }).toBe(2);
    await page.keyboard.press('Control+y');
    await expect.poll(() => patches.length, { message: '다시 하기 저장 요청이 앞 요청에 합쳐지지 않고 따로 나감' }).toBe(3);
    release();
    expect(patches[1].body).toEqual({ x: 300, y: 520 });
    expect(patches[2].body).toEqual(patches[0].body);
    await expect.poll(() => [rowBy(textRows, '둘째 상자').x, rowBy(textRows, '둘째 상자').y], { message: '서버 흉내 표에 다시 한 자리가 남음' }).toEqual([patches[0].body.x, patches[0].body.y]);
    expect(errors).toEqual([]);
  } finally { await attachPatches(patches, info); }
});

test('B12 PC: 옮기기·글 고치기·붙여넣기도 Ctrl+Z → Ctrl+Y (1280)', async ({ page }, info) => {
  const { errors, textRows } = await boardFixture(page, 1280, { bid: BID, seed: SEED });
  const patches = recordPatches(page);
  try {
  // 옮기기.
  const n = nbNode(page, '둘째 상자'), c = await nbCenter(n), x0 = rowBy(textRows, '둘째 상자').x;
  await page.mouse.move(c.x, c.y); await page.mouse.down();
  await page.mouse.move(c.x + 20, c.y + 30, { steps: 6 }); await page.mouse.move(c.x + 60, c.y + 90, { steps: 10 }); await page.mouse.up();
  await expect.poll(() => rowBy(textRows, '둘째 상자').x).not.toBe(x0);
  const moved = { x: rowBy(textRows, '둘째 상자').x, y: rowBy(textRows, '둘째 상자').y };
  await page.keyboard.press('Control+z');
  await expect.poll(() => [rowBy(textRows, '둘째 상자').x, rowBy(textRows, '둘째 상자').y]).toEqual([300, 520]);
  await page.keyboard.press('Control+y');
  await expect.poll(() => [rowBy(textRows, '둘째 상자').x, rowBy(textRows, '둘째 상자').y]).toEqual([moved.x, moved.y]);
  // 글 고치기.
  await nbNode(page, '첫 상자').locator('.nb-tx').click();
  await page.keyboard.press('F2');
  await expect(nbEditor(page)).toBeFocused();
  await page.keyboard.press('End'); await page.keyboard.type(' 고침'); await page.keyboard.press('Enter');
  await expect(nbNode(page, '첫 상자 고침')).toHaveCount(1);
  await expect.poll(() => textRows.some(t => t.body === '첫 상자 고침')).toBe(true);
  await page.keyboard.press('Control+z');
  await expect(nbNode(page, '첫 상자')).toHaveCount(1);
  await expect.poll(() => textRows.some(t => t.body === '첫 상자')).toBe(true);
  await page.keyboard.press('Control+y');
  await expect(nbNode(page, '첫 상자 고침')).toHaveCount(1);
  await expect.poll(() => textRows.some(t => t.body === '첫 상자 고침')).toBe(true);
  // 붙여넣기(고른 상자 Ctrl+C → Ctrl+V).
  await nbNode(page, '둘째 상자').locator('.nb-tx').click();
  await page.keyboard.press('Control+c'); await page.keyboard.press('Control+v');
  await expect(nbNode(page, '둘째 상자')).toHaveCount(2);
  await expect.poll(() => textRows.filter(t => t.body === '둘째 상자').length).toBe(2);
  await page.keyboard.press('Control+z');
  await expect(nbNode(page, '둘째 상자')).toHaveCount(1);
  await expect.poll(() => textRows.filter(t => t.body === '둘째 상자').length).toBe(1);
  await page.keyboard.press('Control+y');
  await expect(nbNode(page, '둘째 상자')).toHaveCount(2);
  await expect.poll(() => textRows.filter(t => t.body === '둘째 상자').length).toBe(2);
  expect(errors).toEqual([]);
  } finally { await attachPatches(patches, info); }
});

test('B12 PC: 글 쓰는 중 Ctrl+Y는 글자 칸 몫(보드 다시 실행 안 함) (1280)', async ({ page }) => {
  const { errors, textRows } = await boardFixture(page, 1280, { bid: BID, seed: SEED });
  await nbNode(page, '첫 상자').locator('.nb-tx').click();
  await page.keyboard.press('Delete');
  await page.keyboard.press('Control+z');
  await expect(nbNode(page, '첫 상자')).toHaveCount(1);
  await nbNode(page, '둘째 상자').locator('.nb-tx').click();
  await page.keyboard.press('F2');
  await expect(nbEditor(page)).toBeFocused();
  await page.keyboard.press('Control+y');
  await page.waitForTimeout(300);
  await expect(nbNode(page, '첫 상자')).toHaveCount(1);
  expect(textRows.some(t => t.body === '첫 상자')).toBe(true);
  expect(errors).toEqual([]);
});
