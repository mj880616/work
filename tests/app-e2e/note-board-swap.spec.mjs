import { test, expect } from '@playwright/test';
import { openHome } from './helpers/home-entry.mjs';
import { chooseBasketKind } from './helpers/basket-kind.mjs';
import { installViewPrefsServer } from './helpers/view-prefs-server.mjs';

// BOARD-자리바꾸기(요청 #3675, 2026-12-09 사용자 결정 "시안대로 확정", standard-interactions B18):
// 보드에서 칸 하나를 끌어 다른 칸 가운데에 놓으면 두 칸이 자리를 서로 바꾸고, 각자에 붙어 있던 선도 맞바꿔 이어받는다.
// - 놓을 칸 위에 올라가면 그 칸에 '자리 바꾸기' 옅은 테두리(nb-drop-swap), 빈 곳에 놓으면 지금처럼 옮기기.
// - 저장은 서버(카드 자리 = 노트 metadata, 상자 줄, 선 끝 칸), 새로고침 뒤 유지, Ctrl+Z 한 번에 되돌리기·Ctrl+Y 다시.
// 이름·글은 지어낸 것.
test.use({ hasTouch: true });
test.describe.configure({ timeout: 60000 });
const SB = 'https://xmlkxfjeagycwttklxjw.supabase.co';
const BID = 'bswap001';
const DEF = { parent_id: null, ord: 0, side: null, kind: 'topic', color: null, shape: 'round', font: 2, w: null, collapsed: false, h: null, pinned: false };
const LDEF = { from_note: null, from_text: null, to_note: null, to_text: null, from_x: null, from_y: null, to_x: null, to_y: null, from_side: null, to_side: null, shape: 'line', dash: 'solid', ends: 'end', label: null, bend_x: null, bend_y: null, color: null, width: null };

