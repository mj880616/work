import {test, expect} from '@playwright/test';
import {openHome} from './helpers/home-entry.mjs';
import {basketKindButton, openKindMenu} from './helpers/basket-kind.mjs';
import {noteMenuAction} from './helpers/note-menu.mjs';
import {openNoteFiles} from './helpers/note-files.mjs';
import {edWin, edWinText, noteField} from './helpers/note-editor.mjs';
// DUP1 A(요청 #3969): 노트 쓰기 창에 넣은 파일이 내 작업공간에 이미 있으면 '이미 있는 자료예요' 안내가
// 진한 [있는 자료 붙이기] · 보조 [그래도 업로드] · 글자 단추 [올리지 않기]로 뜬다. [있는 자료 붙이기]면 첨부 줄은 '있는 자료'로 남고,
// 저장하면 파일을 다시 올리지 않고(basket-files 업로드 0번) 그 자료의 Drive 파일이 노트 첨부 한 칸으로 붙어 노트에서 열린다.
// 붙일 칸은 서버(소유자 RLS 흉내 — 내 작업공간 줄만)에서 그 자료 줄을 다시 읽어 만든다.
const SB = 'https://xmlkxfjeagycwttklxjw.supabase.co';
test.use({hasTouch: true});
const at = '2026-12-01T01:00:00Z';
const PDF = Buffer.alloc(4096, 1);
const DOC = '66666666-6666-4666-8666-666666666666';

async function fixture(page, width) {
  await page.setViewportSize({width, height: 900});
  const errors = [], uploads = [], patches = [], docReads = [];
  page.on('pageerror', e => errors.push(e.message));
  const notes = [{id: 'n-text', workspace_id: 'w', kind: 'note', title: '글 노트', raw_text: '본문 첫 줄', occurred_at: at, created_at: at, updated_at: '2026-12-01T02:00:00Z', archived_at: null, ai_export_allowed: true, attachments: [], metadata: {}}];
  await openHome(page);
  let stamp = 10;
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_notes', async r => {
    const req = r.request(), q = new URL(req.url()).searchParams, method = req.method();
    if (q.get('attachments')) return r.fulfill({json: []}); // 같은 자료 찾기의 노트 첨부 쪽: 없음
    const pick = row => (!q.get('kind') || 'eq.' + row.kind === q.get('kind')) && (!q.get('id') || 'eq.' + row.id === q.get('id')) && (!q.get('updated_at') || 'eq.' + row.updated_at === q.get('updated_at')) && (!q.get('workspace_id') || q.get('workspace_id') === 'eq.w');
    if (method === 'GET') { if (q.get('metadata')) return r.fulfill({json: []}); return r.fulfill({json: notes.filter(pick).slice(Number(q.get('offset') || 0))}); }
    if (method === 'POST') {
      const body = req.postDataJSON();
      const row = {id: 'new-' + (notes.length), occurred_at: at, created_at: at, updated_at: `2026-12-01T04:00:${String(stamp++).padStart(2, '0')}Z`, archived_at: null, ai_export_allowed: true, attachments: [], metadata: {}, ...body};
      notes.unshift(row); return r.fulfill({status: 201, json: [row]});
    }
    if (method === 'PATCH') {
      const body = req.postDataJSON(); patches.push({query: Object.fromEntries(q), body});
      const hit = notes.filter(pick); for (const row of hit) Object.assign(row, body);
      return r.fulfill({json: hit});
    }
    return r.fulfill({status: 500, json: {}});
  });
  await page.route(SB + '/rest/v1/app_record_links?**', r => new URL(r.request().url()).searchParams.has('note_id') ? r.fulfill({json: []}) : r.fallback());
  // 내 작업공간 자료실에 같은 이름·같은 크기 자료 하나(Drive 파일 drive_doc_a). 남의 작업공간 조건이면 아무것도 돌려주지 않는다.
  await page.route('**/rest/v1/app_documents?**', r => {
    const url = decodeURIComponent(r.request().url());
    const mine = /workspace_id=eq\.w(&|$)/.test(url);
    const row = {id: DOC, title: '가 자료', file_name: '가 자료.pdf', file_size: PDF.length, file_id: 'drive_doc_a', mime_type: 'application/pdf', created_at: '2026-11-30T01:00:00Z'};
    if (url.includes('file_name=in.')) return r.fulfill({json: mine && url.includes('"가 자료.pdf"') ? [row] : []});
    if (url.includes(`id=eq.${DOC}`)) { docReads.push(url); return r.fulfill({json: mine ? [row] : []}); }
    return r.fallback();
  });
  await page.route('**/rest/v1/app_library_folder_items?**', r => r.fulfill({json: []}));
  await page.route('**/rest/v1/app_library_folders?**', r => r.fulfill({json: []}));
  await page.route('**/rest/v1/app_task_attachments?**', r => r.fulfill({json: []}));
  await page.route(SB + '/functions/v1/basket-files**', r => {
    const raw = r.request().postDataBuffer()?.toString('utf8') || '';
    const noteId = raw.match(/name="note_id"\r\n\r\n([^\r]+)/)?.[1], name = raw.match(/filename="([^"]*)"/)?.[1];
    uploads.push({noteId, name});
    const row = notes.find(n => n.id === noteId);
    row.attachments = [...row.attachments, {drive_file_id: 'up_' + uploads.length, file_name: name, mime_type: 'application/pdf', size_bytes: 8192}];
    row.updated_at = `2026-12-01T05:00:${String(stamp++).padStart(2, '0')}Z`;
    return r.fulfill({json: {ok: true, note_id: row.id, attachments: row.attachments}});
  });
  await page.evaluate(() => window.KPTURouter.go('basket'));
  await openKindMenu(page, 'note'); await basketKindButton(page, 'note').click();
  await expect(page.locator('[data-note-row="n-text"]')).toBeVisible();
  return {notes, uploads, patches, docReads, errors};
}

