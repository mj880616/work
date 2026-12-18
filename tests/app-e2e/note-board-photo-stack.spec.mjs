import { test, expect } from '@playwright/test';
import { openHome } from './helpers/home-entry.mjs';
import { chooseBasketKind } from './helpers/basket-kind.mjs';
import { installViewPrefsServer } from './helpers/view-prefs-server.mjs';
import { deflateSync, crc32 } from 'node:zlib';

// BOARD-사진붙이기 ①(요청 #3673, 사용자 2026-12-11 결정 '추천대로' — docs/design/approved/board-photo-stack-crop.html ①A):
// 보드 사진 카드를 다른 사진 카드의 위·아래 가장자리(높이 1/4)에 놓으면 보라 가로선이 보이고, 놓으면 같은 폭으로 붙어 한 묶음이 된다.
// - 묶음 안 사진을 끌면 묶음째 옮긴다(B24: 한 번 누름 = 묶음 전체 고르기). 두 번 눌러 그 사진 한 장만 고른 뒤 끌면 그 한 장만 묶음에서 빠진다(막대 [묶음에서 빼기]도).
// - 가운데에 놓으면 지금처럼 자리 바꾸기(B18 — note-board-swap.spec.mjs). 저장은 서버(카드 자리 = 노트 metadata), Ctrl+Z 한 번·Ctrl+Y.
// 이름·사진은 지어낸 것.
test.use({ hasTouch: true });
test.describe.configure({ timeout: 60000 });
const SB = 'https://xmlkxfjeagycwttklxjw.supabase.co';
const BID = 'bstack01';
// 지어낸 사진(가로 400 × 세로 200, 왼쪽 반 · 오른쪽 반 색이 다름) — 자르기 창이 실제 크기로 읽는다.
function makePng(w, h) {
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td) >>> 0); return Buffer.concat([len, td, crc]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = y * (w * 3 + 1) + 1 + x * 3; raw[o] = x < w / 2 ? 120 : 200; raw[o + 1] = 160; raw[o + 2] = x < w / 2 ? 200 : 90; }
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const PNG = makePng(400, 200);

