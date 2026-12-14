import { test, expect } from '@playwright/test';
import { openHome } from './helpers/home-entry.mjs';
import { chooseBasketKind } from './helpers/basket-kind.mjs';
import { openNoteFolderMenu } from './helpers/note-row-menu.mjs';

// WORKNOTE PR-2(요청 4393, 설계 docs/design/work-notes-library.md 4절 (다)): 노트 화면의 '업무 자료 거울 폴더'.
// 거울 폴더(서버 표시 record_role work)는 흐린 '업무 자료' 표시 · 메뉴 항목은 그대로 + [업무 자료에서 열기] · 이름·옮기기·색·지우기·새 폴더 저장은
// 노트 폴더 표 직접 쓰기가 아니라 서버 함수 app_note_work_folder_edit(판 확인) · 판이 다르면 '다른 곳에서 바뀌었어요' 뒤 다시 불러옴 ·
// 지우기는 업무 자료와 같은 질문 '이 폴더 안 노트 N개도 함께 삭제할까요?' · 표시 없는 맨 위 폴더 ⋯ [업무 자료 폴더와 맞추기]. 이름·글은 모두 지어낸 것.
test.use({ hasTouch: true });
const SB = 'https://xmlkxfjeagycwttklxjw.supabase.co';
const U = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const R = U(1), W1 = U(2), W2 = U(3), P = U(4), L1 = U(12), L2 = U(13);
const T = '2026-10-01T00:00:00Z';
const FOLDERS = () => [
  { id: R, workspace_id: 'w', parent_id: null, name: '업무 메모', sort_order: 1, created_at: T, record_role: 'work_root', record_ref: null },
  { id: W1, workspace_id: 'w', parent_id: R, name: '가 자료', sort_order: 1, created_at: T, record_role: 'work', record_ref: L1 },
  { id: W2, workspace_id: 'w', parent_id: W1, name: '가 하위', sort_order: 1, created_at: T, record_role: 'work', record_ref: L2 },
  { id: P, workspace_id: 'w', parent_id: null, name: '회의', sort_order: 2, created_at: T, record_role: null, record_ref: null },
];
const noteRow = (id, title, folder) => ({ id, workspace_id: 'w', kind: 'note', title, raw_text: title + ' 본문', occurred_at: T, created_at: T, updated_at: T, archived_at: null, ai_export_allowed: true, attachments: [], metadata: folder ? { folder_id: folder } : {} });