async function fixture(page, width) {
  await page.setViewportSize({ width, height: 860 });
  const errors = [], linkCalls = [], textCalls = [];
  const textRows = [{ ...DEF, id: 'tx', board_id: BID, body: '첫째 상자', x: 60, y: 140 }, { ...DEF, id: 'ty', board_id: BID, body: '둘째 상자', x: 300, y: 140 }];
  const linkRows = [
    { ...LDEF, id: 'L1', board_id: BID, from_text: 'tx', to_note: 'n1', from_side: 'bottom', to_side: 'top' },
    { ...LDEF, id: 'L2', board_id: BID, from_note: 'n2', to_text: 'ty', from_side: 'top', to_side: 'bottom' },
  ];
  page.on('pageerror', e => errors.push(e.message));
  await installViewPrefsServer(page, { note_boards: [{ id: BID, name: '자리 보드' }], note_board: BID });
  await openHome(page);
  const row = (id, title, board) => ({ id, workspace_id: 'w', kind: 'note', title, raw_text: title + '\n본문', occurred_at: '2026-10-10T01:00:00Z', created_at: '2026-10-10T01:00:00Z', updated_at: '2026-10-10T01:00:00Z', archived_at: null, ai_export_allowed: true, attachments: [], metadata: { boards: { [BID]: board } } });
  const rows = [row('n1', '가 노트', { x: 60, y: 320, r: 1, z: 0 }), row('n2', '나 노트', { x: 300, y: 420, r: 1, z: 1 })];
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_notes', async r => {
    const req = r.request(), q = new URL(req.url()).searchParams;
    const pick = x => (!q.get('kind') || 'eq.' + x.kind === q.get('kind')) && (!q.get('id') || 'eq.' + x.id === q.get('id'));
    if (req.method() === 'GET') return r.fulfill({ json: rows.filter(pick).slice(Number(q.get('offset') || 0)).map(x => structuredClone(x)) });
    if (req.method() === 'PATCH') { const body = req.postDataJSON(); const hit = rows.filter(pick); hit.forEach(x => Object.assign(x, structuredClone(body))); return r.fulfill({ json: hit.map(x => structuredClone(x)) }); }
    return r.fulfill({ status: 500, json: {} });
  });
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_note_folders', r => r.fulfill({ json: [] }));
  await page.route(SB + '/rest/v1/app_record_links?**', r => { const q = new URL(r.request().url()).searchParams; return q.has('note_id') ? r.fulfill({ json: [] }) : r.fallback(); });
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_note_board_links', async r => {
    const req = r.request(), q = new URL(req.url()).searchParams, method = req.method(), body = method === 'GET' || method === 'DELETE' ? null : req.postDataJSON();
    linkCalls.push({ method, query: Object.fromEntries(q), body });
    if (method === 'GET') return r.fulfill({ json: structuredClone(linkRows) });
    if (method === 'PATCH') {
      const hit = linkRows.find(l => 'eq.' + l.id === q.get('id')); if (!hit) return r.fulfill({ status: 404, json: {} });
      Object.assign(hit, body);
      // 서버 unique 흉내: 같은 방향·같은 두 끝 선이 둘이면 거절.
      const key = l => `${l.from_note || l.from_text}>${l.to_note || l.to_text}`;
      if (linkRows.filter(l => key(l) === key(hit)).length > 1) return r.fulfill({ status: 409, json: { code: '23505', message: 'duplicate key' } });
      return r.fulfill({ json: [structuredClone(hit)] });
    }
    return r.fulfill({ status: 500, json: {} });
  });
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_note_board_texts', async r => {
    const req = r.request(), q = new URL(req.url()).searchParams, method = req.method(), body = method === 'GET' || method === 'DELETE' ? null : req.postDataJSON();
    textCalls.push({ method, query: Object.fromEntries(q), body });
    if (method === 'GET') return r.fulfill({ json: structuredClone(textRows) });
    if (method === 'PATCH') { const hit = textRows.find(t => 'eq.' + t.id === q.get('id')); Object.assign(hit, body); return r.fulfill({ json: [structuredClone(hit)] }); }
    return r.fulfill({ status: 500, json: {} });
  });
  await openBoard(page);
  return { errors, linkCalls, linkRows, textCalls, textRows, noteRows: rows };
}
async function openBoard(page) {
  await page.evaluate(() => window.KPTURouter.go('basket'));
  await chooseBasketKind(page, 'note');
  await page.locator('[data-read-bar-item="board"]:visible').click();
  await expect(page.locator('[data-note-board] [data-nb-card]')).toHaveCount(2);
  await expect(page.locator('[data-nb-texts] [data-nb-text]')).toHaveCount(2);
  // 모든 칸이 화면 안에 보이게.
  await page.locator('[data-nb-fit]').click();
}
async function reopen(page) {
  await page.reload();
  await expect(page.locator('#appView')).toHaveClass(/kptu-ui-ready/, { timeout: 20000 });
  await page.waitForFunction(() => window.KPTURouter?.go);
  await openBoard(page);
}
const card = (page, id) => page.locator(`[data-nb-card="${id}"]`);
const text = (page, id) => page.locator(`[data-nb-text="${id}"]`);
async function box(l) { for (let i = 0; i < 20; i++) { const b = await l.boundingBox({ timeout: 2000 }).catch(() => null); if (b) return b; await new Promise(r => setTimeout(r, 50)); } return null; }
async function center(l) { const b = await box(l); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; }
const touch = (cdp, type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, i) => ({ x: p.x, y: p.y, id: i })) });
async function swipe(cdp, from, to, steps = 10) { for (let i = 1; i <= steps; i++) await touch(cdp, 'touchMove', [{ x: from.x + (to.x - from.x) * i / steps, y: from.y + (to.y - from.y) * i / steps }]); }
const place = (rows, id) => { const p = rows.find(r => r.id === id).metadata.boards[BID]; return { x: p.x, y: p.y }; };
const ends = (rows, id) => { const l = rows.find(k => k.id === id); return { from: l.from_note || l.from_text, to: l.to_note || l.to_text }; };
const blankPoint = page => page.locator('[data-nb-scroll]').evaluate(el => {
  const r = el.getBoundingClientRect();
  for (let y = r.top + 90; y < r.bottom - 30; y += 20) for (let x = r.right - 60; x > r.left + 40; x -= 20) {
    const hit = document.elementFromPoint(x, y);
    if (!hit || !el.contains(hit) || hit.closest('[data-nb-card],[data-nb-text],.nb-tools,[data-nb-hit],.nb-node-bar,.nb-mini-dock')) continue;
    const near = [...el.querySelectorAll('[data-nb-card],[data-nb-text]')].some(n => { const b = n.getBoundingClientRect(); return x > b.left - 60 && x < b.right + 60 && y > b.top - 60 && y < b.bottom + 60; });
    if (!near) return { x, y };
  }
  return null;
});