async function fixture(page, width, { stacked = false } = {}) {
  await page.setViewportSize({ width, height: 860 });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await installViewPrefsServer(page, { note_boards: [{ id: BID, name: '사진 묶음 보드' }], note_board: BID });
  await openHome(page);
  const photo = (id, title, place) => ({ id, workspace_id: 'w', kind: 'note', title, raw_text: '', occurred_at: '2026-10-10T01:00:00Z', created_at: '2026-10-10T01:00:00Z', updated_at: '2026-10-10T01:00:00Z', archived_at: null, ai_export_allowed: true,
    attachments: [{ drive_file_id: `f-${id}`, file_name: `${id}.png`, mime_type: 'image/png', size_bytes: 3 }], metadata: { boards: { [BID]: place } } });
  const rows = [
    photo('p1', '가 사진', { x: 60, y: 140, r: 0, z: 0, w: 200, h: 100, ...(stacked ? { stack: 'sfake001' } : {}) }),
    photo('p2', '나 사진', stacked ? { x: 60, y: 240, r: 0, z: 1, w: 200, h: 160, stack: 'sfake001' } : { x: 420, y: 140, r: 0, z: 1, w: 100, h: 80 }),
    photo('p3', '다 사진', { x: 420, y: 420, r: 0, z: 2, w: 120, h: 120 }),
  ];
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_notes', async r => {
    const req = r.request(), q = new URL(req.url()).searchParams;
    const pick = x => (!q.get('kind') || 'eq.' + x.kind === q.get('kind')) && (!q.get('id') || 'eq.' + x.id === q.get('id'));
    if (req.method() === 'GET') return r.fulfill({ json: rows.filter(pick).slice(Number(q.get('offset') || 0)).map(x => structuredClone(x)) });
    if (req.method() === 'PATCH') { const body = req.postDataJSON(); const hit = rows.filter(pick); hit.forEach(x => Object.assign(x, structuredClone(body))); return r.fulfill({ json: hit.map(x => structuredClone(x)) }); }
    return r.fulfill({ status: 500, json: {} });
  });
  await page.route(u => u.origin === SB && u.pathname === '/functions/v1/basket-files', async r => {
    const req = r.request(), u = new URL(req.url());
    if (req.method() === 'OPTIONS') return r.fulfill({ status: 204, body: '' });
    if (req.method() === 'GET' && u.searchParams.get('action') === 'photo') return r.fulfill({ status: 200, contentType: 'image/png', body: PNG });
    return r.fulfill({ status: 500, json: {} });
  });
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_note_folders', r => r.fulfill({ json: [] }));
  await page.route(SB + '/rest/v1/app_record_links?**', r => { const q = new URL(r.request().url()).searchParams; return q.has('note_id') ? r.fulfill({ json: [] }) : r.fallback(); });
  await page.route(u => u.origin === SB && ['/rest/v1/app_note_board_links', '/rest/v1/app_note_board_texts'].includes(u.pathname), r => r.fulfill({ json: [] }));
  await openBoard(page);
  return { errors, rows };
}
async function openBoard(page) {
  await page.evaluate(() => window.KPTURouter.go('basket'));
  await chooseBasketKind(page, 'note');
  await page.locator('[data-read-bar-item="board"]:visible').click();
  await expect(page.locator('[data-note-board] [data-nb-card].nb-card-photo')).toHaveCount(3);
  await page.locator('[data-nb-fit]').click();
}
async function reopen(page) {
  await page.reload();
  await expect(page.locator('#appView')).toHaveClass(/kptu-ui-ready/, { timeout: 20000 });
  await page.waitForFunction(() => window.KPTURouter?.go);
  await openBoard(page);
}
const card = (page, id) => page.locator(`[data-nb-card="${id}"]`);
async function box(l) { for (let i = 0; i < 20; i++) { const b = await l.boundingBox({ timeout: 2000 }).catch(() => null); if (b) return b; await new Promise(r => setTimeout(r, 50)); } return null; }
async function center(l) { const b = await box(l); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; }
// 카드 아래·위 가장자리 안쪽 점(높이 1/4 안).
async function edge(l, where) { const b = await box(l); return { x: b.x + b.width / 2, y: where === 'bottom' ? b.y + b.height * 0.9 : b.y + b.height * 0.1 }; }
const touch = (cdp, type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, i) => ({ x: p.x, y: p.y, id: i })) });
async function swipe(cdp, from, to, steps = 10) { for (let i = 1; i <= steps; i++) await touch(cdp, 'touchMove', [{ x: from.x + (to.x - from.x) * i / steps, y: from.y + (to.y - from.y) * i / steps }]); }
const place = (rows, id) => { const p = rows.find(r => r.id === id).metadata.boards[BID]; return { x: p.x, y: p.y, w: p.w, h: p.h, stack: p.stack ?? null }; };
const blankPoint = page => page.locator('[data-nb-scroll]').evaluate(el => {
  const r = el.getBoundingClientRect();
  for (let y = r.top + 90; y < r.bottom - 30; y += 20) for (let x = r.right - 60; x > r.left + 40; x -= 20) {
    const hit = document.elementFromPoint(x, y);
    if (!hit || !el.contains(hit) || hit.closest('[data-nb-card],[data-nb-text],.nb-tools,[data-nb-hit],.nb-node-bar,.nb-mini-dock')) continue;
    const near = [...el.querySelectorAll('[data-nb-card]')].some(n => { const b = n.getBoundingClientRect(); return x > b.left - 60 && x < b.right + 60 && y > b.top - 60 && y < b.bottom + 60; });
    if (!near) return { x, y };
  }
  return null;
});
async function mouseDrag(page, from, to) {
  await page.mouse.move(from.x, from.y); await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 12 });
}