async function boot(page, width, { folders = FOLDERS(), changed = false } = {}) {
  await page.setViewportSize({ width, height: 900 });
  const errors = [], s = { folders, rpc: [], restWrites: [], follow: 0, changed, notesIn: 2, trashed: [] };
  page.on('pageerror', e => errors.push(e.message));
  await openHome(page);
  const notes = [noteRow('n1', '가 노트', W1), noteRow('n2', '나 노트', W2), noteRow('n3', '다 노트', null)];
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_notes', r => {
    if (r.request().method() === 'GET') return r.fulfill({ json: structuredClone(notes) });
    return r.fulfill({ status: 500, json: {} });
  });
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_note_folders', async r => {
    const req = r.request(), q = new URL(req.url()).searchParams;
    if (req.method() === 'GET') { const id = (q.get('id') || '').replace(/^eq\./, ''); return r.fulfill({ json: structuredClone(id ? s.folders.filter(f => f.id === id) : s.folders) }); }
    s.restWrites.push({ method: req.method(), url: req.url(), body: (() => { try { return req.postDataJSON(); } catch { return null; } })() });
    return r.fulfill({ status: 500, json: {} });
  });
  await page.route(SB + '/rest/v1/app_record_links?**', r => { const q = new URL(r.request().url()).searchParams; return q.has('note_id') ? r.fulfill({ json: [] }) : r.fallback(); });
  await page.route(`${SB}/rest/v1/rpc/app_note_work_folder_edit`, r => {
    const body = r.request().postDataJSON(); s.rpc.push(body);
    if (s.changed) return r.fulfill({ status: 400, json: { code: '40001', message: 'WORK_FOLDER_CHANGED' } });
    const f = s.folders.find(x => x.id === body.p_folder);
    if (body.p_action === 'rename') f.name = body.p_name;
    if (body.p_action === 'color') f.color = body.p_color;
    if (body.p_action === 'move') { f.parent_id = body.p_target; if (body.p_sort != null) f.sort_order = body.p_sort; }
    let folder_id = f.id;
    if (body.p_action === 'create') { folder_id = U(30 + s.rpc.length); s.folders.push({ id: folder_id, workspace_id: 'w', parent_id: f.id, name: body.p_name, sort_order: body.p_sort || 1, created_at: T, record_role: 'work', record_ref: U(40 + s.rpc.length) }); }
    if (body.p_action === 'trash') { const gone = [f.id]; for (let i = 0; i < gone.length; i++) for (const c of s.folders.filter(x => x.parent_id === gone[i])) gone.push(c.id); s.folders = s.folders.filter(x => !gone.includes(x.id)); s.trashed.push(f.record_ref); }
    return r.fulfill({ json: { ok: true, action: body.p_action, library_id: f.record_ref, folder_id, pending: false } });
  });
  await page.route(`${SB}/rest/v1/rpc/app_note_work_root_set`, r => {
    const body = r.request().postDataJSON(); s.rpc.push({ fn: 'work_root_set', ...body });
    const f = s.folders.find(x => x.id === body.p_folder); f.record_role = 'work_root';
    return r.fulfill({ json: { ok: true, on: true, made: 3, id: f.id } });
  });
  await page.route(`${SB}/rest/v1/rpc/app_library_folder_note_count`, r => r.fulfill({ json: { ok: true, id: r.request().postDataJSON().p_id, notes: s.notesIn, on: true } }));
  await page.route(`${SB}/rest/v1/rpc/app_trash_list`, r => r.fulfill({ json: s.trashed.map(id => ({ kind: 'library_folder', id, name: '가 자료', deleted_at: '2026-12-14T00:00:00Z' })) }));
  await page.route(u => u.pathname.endsWith('/functions/v1/workspace-drive'), r => { s.follow++; return r.fulfill({ json: { ok: true, pending: 0, more: false } }); });
  await page.evaluate(() => window.KPTURouter.go('basket'));
  await chooseBasketKind(page, 'note');
  await expect(page.locator('[data-nx-count]')).toHaveText('노트 · 3');
  return { errors, s };
}
const treeFolder = (page, id) => page.locator(`#noteRows [data-nx-folder="${id}"], [data-nx-tree] [data-nx-folder="${id}"]`).filter({ visible: true }).first();
async function openMenu(page, width, id) { await openNoteFolderMenu(page, id, { root: width >= 761 ? '[data-nx-tree]' : '#noteRows', tap: width < 761 }); }
const menu = page => page.locator('#noteDocMenu');
const answerText = async (page, value) => {
  const ask = page.locator('.kptu-ask'); await ask.waitFor({ state: 'visible' });
  await ask.locator('.kptu-ask-field').fill(value); await ask.locator('.kptu-ask-actions button').nth(1).click(); await ask.waitFor({ state: 'detached' });
};
const expandAll = async (page, ids, width = 1280) => {
  if (width < 761) { for (const id of ids) { const m = page.locator(`#noteRows [data-nx-open="${id}"]`).filter({ visible: true }).first(); if (await m.count()) await m.tap(); } return; }
  for (const id of ids) { const t = page.locator(`[data-nx-tree] [data-nx-tog="${id}"]`).filter({ visible: true }).first(); if (await t.count() && (await t.getAttribute('aria-label') || '').includes('펼치기')) await t.click(); }
};

