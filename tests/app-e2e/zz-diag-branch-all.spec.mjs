import { test, expect } from '@playwright/test';
import { openHome } from './helpers/home-entry.mjs';
import { chooseBasketKind } from './helpers/basket-kind.mjs';
import { installViewPrefsServer } from './helpers/view-prefs-server.mjs';

// [STAB 진단용 임시 파일 — merge 전에 지운다] note-board-branch-all.spec.mjs 첫 시험을 여러 번 돌려 CI에서 실패 순간의 초점·키 기록을 남긴다.
// S71-51 B6 노트 보드 모든 칸 가지 뻗기 + 주제·도형 합치기(사용자 결정 2026-11-26 21:10~21:12 "여기서 주제는 사실 글 상자 아니야?",
// "나는 텍스트, 첨부한 사진, 심지어는 첨부한 파일 도 다 뻗을 수 있었으면 좋겠는데", "관계망 형성이 되어야해", "주제를 도형(글 상자)과 차별화 하거나/ 아니면 합쳐").
// - 도구 줄 [+ 주제] 없음, [+ 상자] 한 번에 새 상자.
// - 도형·글자·노트 카드·사진 카드에서 Tab = 하위 칸(선과 함께, 바로 글쓰기). 새 칸은 부모가 도형·글자면 같은 종류·모양, 카드면 기본 상자.
// - 가지 상자를 노트 카드 위에 끌어 놓으면 그 카드 아래 가지(서버로는 parent_note). 떠 있는(뿌리) 상자를 카드 위에 놓으면 자리 바꾸기(BOARD-자리바꾸기 B18).
// - 섞인 가지(글자 → 상자 → 도형) 접기·다시 열어도 그대로.
// - 모든 칸 가지 칸(parent_note)이 없는 서버(적용 전): 옛 주제·도형 보드는 그대로 열리고, 도형 Tab은 '준비 중' 한 줄·서버에 안 보냄.
// 폰 390·PC 1280. 이름·글은 지어낸 것.
test.use({ hasTouch: true });
test.describe.configure({ timeout: 60000 });
const SB = 'https://xmlkxfjeagycwttklxjw.supabase.co';
const BID = 'bbranch01';
const DEF = { parent_id: null, parent_note: null, ord: 0, side: null, kind: 'topic', color: null, shape: 'round', font: 2, w: null, collapsed: false, h: null, pinned: false,
  z: 0, stroke: null, stroke_w: null, dash: false, alpha: null, bold: false, align: null, ink: null };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const NOTE = '10000000-0000-4000-8000-000000000001', PHOTO = '10000000-0000-4000-8000-000000000002';