test('PC: 사진을 다른 사진 아래 가장자리에 놓으면 보라 가로선 → 같은 폭으로 붙음, 새로고침 뒤 유지, Ctrl+Z·Ctrl+Y (1280)', async ({ page }) => {
  const { errors, rows } = await fixture(page, 1280);
  const p2 = place(rows, 'p2');
  await mouseDrag(page, await center(card(page, 'p2')), await edge(card(page, 'p1'), 'bottom'));
  await expect(card(page, 'p1')).toHaveClass(/nb-drop-after/); // 붙는 자리 표시(보라 가로선)
  await expect(card(page, 'p1')).not.toHaveClass(/nb-drop-swap/); // 가장자리는 자리 바꾸기가 아니다
  const line = await card(page, 'p1').evaluate(el => getComputedStyle(el).boxShadow);
  expect(line).not.toBe('none');
  await page.mouse.up();
  await expect(card(page, 'p1')).not.toHaveClass(/nb-drop-after/);
  // 같은 폭(200), 높이는 사진 비율(100×80 → 200×160), p1 바로 아래(y 140+100), 같은 묶음 표시.
  await expect.poll(() => place(rows, 'p2')).toMatchObject({ x: 60, y: 240, w: 200, h: 160 });
  const s = place(rows, 'p2').stack;
  expect(s).toMatch(/^s[0-9a-z]{6,12}$/);
  await expect.poll(() => place(rows, 'p1')).toEqual({ x: 60, y: 140, w: 200, h: 100, stack: s }); // 위 사진 묶음 표시는 따로 저장(PATCH) — 온 뒤 본다
  // 되돌리기 한 번 = 붙이기 전으로(묶음 표시도 없음), 다시 실행 = 다시 붙음.
  await page.keyboard.press('Control+z');
  await expect.poll(() => place(rows, 'p2')).toEqual(p2);
  await expect.poll(() => place(rows, 'p1').stack).toBe(null);
  await page.keyboard.press('Control+y');
  await expect.poll(() => place(rows, 'p2')).toMatchObject({ x: 60, y: 240, w: 200, h: 160, stack: s });
  // 새로고침 뒤에도 붙은 채(위 사진 아래 끝 = 아래 사진 위 끝, 같은 폭).
  await reopen(page);
  const a = await box(card(page, 'p1')), b = await box(card(page, 'p2'));
  expect(Math.abs(a.y + a.height - b.y)).toBeLessThan(1.5);
  expect(Math.abs(a.width - b.width)).toBeLessThan(1.5);
  expect(errors).toEqual([]);
});

test('PC: 묶음 안 사진을 끌면 묶음째 옮김, 막대 [묶음에서 빼기] (1280)', async ({ page }) => {
  const { errors, rows } = await fixture(page, 1280);
  await mouseDrag(page, await center(card(page, 'p2')), await edge(card(page, 'p1'), 'bottom')); await page.mouse.up();
  await expect.poll(() => place(rows, 'p2').stack).not.toBe(null);
  // 빈 곳을 눌러 고른 것을 풀고, 위 사진을 끌면 아래 사진도 같은 만큼 따라온다.
  const blank = await blankPoint(page);
  await page.mouse.click(blank.x, blank.y);
  await expect(page.locator('[data-nb-bar]')).toBeHidden();
  const a0 = place(rows, 'p1'), b0 = place(rows, 'p2');
  const c1 = await center(card(page, 'p1'));
  await mouseDrag(page, c1, { x: c1.x + 40, y: c1.y + 30 });
  await expect(page.locator('.nb-drop-swap, .nb-drop-before, .nb-drop-after')).toHaveCount(0);
  await page.mouse.up();
  // 두 사진은 노트마다 따로 저장된다(PATCH 둘) — 위 사진 저장만 보고 읽으면 아래 사진 저장이 아직 안 온 때가 있다(CI 부하에서 간헐). 둘 다 온 뒤 본다.
  await expect.poll(() => place(rows, 'p1').x).not.toBe(a0.x);
  await expect.poll(() => place(rows, 'p2').x).not.toBe(b0.x);
  const a1 = place(rows, 'p1'), b1 = place(rows, 'p2');
  expect(b1.x - b0.x).toBe(a1.x - a0.x); expect(b1.y - b0.y).toBe(a1.y - a0.y);
  expect(b1.y).toBe(a1.y + a1.h); // 여전히 붙어 있음
  // 묶음 안 사진을 고르면 묶음 둘레 테두리가 보이고 막대에 [묶음에서 빼기].
  await card(page, 'p2').click();
  await expect(page.locator('[data-nb-pile-frame]')).toBeVisible();
  await expect(page.locator('[data-nb-bar-unstack]')).toBeVisible();
  // 막대 [묶음에서 빼기] = 그 사진(p1)을 묶음 오른쪽 옆으로, 크기 그대로.
  await card(page, 'p1').click();
  await page.locator('[data-nb-bar-unstack]').click();
  await expect.poll(() => place(rows, 'p1').stack).toBe(null);
  expect(place(rows, 'p1')).toMatchObject({ x: a1.x + 200 + 24, y: a1.y, w: 200, h: 100 });
  await expect.poll(() => place(rows, 'p2')).toMatchObject({ x: a1.x, y: a1.y, stack: null }); // 남은 사진은 묶음 맨 위 자리로(따로 저장 — 온 뒤 본다)
  expect(errors).toEqual([]);
});