for (const width of [1280, 412]) {
  test.describe(`노트 화면 업무 자료 거울 폴더 (${width}px)`, () => {
    test('거울 폴더는 흐린 업무 자료 표시, 보통 폴더는 표시 없음 · 메뉴에 [업무 자료에서 열기]', async ({ page }) => {
      const { errors } = await boot(page, width);
      await expandAll(page, [R], width);
      await expect(treeFolder(page, W1).locator('.ft-tag')).toHaveText('업무 자료');
      await expect(treeFolder(page, P).locator('.ft-tag')).toHaveCount(0);
      await openMenu(page, width, W1);
      await expect(menu(page).locator('[data-nx-open-work]')).toHaveText('업무 자료에서 열기');
      for (const k of ['data-nx-rename', 'data-nx-color', 'data-nx-move-folder', 'data-nx-delete-folder', 'data-nx-new-in']) await expect(menu(page).locator(`[${k}]`)).toHaveCount(1);
      await page.keyboard.press('Escape');
      await openMenu(page, width, P);
      await expect(menu(page).locator('[data-nx-open-work], [data-nx-work-on]')).toHaveCount(0); // 거울이 이미 켜져 있으면 맞추기 줄은 없다
      expect(errors).toEqual([]);
    });

    test('맨 위 업무 메모 폴더: 열기는 있고 옮기기·삭제는 처음부터 없다', async ({ page }) => {
      await boot(page, width);
      await openMenu(page, width, R);
      await expect(menu(page).locator('[data-nx-open-work]')).toHaveCount(1);
      await expect(menu(page).locator('[data-nx-move-folder], [data-nx-delete-folder]')).toHaveCount(0);
      await expect(menu(page).locator('[data-nx-rename]')).toHaveCount(1);
    });

    test('이름 바꾸기 = 서버 함수(판 확인 포함), 노트 폴더 표에는 직접 쓰지 않고, 드라이브 맞추기를 부탁한다', async ({ page }) => {
      const { errors, s } = await boot(page, width);
      await expandAll(page, [R], width);
      await openMenu(page, width, W1);
      await menu(page).locator('[data-nx-rename]').click();
      await answerText(page, '바뀐 자료');
      await expect.poll(() => s.rpc.length).toBe(1);
      expect(s.rpc[0]).toMatchObject({ p_folder: W1, p_action: 'rename', p_name: '바뀐 자료', p_base: { name: '가 자료', parent_id: R } });
      await expect(treeFolder(page, W1)).toContainText('바뀐 자료');
      await expect.poll(() => s.follow).toBeGreaterThan(0);
      expect(s.restWrites).toEqual([]);
      expect(errors).toEqual([]);
    });

    test('다른 곳에서 바뀐 폴더 저장은 \'다른 곳에서 바뀌었어요\' 알림 뒤 다시 불러온다', async ({ page }) => {
      const { errors, s } = await boot(page, width, { changed: true });
      await expandAll(page, [R], width);
      await openMenu(page, width, W1);
      await menu(page).locator('[data-nx-rename]').click();
      s.folders.find(f => f.id === W1).name = '다른 곳에서 바꾼 이름'; // 다른 기기가 먼저 바꿈
      await answerText(page, '내가 바꾼 이름');
      await expect(page.locator('#toast, .kptu-toast, [role="status"]').filter({ hasText: '다른 곳에서 바뀌었어요' }).first()).toBeVisible();
      await expect(treeFolder(page, W1)).toContainText('다른 곳에서 바꾼 이름');
      expect(s.restWrites).toEqual([]);
      expect(errors).toEqual([]);
    });

    test('거울 폴더 안 새 폴더 = 서버 함수 create(노트 폴더 표 POST 없음)', async ({ page }) => {
      const { s } = await boot(page, width);
      await expandAll(page, [R], width);
      await openMenu(page, width, W1);
      await menu(page).locator('[data-nx-new-in]').click();
      await answerText(page, '새 하위');
      await expect.poll(() => s.rpc.length).toBe(1);
      expect(s.rpc[0]).toMatchObject({ p_folder: W1, p_action: 'create', p_name: '새 하위' });
      expect(s.restWrites).toEqual([]);
    });

    test('지우기: 노트 N개가 있으면 \'이 폴더 안 노트 N개도 함께 삭제할까요?\' → [함께 삭제]는 서버 함수 trash(노트도), 폴더 DELETE 없음', async ({ page }) => {
      const { s } = await boot(page, width);
      await expandAll(page, [R], width);
      await openMenu(page, width, W1);
      await menu(page).locator('[data-nx-delete-folder]').click();
      const ask = page.locator('.kptu-ask');
      await expect(ask.locator('.kptu-ask-text')).toHaveText('이 폴더 안 노트 2개도 함께 삭제할까요?');
      await expect(ask.locator('.kptu-ask-actions button')).toHaveText(['함께 삭제', '노트는 남기기', '취소']);
      await ask.getByRole('button', { name: '함께 삭제' }).click();
      await expect.poll(() => s.rpc.length).toBe(1);
      expect(s.rpc[0]).toMatchObject({ p_folder: W1, p_action: 'trash', p_notes: 'trash' });
      expect(s.restWrites).toEqual([]);
      await expect(page.locator('[data-nx-folder="' + W1 + '"]')).toHaveCount(0);
    });

    test('지우기 [노트는 남기기] = keep, [취소] = 아무 일 없음', async ({ page }) => {
      const { s } = await boot(page, width);
      await expandAll(page, [R], width);
      await openMenu(page, width, W1);
      await menu(page).locator('[data-nx-delete-folder]').click();
      await page.locator('.kptu-ask').getByRole('button', { name: '취소' }).click();
      expect(s.rpc).toEqual([]);
      await openMenu(page, width, W1);
      await menu(page).locator('[data-nx-delete-folder]').click();
      await page.locator('.kptu-ask').getByRole('button', { name: '노트는 남기기' }).click();
      await expect.poll(() => s.rpc.length).toBe(1);
      expect(s.rpc[0]).toMatchObject({ p_action: 'trash', p_notes: 'keep' });
    });

    test('[업무 자료에서 열기]는 업무 자료 화면으로 간다', async ({ page }) => {
      await boot(page, width);
      await expandAll(page, [R], width);
      await openMenu(page, width, W1);
      await menu(page).locator('[data-nx-open-work]').click();
      await expect.poll(() => page.evaluate(() => window.KPTURouter.current)).toBe('library');
    });

    test('표시 없는 맨 위 폴더: [업무 자료 폴더와 맞추기] → 서버 함수 하나, 맞춘 뒤에는 그 줄이 없다', async ({ page }) => {
      const folders = FOLDERS().filter(f => f.record_role === null || f.id === P).map(f => ({ ...f, parent_id: null }));
      const { s } = await boot(page, width, { folders: folders.map(f => ({ ...f, record_role: null })) });
      await openMenu(page, width, P);
      await expect(menu(page).locator('[data-nx-work-on]')).toHaveText('업무 자료 폴더와 맞추기');
      await menu(page).locator('[data-nx-work-on]').click();
      await page.locator('.kptu-ask').getByRole('button', { name: '맞추기' }).click();
      await expect.poll(() => s.rpc.length).toBe(1);
      expect(s.rpc[0]).toMatchObject({ fn: 'work_root_set', p_folder: P, p_on: true });
      expect(s.restWrites).toEqual([]);
    });
  });
}

// 거울 폴더 끌기·옮기기 규칙: 거울 폴더는 거울 나무 안에서만, 보통 폴더는 거울 나무 안으로 못 들어간다(서버 거절과 같은 규칙 — 화면이 먼저 막는다).
test('옮길 곳 고르기: 거울 폴더는 거울 나무 밖(폴더 없음·보통 폴더)으로 못 옮기고 까닭을 보인다', async ({ page }) => {
  await boot(page, 1280);
  await expandAll(page, [R, W1], 1280);
  await openMenu(page, 1280, W2);
  await menu(page).locator('[data-nx-move-folder]').click();
  const sheet = page.locator('.fd-sheet, [data-folder-sheet], .folder-dest-sheet').first();
  await expect(sheet).toBeVisible();
  await sheet.getByText('회의', { exact: true }).click(); // 거울 나무 밖의 보통 폴더를 고르면 까닭이 보이고 [여기에 옮기기]는 눌리지 않는다
  await expect(sheet).toContainText('업무 자료 폴더는 업무 메모 안에서만 옮길 수 있어요');
  await expect(sheet.getByRole('button', { name: '여기에 옮기기' })).toBeDisabled();
});