async function askAndAttach(page, input) {
  await input.setInputFiles([{name: '가 자료.pdf', mimeType: 'application/pdf', buffer: PDF}, {name: '나 자료.pdf', mimeType: 'application/pdf', buffer: Buffer.alloc(8192, 2)}]);
  const ask = page.locator('.kptu-ask.same-file-ask');
  await expect(ask).toBeVisible();
  await expect(ask.locator('.kptu-ask-text')).toHaveText('이미 있는 자료예요');
  await expect(ask.locator('.kptu-ask-note')).toHaveText('나머지 1개는 바로 올려요');
  // 단추: 글자 단추 [올리지 않기] · 보조 [그래도 업로드] · 진한 [있는 자료 붙이기]
  await expect(ask.getByRole('button', {name: '올리지 않기'})).toHaveClass(/row-act/);
  await expect(ask.getByRole('button', {name: '그래도 업로드'})).toHaveClass(/secondary/);
  await expect(ask.getByRole('button', {name: '있는 자료 붙이기'})).toHaveClass(/primary/);
  await ask.getByRole('button', {name: '있는 자료 붙이기'}).click();
  await expect(ask).toHaveCount(0);
}
async function expectOpens(page, noteId) {
  const detail = page.locator('[data-note-detail]');
  await openNoteFiles(page);
  await expect(detail.getByRole('link', {name: '가 자료.pdf Drive에서 열기'})).toHaveAttribute('href', 'https://drive.google.com/file/d/drive_doc_a/view');
  await expect(detail.locator('[data-note-attachments] .file-line')).toHaveCount(2);
}

for (const width of [412, 1280]) {
  test(`새 노트 쓰기 창: [있는 자료 붙이기] → 다시 올리지 않고 붙고, 저장 뒤 노트에서 열림 ${width}`, async ({page}) => {
    const f = await fixture(page, width);
    await page.evaluate(async () => { const {openNoteWindow} = await import('/app/note-window.js'); openNoteWindow({title: '새 노트'}); });
    const w = edWin(page); await expect(w).toBeVisible();
    await askAndAttach(page, w.locator('#edwNoteAttach'));
    const rows = w.locator('[data-edw-attach] [data-basket-file]');
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0)).toContainText('가 자료.pdf'); await expect(rows.nth(0).locator('.library-upload-state')).toHaveText('있는 자료');
    await expect(rows.nth(1).locator('.library-upload-state')).toHaveText('대기');
    await edWinText(page).click(); await page.keyboard.insertText('붙인 노트');
    await w.locator('[data-edw-save]').click();
    await expect(w).toHaveCount(0);
    const made = () => f.notes.find(n => n.raw_text === '붙인 노트');
    await expect.poll(() => made()?.attachments?.length).toBe(2);
    // 같은 자료는 다시 올리지 않았다: 업로드는 새 파일 하나뿐.
    expect(f.uploads).toEqual([{noteId: made().id, name: '나 자료.pdf'}]);
    expect(made().attachments[0]).toEqual({drive_file_id: 'drive_doc_a', file_name: '가 자료.pdf', mime_type: 'application/pdf', size_bytes: PDF.length});
    // 붙일 칸은 서버에서 그 자료 줄을 내 작업공간 조건으로 다시 읽어 만들었다.
    expect(f.docReads.length).toBeGreaterThanOrEqual(1);
    expect(f.docReads.every(u => /workspace_id=eq\.w(&|$)/.test(u))).toBe(true);
    const patch = f.patches.find(p => p.body.attachments);
    expect(patch.query).toMatchObject({id: 'eq.' + made().id, workspace_id: 'eq.w', kind: 'eq.note'});
    expect(patch.query.updated_at).toMatch(/^eq\./);
    // 저장한 노트를 열면 붙인 자료가 첨부로 보이고 Drive에서 열린다.
    await page.evaluate(() => window.KPTURouter.go('home'));
    await page.evaluate(() => window.KPTURouter.go('basket'));
    await openKindMenu(page, 'note'); await basketKindButton(page, 'note').click();
    await page.locator(`[data-note-row="${made().id}"]`).click();
    await expectOpens(page, made().id);
    expect(f.errors).toEqual([]);
  });

  test(`노트 큰 창에서 수정: [있는 자료 붙이기] → 저장 뒤 노트 첨부로 열림, 업로드 한 번(새 파일만) ${width}`, async ({page}) => {
    const f = await fixture(page, width);
    await page.locator('[data-note-row="n-text"]').click();
    await noteMenuAction(page, 'data-note-edit', {width});
    await expect(noteField(page)).toBeVisible();
    await page.locator('[data-note-detail] [data-note-big-write]').click();
    const w = edWin(page); await expect(w).toBeVisible();
    await askAndAttach(page, w.locator('#edwNoteEditAttach'));
    await expect(w.locator('[data-edw-attach] [data-basket-file]').nth(0).locator('.library-upload-state')).toHaveText('있는 자료');
    await w.locator('[data-edw-save]').click();
    await expect.poll(() => f.notes.find(n => n.id === 'n-text').attachments.length).toBe(2);
    expect(f.uploads).toEqual([{noteId: 'n-text', name: '나 자료.pdf'}]);
    expect(f.notes.find(n => n.id === 'n-text').attachments.map(a => a.drive_file_id)).toEqual(['drive_doc_a', 'up_1']);
    await w.locator('[data-close="edWindow"]').click();
    await expect(w).toHaveCount(0);
    await expectOpens(page, 'n-text');
    expect(f.errors).toEqual([]);
  });
}