async function fixture(page, width, { old = false, seed = [], photo = false } = {}) {
  await page.setViewportSize({ width, height: width > 600 ? 1000 : 860 });
  const errors = [], textCalls = [], textRows = seed.map(t => ({ ...DEF, ...t }));
  page.on('pageerror', e => errors.push(e.message)); const cons = []; page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') cons.push(m.type() + ': ' + m.text().slice(0, 200)); }); page.__errors = errors; page.__cons = cons;
  await installViewPrefsServer(page, { note_boards: [{ id: BID, name: '가지 보드' }], note_board: BID });
  await openHome(page);
  await page.evaluate(() => { window.__log = []; const L = (...a) => { window.__log.push(performance.now().toFixed(0) + ' ' + a.join(' ')); if (window.__log.length > 400) window.__log.shift(); };
    const d = el => el ? (el.tagName + '.' + String(el.className || '').slice(0, 40) + '#' + (el.closest?.('[data-nb-text]')?.dataset.nbText || '')) : 'null';
    document.addEventListener('keydown', e => { L('kd', e.key, d(e.target), e.target.isConnected); setTimeout(() => L('kd-after', e.key, 'prevented=' + e.defaultPrevented, d(document.activeElement), 'editor=' + !!document.querySelector('[data-nb-text-edit]')), 0); }, true);
    document.addEventListener('focusin', e => L('in', d(e.target)), true);
    document.addEventListener('focusout', e => L('out', d(e.target), 'rel=' + d(e.relatedTarget)), true);
    new MutationObserver(ms => { for (const m of ms) { for (const n of m.removedNodes) if (n.nodeType === 1 && n.matches?.('[data-nb-text],[data-nb-text-edit]')) L('rm', n.dataset.nbText ?? 'edit', String(n.className).slice(0, 40)); for (const n of m.addedNodes) if (n.nodeType === 1 && n.matches?.('[data-nb-text],[data-nb-text-edit]')) L('add', n.dataset.nbText ?? 'edit'); } }).observe(document.body, { subtree: true, childList: true });
  });
  const row = (id, title, board, extra = {}) => ({ id, workspace_id: 'w', kind: 'note', title, raw_text: title + '\n본문', occurred_at: '2026-10-10T01:00:00Z', created_at: '2026-10-10T01:00:00Z', updated_at: '2026-10-10T01:00:00Z', archived_at: null, ai_export_allowed: true, attachments: [], metadata: { boards: { [BID]: board } }, ...extra });
  const rows = [row(NOTE, '가 노트', { x: 60, y: 160, r: 1, z: 0 })];
  if (photo) rows.push(row(PHOTO, '칠판 사진', { x: 60, y: 420, r: 1, z: 1, w: 160, h: 120 }, { raw_text: '', attachments: [{ drive_file_id: 'pf1', mime_type: 'image/png', file_name: 'p.png', size_bytes: 3 }] }));
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_notes', async r => {
    const req = r.request(), q = new URL(req.url()).searchParams;
    const pick = x => (!q.get('kind') || 'eq.' + x.kind === q.get('kind')) && (!q.get('id') || 'eq.' + x.id === q.get('id'));
    if (req.method() === 'GET') return r.fulfill({ json: rows.filter(pick).slice(Number(q.get('offset') || 0)).map(x => structuredClone(x)) });
    if (req.method() === 'PATCH') { const body = req.postDataJSON(); const hit = rows.filter(pick); hit.forEach(x => Object.assign(x, structuredClone(body))); return r.fulfill({ json: hit.map(x => structuredClone(x)) }); }
    return r.fulfill({ status: 500, json: {} });
  });
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_note_folders', r => r.fulfill({ json: [] }));
  await page.route(SB + '/rest/v1/app_record_links?**', r => { const q = new URL(r.request().url()).searchParams; return q.has('note_id') ? r.fulfill({ json: [] }) : r.fallback(); });
  await page.route(u => u.origin === SB && u.pathname === '/functions/v1/basket-files', r => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, body: '' });
    return r.fulfill({ status: 200, contentType: 'image/png', body: PNG });
  });
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_note_board_links', r => r.fulfill({ json: [] }));
  // 서버 흉내: old면 parent_note 칸을 물으면 42703(적용 전). 부모는 둘 중 하나만(서버 check와 같음).
  const asksBranch = (q, body) => /(^|,)parent_note(,|$)/.test(q.get('select') || '') || (body && 'parent_note' in body);
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_note_board_texts', async r => {
    const req = r.request(), q = new URL(req.url()).searchParams, method = req.method(), body = method === 'GET' || method === 'DELETE' ? null : req.postDataJSON();
    textCalls.push({ method, query: Object.fromEntries(q), body });
    if (old && asksBranch(q, body)) return r.fulfill({ status: 400, json: { code: '42703', message: 'column app_note_board_texts.parent_note does not exist' } });
    const strip = t => (old ? Object.fromEntries(Object.entries(t).filter(([k]) => k !== 'parent_note')) : t);
    if (body && body.parent_id && body.parent_note) return r.fulfill({ status: 400, json: { code: '23514', message: 'app_note_board_texts_parent_one_check' } });
    if (method === 'GET') return r.fulfill({ json: textRows.map(t => structuredClone(strip(t))) });
    if (method === 'POST') { const saved = { ...DEF, id: `T${textCalls.length}`, ...body }; delete saved.workspace_id; textRows.push(saved); return r.fulfill({ status: 201, json: [structuredClone(strip(saved))] }); }
    if (method === 'PATCH') { const hit = textRows.find(t => 'eq.' + t.id === q.get('id')); Object.assign(hit, body); return r.fulfill({ json: [structuredClone(strip(hit))] }); }
    if (method === 'DELETE') { const id = q.get('id')?.slice(3); for (let i = textRows.length - 1; i >= 0; i--) if (textRows[i].id === id) textRows.splice(i, 1); return r.fulfill({ json: [] }); }
    return r.fulfill({ status: 500, json: {} });
  });
  await openBoard(page, rows.length);
  return { errors, textCalls, textRows, rows };
}
async function openBoard(page, cards = 1) {
  await page.evaluate(() => window.KPTURouter.go('basket'));
  await chooseBasketKind(page, 'note');
  await page.locator('.nv-switch [data-note-view="board"]').click();
  await expect(page.locator('[data-note-board] [data-nb-card]')).toHaveCount(cards);
}
const node = (page, text) => page.locator('[data-nb-texts] [data-nb-text]').filter({ has: page.locator('.nb-tx', { hasText: new RegExp(`^${text}$`) }) });
const byId = (page, id) => page.locator(`[data-nb-texts] [data-nb-text="${id}"]`);
const editor = page => page.locator('[data-nb-text-edit]');
const branches = page => page.locator('[data-nb-branches] path');
const rowBy = (rows, body) => rows.find(t => t.body === body);
async function box(l) { for (let i = 0; i < 20; i++) { const b = await l.boundingBox({ timeout: 2000 }).catch(() => null); if (b) return b; await new Promise(r => setTimeout(r, 50)); } return null; }
async function center(l) { const b = await box(l); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; }
async function diag(page) {
  return page.evaluate(() => ({ log: window.__log.slice(-80), active: (document.activeElement?.outerHTML || '').slice(0, 300), texts: [...document.querySelectorAll('[data-nb-texts] [data-nb-text]')].map(e => e.dataset.nbText + ':' + e.className + ':' + (e.querySelector('.nb-tx')?.textContent || '')), toasts: [...document.querySelectorAll('[role=status],[role=alert],[aria-live]')].map(e => e.textContent.trim()).filter(Boolean), url: location.href, menus: [...document.querySelectorAll('[popover]:popover-open, dialog[open], [role=dialog]:not([hidden])')].map(e => e.id + '.' + e.className) }));
}
async function writeAndEnter(page, text) { try { await expect(editor(page)).toBeFocused(); } catch (e) { throw new Error('DIAG ' + text + ' ' + JSON.stringify({ ...(await diag(page)), errors: page.__errors, console: page.__cons }, null, 1)); } await page.keyboard.type(text); await page.keyboard.press('Enter'); }