// ---- B24(사용자 결정 2026-12-11 06:51): 묶음 사진 한 번 누름 = 묶음 전체 고르기, 두 번 누름 = 그 사진 한 장 고르기 ----
const pileAll = page => page.locator('[data-nb-pile-frame][data-nb-pile-all]');
const viewer = page => page.locator('[data-basket-photo-view]');

test('B24 PC: 묶음 사진 한 번 클릭 = 묶음 전체(끌면 묶음째·Delete도 묶음째), 두 번 클릭 = 그 한 장(끌면 그 한 장만 빠짐), 한 장 고른 채 두 번 더 = 크게 보기 (1280)', async ({ page }) => {
  const { errors, rows } = await fixture(page, 1280, { stacked: true });
  const a0 = place(rows, 'p1'), b0 = place(rows, 'p2');
  // 한 번 클릭 = 묶음 전체: 둘레가 고른 테두리, 두 사진 모두 묶음 고름 표시, 사진 하나 테두리 없음.
  await card(page, 'p2').click();
  await expect(pileAll(page)).toBeVisible();
  await expect(card(page, 'p1')).toHaveClass(/nb-pile-all/);
  await expect(card(page, 'p2')).toHaveClass(/nb-pile-all/);
  expect(await card(page, 'p2').evaluate(el => getComputedStyle(el).outlineColor)).toBe('rgba(0, 0, 0, 0)');
  // 한 번 클릭해 고른 채 끌면 묶음째 옮긴다(한 장만 빠지지 않음).
  const c2 = await center(card(page, 'p2'));
  await mouseDrag(page, c2, { x: c2.x + 30, y: c2.y + 20 }); await page.mouse.up();
  await expect.poll(() => place(rows, 'p2').x).not.toBe(b0.x);
  const a1 = place(rows, 'p1'), b1 = place(rows, 'p2');
  expect(a1.stack).toBe('sfake001'); expect(b1.stack).toBe('sfake001');
  expect(a1.x - a0.x).toBe(b1.x - b0.x); expect(b1.y).toBe(a1.y + a1.h);
  // 두 번 클릭 = 그 사진 한 장만(크게 보기는 열리지 않음): 점선 둘레 + 그 사진 테두리.
  await card(page, 'p2').dblclick();
  await expect(viewer(page)).toHaveCount(0);
  await expect(page.locator('[data-nb-pile-frame]')).toBeVisible();
  await expect(pileAll(page)).toHaveCount(0);
  await expect(card(page, 'p2')).toHaveClass(/nb-sel/);
  await expect(card(page, 'p2')).not.toHaveClass(/nb-pile-all/);
  await expect(card(page, 'p1')).not.toHaveClass(/nb-pile-all/);
  // 한 장 고른 채 끌면 그 한 장만 묶음에서 빠진다(남은 1장은 묶음 아님). 되돌리기 한 번 = 다시 묶음.
  const c3 = await center(card(page, 'p2'));
  await mouseDrag(page, c3, { x: c3.x + 320, y: c3.y + 20 }); await page.mouse.up();
  await expect.poll(() => place(rows, 'p2').stack).toBe(null);
  await expect.poll(() => place(rows, 'p1').stack).toBe(null);
  expect(place(rows, 'p1')).toMatchObject({ x: a1.x, y: a1.y });
  await page.keyboard.press('Control+z');
  await expect.poll(() => place(rows, 'p2')).toEqual(b1);
  // 한 장 고른 채 다시 두 번 클릭 = 크게 보기(B4).
  const now = await page.evaluate(() => Date.now()); await page.clock.setFixedTime(new Date(now + 1000));
  await card(page, 'p1').dblclick();
  await expect(viewer(page)).toHaveCount(0);
  await expect(card(page, 'p1')).not.toHaveClass(/nb-pile-all/);
  await card(page, 'p1').dblclick();
  await expect(viewer(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(viewer(page)).toHaveCount(0);
  // 다른 곳을 눌렀다가 다시 한 번 클릭 = 묶음 전체부터. Delete = 묶음째 보드에서 빼기(노트는 그대로).
  const blank = await blankPoint(page);
  await page.mouse.click(blank.x, blank.y);
  await page.clock.setFixedTime(new Date(now + 2000));
  await card(page, 'p1').click();
  await expect(pileAll(page)).toBeVisible();
  await page.keyboard.press('Delete');
  await expect(card(page, 'p1')).toHaveCount(0);
  await expect(card(page, 'p2')).toHaveCount(0);
  await expect(card(page, 'p3')).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('B24 폰: 묶음 사진 한 번 톡 = 묶음 전체, 두 번 톡 = 그 한 장(크게 보기 아님), 그 한 장을 꾹 눌러 끌면 그 한 장만 빠짐 (412)', async ({ page }) => {
  const { errors, rows } = await fixture(page, 412, { stacked: true });
  const cdp = await page.context().newCDPSession(page);
  const c = await center(card(page, 'p2'));
  await page.touchscreen.tap(c.x, c.y);
  await expect(pileAll(page)).toBeVisible();
  await expect(card(page, 'p1')).toHaveClass(/nb-pile-all/);
  // 두 번 톡(같은 사진, 빠르게) = 그 사진 한 장 고르기.
  const now = await page.evaluate(() => Date.now()); await page.clock.setFixedTime(new Date(now + 1000));
  await page.touchscreen.tap(c.x, c.y); await page.touchscreen.tap(c.x, c.y);
  await expect(viewer(page)).toHaveCount(0);
  await expect(pileAll(page)).toHaveCount(0);
  await expect(card(page, 'p2')).toHaveClass(/nb-sel/);
  await expect(card(page, 'p2')).not.toHaveClass(/nb-pile-all/);
  // 그 한 장을 꾹 눌러 끌면 그 한 장만 빠진다.
  await page.clock.setFixedTime(new Date(now + 2000));
  const from = await center(card(page, 'p2'));
  await touch(cdp, 'touchStart', [from]);
  await page.waitForTimeout(650);
  await swipe(cdp, from, { x: from.x + 120, y: from.y + 140 }, 12);
  await touch(cdp, 'touchEnd', []);
  await expect.poll(() => place(rows, 'p2').stack).toBe(null);
  await expect.poll(() => place(rows, 'p1').stack).toBe(null);
  expect(place(rows, 'p1')).toMatchObject({ x: 60, y: 140 });
  await expect(page.locator('[data-note-detail]')).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  expect(errors).toEqual([]);
});

test('PC: 사진 카드 우클릭 메뉴에는 [카드 크기 자동]이 없음(사진은 늘 사진 비율 — 찌그러지지 않음) (1280)', async ({ page }) => {
  const { errors } = await fixture(page, 1280);
  const rc = await center(card(page, 'p2'));
  await page.mouse.click(rc.x, rc.y, { button: 'right' });
  await expect(page.locator('[data-nbb-crop]')).toBeVisible(); // 사진 카드 메뉴가 열림
  await expect(page.locator('[data-nbb-autosize]')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('폰: 사진을 꾹 눌러 끌어 다른 사진 위 가장자리에 놓으면 위에 붙음, 묶음 사진 가운데에 놓으면 묶음이 깨지지 않음 (412)', async ({ page }) => {
  const { errors, rows } = await fixture(page, 412);
  const cdp = await page.context().newCDPSession(page);
  const from = await center(card(page, 'p3')), to = await edge(card(page, 'p1'), 'top');
  await touch(cdp, 'touchStart', [from]);
  await page.waitForTimeout(650); // 꾹 누르기
  await swipe(cdp, from, to, 12);
  await expect(card(page, 'p1')).toHaveClass(/nb-drop-before/);
  await touch(cdp, 'touchEnd', []);
  // p3(120×120)이 폭 200으로 p1(y 140) 바로 위에: 200×200, y = 140 − 200.
  await expect.poll(() => place(rows, 'p3')).toMatchObject({ x: 60, y: -60, w: 200, h: 200 });
  expect(place(rows, 'p3').stack).toBe(place(rows, 'p1').stack);
  await expect(page.locator('[data-note-detail]')).toBeHidden();
  // 묶음 사진 가운데에 놓으면 붙이기·자리 바꾸기 없이 옮기기만(묶음은 그대로).
  await page.locator('[data-nb-fit]').click();
  const f = await center(card(page, 'p2'));
  const t = await center(card(page, 'p1'));
  await touch(cdp, 'touchStart', [f]); await swipe(cdp, f, t, 12);
  await expect(page.locator('.nb-drop-before, .nb-drop-after')).toHaveCount(0); // 가운데 = 붙이기 아님
  await touch(cdp, 'touchEnd', []);
  expect(place(rows, 'p1').stack).not.toBe(null); // 묶음은 자리 바꾸기로 깨지지 않는다
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  expect(errors).toEqual([]);
});

// ---- ② 크기(사용자 결정 ② '사진은 비율 유지, 묶음은 함께') ----
const rzOf = (page, id, k) => card(page, id).locator(`[data-nb-resize="${k}"]`);
async function grab(l) { const b = await box(l); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; }

test('PC: 사진 카드는 네 모서리 손잡이만, 끌면 비율 그대로 — 묶음은 맨 아래 오른쪽 아래 손잡이 하나로 모두 같은 폭, Ctrl+Z (1280)', async ({ page }) => {
  const { errors, rows } = await fixture(page, 1280);
  // 혼자 사진: 고르면 모서리 4개만(옆 손잡이 없음).
  await card(page, 'p2').click();
  await expect(card(page, 'p2').locator('[data-nb-resize]')).toHaveCount(4);
  await expect(rzOf(page, 'p2', 'e')).toHaveCount(0);
  await expect(rzOf(page, 'p2', 'se')).toBeVisible();
  const g = await grab(rzOf(page, 'p2', 'se'));
  await mouseDrag(page, g, { x: g.x + 60, y: g.y + 5 }); await page.mouse.up();
  await expect.poll(() => place(rows, 'p2').w).toBeGreaterThan(100);
  const q = place(rows, 'p2');
  expect(Math.abs(q.w / q.h - 100 / 80)).toBeLessThan(0.03); // 비율 그대로
  expect({ x: q.x, y: q.y }).toEqual({ x: 420, y: 140 }); // 왼쪽 위 제자리
  // 묶음: p3을 p1 아래에 붙이고 위 사진(p1)을 고르면 맨 아래(p3) 오른쪽 아래 손잡이 하나만 보인다.
  await mouseDrag(page, await center(card(page, 'p3')), await edge(card(page, 'p1'), 'bottom')); await page.mouse.up();
  await expect.poll(() => place(rows, 'p3').stack).not.toBe(null);
  await card(page, 'p1').click();
  await expect(card(page, 'p1').locator('[data-nb-resize]')).toHaveCount(0);
  await expect(card(page, 'p3').locator('[data-nb-resize]')).toHaveCount(1);
  await expect(rzOf(page, 'p3', 'se')).toBeVisible();
  const a0 = place(rows, 'p1'), b0 = place(rows, 'p3');
  const h = await grab(rzOf(page, 'p3', 'se'));
  await mouseDrag(page, h, { x: h.x + 80, y: h.y }); await page.mouse.up();
  await expect.poll(() => place(rows, 'p1').w).toBeGreaterThan(200);
  const a1 = place(rows, 'p1'), b1 = place(rows, 'p3');
  expect(b1.w).toBe(a1.w); // 같은 폭
  expect(b1.y).toBe(a1.y + a1.h); // 빈틈 없음
  expect({ x: a1.x, y: a1.y }).toEqual({ x: a0.x, y: a0.y }); // 맨 위 왼쪽 제자리
  expect(Math.abs(a1.w / a1.h - 2)).toBeLessThan(0.03); expect(Math.abs(b1.w / b1.h - 1)).toBeLessThan(0.03); // 각 비율 그대로
  await page.keyboard.press('Control+z');
  await expect.poll(() => place(rows, 'p1')).toEqual(a0);
  await expect.poll(() => place(rows, 'p3')).toEqual(b0);
  expect(errors).toEqual([]);
});

test('폰: 사진을 눌러 고른 뒤 모서리 손잡이를 손가락으로 끌면 비율 그대로 커짐 (412)', async ({ page }) => {
  const { errors, rows } = await fixture(page, 412);
  const cdp = await page.context().newCDPSession(page);
  const c = await center(card(page, 'p3'));
  await page.touchscreen.tap(c.x, c.y);
  await expect(rzOf(page, 'p3', 'se')).toBeVisible();
  await expect(rzOf(page, 'p3', 's')).toHaveCount(0);
  const g = await grab(rzOf(page, 'p3', 'se'));
  await touch(cdp, 'touchStart', [g]); await swipe(cdp, g, { x: g.x + 30, y: g.y + 40 }, 10); await touch(cdp, 'touchEnd', []);
  await expect.poll(() => place(rows, 'p3').w).toBeGreaterThan(120);
  const q = place(rows, 'p3');
  expect(q.w).toBe(q.h); // 정사각 사진은 정사각 그대로
  await expect(page.locator('[data-note-detail]')).toBeHidden();
  expect(errors).toEqual([]);
});

// ---- ③ 자르기(사용자 결정 ③ '원본 그대로, 자른 자리만 저장') ----
const cropModal = page => page.locator('#noteCropModal');
const cropOf = (rows, id) => rows.find(r => r.id === id).metadata.boards[BID].crop ?? null;

test('PC: 고른 사진 막대 [자르기]·우클릭 [자르기] → 노트 자르기 창, 1:1 적용 = 자른 자리만 저장·폭 그대로 높이만, 묶음 아래 사진 따라감, [처음으로]·Ctrl+Z (1280)', async ({ page }) => {
  const { errors, rows } = await fixture(page, 1280);
  // p2를 p1 아래에 붙여 묶음으로.
  await mouseDrag(page, await center(card(page, 'p2')), await edge(card(page, 'p1'), 'bottom')); await page.mouse.up();
  await expect.poll(() => place(rows, 'p2').stack).not.toBe(null);
  await card(page, 'p1').click();
  await expect(page.locator('[data-nb-bar-crop]')).toBeVisible();
  await page.locator('[data-nb-bar-crop]').click();
  await expect(cropModal(page)).toBeVisible();
  await expect(cropModal(page).locator('[data-ncrop-stage]')).toBeVisible(); // 사진을 읽음
  await expect(cropModal(page).locator('[data-ncrop-reset]')).toHaveText('처음으로'); // 자르지 않은 꽉 찬 틀로
  await cropModal(page).locator('[data-ncrop-ratio="1:1"]').click();
  await cropModal(page).locator('[data-sfm-ok]').click();
  await expect(cropModal(page)).toBeHidden();
  // 400×200 사진의 가운데 정사각 = {x .25, w .5}. 폭 200 그대로 → 높이 200, 아래 사진은 그만큼 내려감(빈틈 없음).
  await expect.poll(() => cropOf(rows, 'p1')).toEqual({ x: 0.25, y: 0, w: 0.5, h: 1 });
  await expect.poll(() => place(rows, 'p2').y).toBe(340);
  expect(place(rows, 'p1')).toMatchObject({ x: 60, y: 140, w: 200, h: 200 });
  expect(place(rows, 'p2')).toMatchObject({ x: 60, y: 340, w: 200 });
  // 보드에는 자른 부분만: 그림이 칸보다 크게(2배 폭) 그려지고 왼쪽으로 밀려 있다.
  const img = card(page, 'p1').locator('.nb-photo-img');
  await expect(img).toBeVisible();
  const [cb, ib] = [await box(card(page, 'p1').locator('.nb-photo')), await box(img)];
  expect(ib.width / cb.width).toBeGreaterThan(1.9);
  expect(ib.x).toBeLessThan(cb.x - cb.width * 0.4);
  // 되돌리기 = 자르기 전(높이 100, 아래 사진 제자리), 다시 = 다시 자름.
  await page.keyboard.press('Control+z');
  await expect.poll(() => cropOf(rows, 'p1')).toBe(null);
  await expect.poll(() => place(rows, 'p2').y).toBe(240);
  expect(place(rows, 'p1').h).toBe(100);
  await page.keyboard.press('Control+y');
  await expect.poll(() => cropOf(rows, 'p1')).toEqual({ x: 0.25, y: 0, w: 0.5, h: 1 });
  // 우클릭 메뉴 [자르기] → 다시 열면 저장한 자리에서 시작, [처음으로] → 적용 = 자른 자리 지움·원래 비율.
  // 시험 시계는 멈춰 있다(home-entry setFixedTime) — 끈 바로 뒤 우클릭을 끌기 끝으로 보는 0.4초를 지나게 시계를 1초 앞으로.
  const now = await page.evaluate(() => Date.now()); await page.clock.setFixedTime(new Date(now + 1000));
  const rc = await center(card(page, 'p1'));
  await page.mouse.click(rc.x, rc.y, { button: 'right' });
  await page.locator('[data-nbb-crop]').click();
  await expect(cropModal(page).locator('[data-ncrop-stage]')).toBeVisible();
  await expect(cropModal(page).locator('[data-ncrop-size]')).toHaveText(/200 × 200/);
  await cropModal(page).locator('[data-ncrop-reset]').click();
  await cropModal(page).locator('[data-sfm-ok]').click();
  await expect.poll(() => cropOf(rows, 'p1')).toBe(null);
  await expect.poll(() => place(rows, 'p2').y).toBe(240);
  expect(place(rows, 'p1')).toMatchObject({ w: 200, h: 100 });
  expect(errors).toEqual([]);
});

test('폰: 사진을 눌러 고른 뒤 막대 [자르기] → 화면 가득 자르기 창, 4:3 적용 = 높이만 바뀜, 취소는 그대로 (412)', async ({ page }) => {
  const { errors, rows } = await fixture(page, 412);
  const c = await center(card(page, 'p3'));
  await page.touchscreen.tap(c.x, c.y);
  await expect(page.locator('[data-nb-bar-crop]')).toBeVisible();
  // 취소 = 바뀌지 않음.
  await page.locator('[data-nb-bar-crop]').click();
  await expect(cropModal(page).locator('[data-ncrop-stage]')).toBeVisible();
  const mb = await box(cropModal(page).locator('.sfm-card'));
  expect(mb.width).toBeGreaterThan(400); // 폰은 화면 가득
  await page.keyboard.press('Escape');
  await expect(cropModal(page)).toBeHidden();
  expect(cropOf(rows, 'p3')).toBe(null);
  await page.locator('[data-nb-bar-crop]').click();
  await expect(cropModal(page).locator('[data-ncrop-stage]')).toBeVisible();
  await cropModal(page).locator('[data-ncrop-ratio="4:3"]').click();
  await cropModal(page).locator('[data-sfm-ok]').click();
  // 400×200 → 4:3 가장 큰 가운데 틀 = 267×200 → 폭 120 그대로, 높이 90.
  await expect.poll(() => cropOf(rows, 'p3')).not.toBe(null);
  expect(place(rows, 'p3')).toMatchObject({ w: 120, h: 90 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  expect(errors).toEqual([]);
});