test('PC: 카드를 다른 카드 위에 놓으면 자리 맞바꿈·선 맞바꿔 이어받음 — 옅은 테두리 표시, 새로고침 뒤 유지, Ctrl+Z 한 번·Ctrl+Y (1280)', async ({ page }) => {
  const { errors, noteRows, linkRows } = await fixture(page, 1280);
  const p1 = place(noteRows, 'n1'), p2 = place(noteRows, 'n2');
  const from = await center(card(page, 'n1')), to = await center(card(page, 'n2'));
  await page.mouse.move(from.x, from.y); await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 12 });
  await expect(card(page, 'n2')).toHaveClass(/nb-drop-swap/); // 놓을 칸에 '자리 바꾸기' 표시
  await page.mouse.up();
  await expect(card(page, 'n2')).not.toHaveClass(/nb-drop-swap/);
  await expect.poll(() => place(noteRows, 'n1')).toEqual(p2);
  await expect.poll(() => place(noteRows, 'n2')).toEqual(p1);
  // 선: n1에 붙어 있던 L1은 이제 그 자리에 온 n2에, n2 쪽 L2는 n1에. 변(top·bottom)은 그대로.
  await expect.poll(() => ends(linkRows, 'L1')).toEqual({ from: 'tx', to: 'n2' });
  await expect.poll(() => ends(linkRows, 'L2')).toEqual({ from: 'n1', to: 'ty' });
  expect(linkRows.find(l => l.id === 'L1').to_side).toBe('top');
  // 새로고침 뒤 그대로.
  await reopen(page);
  const a = await box(card(page, 'n1')), b = await box(card(page, 'n2'));
  expect(a.y).toBeGreaterThan(b.y); // n1이 옛 n2 자리(아래)로
  // 되돌리기 한 번 = 자리·선 모두 처음으로, 다시 실행 = 다시 맞바꿈. (새로고침 앞 기록은 없으므로 한 번 더 바꾼 뒤 본다)
  await page.mouse.move((await center(card(page, 'n2'))).x, (await center(card(page, 'n2'))).y); await page.mouse.down();
  const t2 = await center(card(page, 'n1'));
  await page.mouse.move(t2.x, t2.y, { steps: 12 }); await page.mouse.up();
  await expect.poll(() => place(noteRows, 'n1')).toEqual(p1);
  await expect.poll(() => ends(linkRows, 'L1')).toEqual({ from: 'tx', to: 'n1' });
  await page.keyboard.press('Control+z');
  await expect.poll(() => place(noteRows, 'n1')).toEqual(p2);
  await expect.poll(() => place(noteRows, 'n2')).toEqual(p1);
  await expect.poll(() => ends(linkRows, 'L1')).toEqual({ from: 'tx', to: 'n2' });
  await expect.poll(() => ends(linkRows, 'L2')).toEqual({ from: 'n1', to: 'ty' });
  await page.keyboard.press('Control+y');
  await expect.poll(() => place(noteRows, 'n1')).toEqual(p1);
  await expect.poll(() => ends(linkRows, 'L1')).toEqual({ from: 'tx', to: 'n1' });
  await expect.poll(() => ends(linkRows, 'L2')).toEqual({ from: 'n2', to: 'ty' });
  expect(errors).toEqual([]);
});

