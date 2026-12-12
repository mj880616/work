import { test, expect } from '@playwright/test';
import { openNoteFiles } from './helpers/note-files.mjs';
import { openHome } from './helpers/home-entry.mjs';
import { basketKindButton, openKindMenu } from './helpers/basket-kind.mjs';
import { noteMenuAction } from './helpers/note-menu.mjs';
import { edCmd } from './helpers/ed-tools.mjs';
// NOTE-첨부다시넣기: 본문에서 지운 그림을 파일 목록 ⋯ [본문에 넣기]로 다시 넣는다(새 업로드·새 첨부 없이 drive:<id> 참조만, 첨부 수 그대로).
// 그리고 노트 첨부 개수 상한(20)이 없어졌고, 올리기가 막히면 이유가 화면에 일상어로 보인다. 폰 412 터치·PC 1280. 합성 데이터만.
test.use({hasTouch: true});
const SB = 'https://xmlkxfjeagycwttklxjw.supabase.co';
const at = '2026-10-22T01:00:00Z';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const att = (id, name, mime = 'image/png') => ({drive_file_id: id, file_name: name, mime_type: mime, size_bytes: PNG.length});
const para = text => ({type: 'paragraph', attrs: {style: 'body'}, content: [{type: 'text', text}]});
async function fixture(page, width, {extra = 0, uploadError = null} = {}) {
  await page.setViewportSize({width, height: 900});
  const attachments = [att('pic_a', '가.png'), att('pic_b', '나.png'), att('doc_c', '다.pdf', 'application/pdf'), ...Array.from({length: extra}, (_, i) => att('more_' + i, `덤${i}.png`))];
  const notes = [{id: 'n-1', workspace_id: 'w', kind: 'note', title: '다시 넣기 노트', raw_text: '본문 첫 줄', occurred_at: at, created_at: at, updated_at: '2026-10-22T02:00:00Z', archived_at: null, ai_export_allowed: true, attachments, metadata: {}, doc: {type: 'doc', content: [para('본문 첫 줄')]}}];
  const writes = [], uploads = []; let stamp = 10;
  await openHome(page);
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_notes', async r => {
    const req = r.request(), q = new URL(req.url()).searchParams, method = req.method();
    const pick = row => (!q.get('kind') || 'eq.' + row.kind === q.get('kind')) && (!q.get('id') || 'eq.' + row.id === q.get('id'));
    if (method === 'GET') { if (q.get('metadata')) return r.fulfill({json: []}); return r.fulfill({json: notes.filter(pick).slice(Number(q.get('offset') || 0)).map(x => structuredClone(x))}); }
    if (method === 'PATCH') { const body = req.postDataJSON(); writes.push({query: Object.fromEntries(q), body}); const hit = notes.filter(pick); for (const row of hit) Object.assign(row, body); return r.fulfill({json: hit.map(x => structuredClone(x))}); }
    return r.fulfill({status: 500, json: {}});
  });
  await page.route(SB + '/rest/v1/app_record_links?**', r => new URL(r.request().url()).searchParams.has('note_id') ? r.fulfill({json: []}) : r.fallback());
  await page.route(SB + '/functions/v1/basket-files**', r => {
    const url = new URL(r.request().url());
    if (url.searchParams.get('action') === 'photo') return r.fulfill({status: 200, headers: {'content-type': 'image/png'}, body: PNG});
    if (url.searchParams.get('action')?.startsWith('ocr-')) return r.fulfill({status: 404, json: {ok: false}});
    if (uploadError) return r.fulfill({status: uploadError.status, json: {error: 'x', code: uploadError.code}});
    const raw = r.request().postDataBuffer()?.toString('latin1') || '';
    const name = Buffer.from(raw.match(/filename="([^"]*)"/)?.[1] || '', 'latin1').toString('utf8');
    uploads.push(name);
    const row = notes[0];
    row.attachments = [...row.attachments, att('new_' + uploads.length, name)];
    row.updated_at = `2026-10-22T05:00:${String(stamp++).padStart(2, '0')}Z`;
    return r.fulfill({json: {ok: true, note_id: row.id, attachments: row.attachments}});
  });
  await page.evaluate(() => window.KPTURouter.go('basket'));
  await openKindMenu(page, 'note'); await basketKindButton(page, 'note').click();
  await page.locator('[data-note-row="n-1"]').click();
  await noteMenuAction(page, 'data-note-edit', {width});
  await expect(page.locator('[data-note-detail] [data-note-body-field] .ProseMirror')).toBeVisible();
  await openNoteFiles(page);
  return {notes, writes, uploads};
}
const fileMenu = (page, id) => page.locator(`[data-note-file-more="${id}"]`);
for (const width of [412, 1280]) {
  test(`본문에서 지운 그림을 ⋯ [본문에 넣기]로 다시 넣는다 — 첨부 수 그대로, 저장 뒤에도 유지 ${width}`, async ({page}) => {
    const f = await fixture(page, width);
    const field = page.locator('[data-note-detail] [data-note-body-field] .ProseMirror');
    await expect(field.locator('img.ed-photo-img')).toHaveCount(0);
    await fileMenu(page, 'pic_a').click();
    await page.locator('#noteDocMenu [data-note-file-insert]').click();
    await expect(field.locator('img.ed-photo-img')).toHaveCount(1);
    // 그림이 아닌 파일 메뉴에는 없다.
    await fileMenu(page, 'doc_c').click();
    await expect(page.locator('#noteDocMenu [data-note-file-rename]')).toBeVisible();
    await expect(page.locator('#noteDocMenu [data-note-file-insert]')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.locator('[data-note-detail] [data-note-save]').click();
    await expect(page.locator('#toast')).toContainText('노트를 저장했습니다.');
    expect(f.writes).toHaveLength(1);
    expect(f.writes[0].body.attachments ?? f.notes[0].attachments).toHaveLength(3);
    expect(JSON.stringify(f.writes[0].body.doc)).toContain('"src":"drive:pic_a"');
    expect(f.uploads).toEqual([]);
    expect(f.notes[0].attachments).toHaveLength(3);
    // 저장한 뒤 읽기 화면에서도 그 그림이 본문에 보이고, 첨부 줄은 그대로다.
    await expect(page.locator('[data-note-detail] [data-basket-read-text] img.ed-photo-img')).toHaveCount(1);
    await expect(page.locator('[data-note-detail] [data-note-file]')).toHaveCount(3);
  });
  test(`첨부가 20개를 넘어도 올려진다 (한도 없음) ${width}`, async ({page}) => {
    const f = await fixture(page, width, {extra: 18}); // 3 + 18 = 21개
    expect(f.notes[0].attachments).toHaveLength(21);
    const box = page.locator('[data-note-detail] [data-note-body-field]');
    await box.locator('.ProseMirror').click();
    const chooser = page.waitForEvent('filechooser');
    await edCmd(box, 'photo');
    await (await chooser).setFiles([{name: '스물두번째.png', mimeType: 'image/png', buffer: PNG}]);
    await expect(box.locator('img.ed-photo-img')).toHaveCount(1);
    // PHOTO-넣기빠르게: 사진은 먼저 보이고 올리기는 뒤에서 끝난다.
    await expect.poll(() => f.uploads).toEqual(['스물두번째.png']);
    await expect.poll(() => f.notes[0].attachments.length).toBe(22);
  });
  test(`본문에 사진 25장을 한꺼번에 넣어도 20장에서 멈추지 않고 저장·읽기가 된다 ${width}`, async ({page}) => {
    const f = await fixture(page, width);
    const box = page.locator('[data-note-detail] [data-note-body-field]');
    await box.locator('.ProseMirror').click();
    const chooser = page.waitForEvent('filechooser');
    await edCmd(box, 'photo');
    const names = Array.from({length: 25}, (_, i) => `사진${String(i + 1).padStart(2, '0')}.png`);
    await (await chooser).setFiles(names.map(name => ({name, mimeType: 'image/png', buffer: PNG})));
    await expect(box.locator('img.ed-photo-img')).toHaveCount(25, {timeout: 20000});
    await expect(page.locator('body')).not.toContainText('장까지 넣을 수 있어요');
    // PHOTO-넣기빠르게: 25장은 먼저 다 보이고 올리기는 뒤에서(3장까지 함께) 끝난다. 저장은 기다리지 않고 창을 닫으며(S87-05), 다 올라가면 글의 자리가 채워진다.
    await page.locator('[data-note-detail] [data-note-save]').click();
    await expect(page.locator('#toast')).toContainText('노트를 저장했습니다.', {timeout: 30000});
    await expect.poll(() => f.uploads.slice().sort(), {timeout: 60000}).toEqual(names); // 요청 3669 2단계: 3장까지 함께 올라가 끝나는 차례는 정해져 있지 않다(25장 모두 한 번씩)
    await expect.poll(() => (JSON.stringify(f.writes.at(-1).body.doc).match(/"src":"drive:new_/g) || []).length, {timeout: 60000}).toBe(25);
    expect(f.notes[0].attachments).toHaveLength(28);
    expect((JSON.stringify(f.writes.at(-1).body.doc).match(/"src":"drive:new_/g) || []).length).toBe(25);
    expect(JSON.stringify(f.writes.at(-1).body.doc)).not.toContain('blob:');
    await expect(page.locator('[data-note-detail] [data-basket-read-text] img.ed-photo-img')).toHaveCount(25);
    await expect(page.locator('[data-note-detail] [data-note-file]')).toHaveCount(28);
  });
  test(`올리기가 막히면 이유가 화면에 일상어로 보인다 ${width}`, async ({page}) => {
    await fixture(page, width, {uploadError: {status: 400, code: 'file_empty'}});
    const box = page.locator('[data-note-detail] [data-note-body-field]');
    await box.locator('.ProseMirror').click();
    const chooser = page.waitForEvent('filechooser');
    await edCmd(box, 'photo');
    await (await chooser).setFiles([{name: '빈.png', mimeType: 'image/png', buffer: PNG}]);
    await expect(page.locator('body')).toContainText('빈 파일은 올릴 수 없어요.');
  });
}