for (let i = 0; i < 64; i++) test(`진단 ${i}: B6 PC 글자에서 Tab (1280)`, async ({ page }) => {
  const { errors, textRows } = await fixture(page, 1280, { seed: [{ id: 'lab', board_id: BID, body: '글자 뿌리', x: 520, y: 160, kind: 'label', shape: 'plain', z: 1 }] });
  const tools = page.locator('.nb-tools');
  await expect(tools.getByRole('button', { name: '+ 주제' })).toHaveCount(0);
  await expect(page.locator('[data-nb-add-text]')).toHaveText('+ 상자');
  await expect(page.locator('[data-note-board]')).not.toContainText('주제');
  // [+ 상자] 한 번 = 바로 글쓰기 → Enter = 저장(kind topic 그대로).
  await page.locator('[data-nb-add-text]').click();
  await expect(editor(page)).toHaveAttribute('aria-label', '새 상자');
  await writeAndEnter(page, '첫 상자');
  await expect.poll(() => rowBy(textRows, '첫 상자')?.kind).toBe('topic');
  // 도형 ▾ 네모 → 고른 채 Tab = 하위 칸(네모 그대로) + 가지 선.
  await page.locator('[data-nb-insert-open="shape"]').click();
  await page.locator('[data-nb-add-shape="rect"]').click();
  await expect.poll(() => textRows.filter(t => t.kind === 'shape').length).toBe(1);
  const shape = textRows.find(t => t.kind === 'shape');
  await byId(page, shape.id).locator('.nb-tx').focus();
  await page.keyboard.press('Tab');
  await expect(editor(page)).toHaveAttribute('aria-label', '새 가지');
  await writeAndEnter(page, '네모 아래');
  await expect.poll(() => rowBy(textRows, '네모 아래')).toMatchObject({ kind: 'shape', shape: 'rect', parent_id: shape.id, parent_note: null });
  await expect(node(page, '네모 아래')).toHaveAttribute('data-kind', 'shape');
  // 글자에서 Tab = 글자 하위, Enter(고른 채) = 같은 줄 형제.
  await byId(page, 'lab').locator('.nb-tx').focus();
  await page.keyboard.press('Tab');
  await writeAndEnter(page, '글자 아래');
  await expect.poll(() => rowBy(textRows, '글자 아래')).toMatchObject({ kind: 'label', parent_id: 'lab' });
  // 서버가 줄을 받은 것(위 poll)과 화면이 답을 받아 상자를 저장됨으로 바꾼 것은 다른 때다. 저장 중(nb-pending) 상자는 Tab·Enter를 받지 않으므로
  // (note-board.js 생각 지도 키 — 저장 전 상자 id로 형제를 만들지 않음) 화면에서 저장이 끝난 뒤에 고른다(CI 부하에서 답 처리가 늦으면 Enter가 버려지던 경합).
  await expect(node(page, '글자 아래')).not.toHaveClass(/nb-pending/);
  await node(page, '글자 아래').locator('.nb-tx').focus();
  await page.keyboard.press('Enter');
  await writeAndEnter(page, '글자 형제');
  await expect.poll(() => rowBy(textRows, '글자 형제')).toMatchObject({ kind: 'label', parent_id: 'lab' });
  await expect(branches(page)).toHaveCount(3);
  // 하위 칸은 부모 오른쪽에(자동 배치).
  const p = await box(byId(page, 'lab')), c = await box(node(page, '글자 아래'));
  expect(c.x).toBeGreaterThan(p.x + p.width);
  expect(errors).toEqual([]);
});