test('PC: 상자를 다른 상자 위에 놓으면 자리 맞바꿈·선 이어받음, 빈 곳에 놓으면 옮기기 그대로(선 끝 그대로) (1280)', async ({ page }) => {
  const { errors, textRows, linkRows, noteRows } = await fixture(page, 1280);
  const tx0 = { x: 60, y: 140 }, ty0 = { x: 300, y: 140 };
  const from = await center(text(page, 'tx')), to = await center(text(page, 'ty'));
  await page.mouse.move(from.x, from.y); await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 12 });
  await expect(text(page, 'ty')).toHaveClass(/nb-drop-swap/);
  await page.mouse.up();
  const xy = id => { const t = textRows.find(k => k.id === id); return { x: t.x, y: t.y }; };
  const wx = (await box(text(page, 'tx'))).width, wy = (await box(text(page, 'ty'))).width;
  await expect.poll(() => Math.abs(xy('tx').x + 0 - ty0.x) <= Math.abs(wx - wy) / 2 + 2).toBe(true); // 가운데 맞춤(폭이 다르면 반만큼 비켜서)
  await expect.poll(() => Math.abs(xy('ty').x - tx0.x) <= Math.abs(wx - wy) / 2 + 2).toBe(true);
  await expect.poll(() => ends(linkRows, 'L1')).toEqual({ from: 'ty', to: 'n1' });
  await expect.poll(() => ends(linkRows, 'L2')).toEqual({ from: 'n2', to: 'tx' });
  // 빈 곳에 놓기 = 옮기기만(자리 바꾸기 없음, 선 끝 그대로).
  const n1Before = place(noteRows, 'n1'), blank = await blankPoint(page);
  const c = await center(card(page, 'n1'));
  await page.mouse.move(c.x, c.y); await page.mouse.down(); await page.mouse.move(blank.x, blank.y, { steps: 10 });
  await expect(page.locator('.nb-drop-swap')).toHaveCount(0);
  await page.mouse.up();
  await expect.poll(() => place(noteRows, 'n1').x).not.toBe(n1Before.x);
  expect(place(noteRows, 'n2')).toEqual({ x: 300, y: 420 }); // 다른 카드는 그대로
  expect(ends(linkRows, 'L1')).toEqual({ from: 'ty', to: 'n1' });
  expect(errors).toEqual([]);
});

test('폰: 손가락으로 카드를 다른 카드 위에 놓으면 자리 맞바꿈·선 이어받음, 빈 곳은 옮기기 (412)', async ({ page }) => {
  const { errors, noteRows, linkRows } = await fixture(page, 412);
  const cdp = await page.context().newCDPSession(page);
  const p1 = place(noteRows, 'n1'), p2 = place(noteRows, 'n2');
  const from = await center(card(page, 'n1')), to = await center(card(page, 'n2'));
  await touch(cdp, 'touchStart', [from]); await swipe(cdp, from, to, 12);
  await expect(card(page, 'n2')).toHaveClass(/nb-drop-swap/);
  await touch(cdp, 'touchEnd', []);
  await expect.poll(() => place(noteRows, 'n1')).toEqual(p2);
  await expect.poll(() => place(noteRows, 'n2')).toEqual(p1);
  await expect.poll(() => ends(linkRows, 'L1')).toEqual({ from: 'tx', to: 'n2' });
  await expect.poll(() => ends(linkRows, 'L2')).toEqual({ from: 'n1', to: 'ty' });
  await expect(page.locator('[data-note-detail]')).toBeHidden(); // 끌기는 노트 열기가 아니다
  // 빈 곳에 놓기 = 옮기기만(다른 카드·선 끝 그대로). 먼저 빈 곳을 눌러 고른 것을 풀어 막대가 카드를 덮지 않게.
  const blank = await blankPoint(page);
  await page.touchscreen.tap(blank.x, blank.y);
  await expect(page.locator('[data-nb-bar]')).toBeHidden();
  const c = await center(card(page, 'n2'));
  await touch(cdp, 'touchStart', [c]); await swipe(cdp, c, blank, 10);
  await expect(page.locator('.nb-drop-swap')).toHaveCount(0);
  await touch(cdp, 'touchEnd', []);
  await expect.poll(() => place(noteRows, 'n2')).not.toEqual(p1);
  expect(place(noteRows, 'n1')).toEqual(p2);
  expect(ends(linkRows, 'L2')).toEqual({ from: 'n1', to: 'ty' });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  expect(errors).toEqual([]);
});
