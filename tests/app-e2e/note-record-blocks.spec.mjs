// NTR2 기록 노트(요청 #3984, docs/design/note-records-stage2.md): 서버가 조직 기록과 맞추는 날짜 줄·상세 블록을 노트가 읽기 전용으로 보인다.
// 읽기: 날짜 칩 + 한 줄, 상세. 고치기: 날짜 줄·상세는 고르기만 되고(지우기·글 넣기 안 됨) 사람 글은 그대로 고치며, 저장하면 기록 블록은
// 읽은 그대로(서버 지킴이가 글자 그대로 비교) 보낸다. 가짜 서버, 합성 노트만('A 조직'). PC 1280·폰 412.
import {test, expect} from '@playwright/test';
import {openHome} from './helpers/home-entry.mjs';
import {chooseBasketKind, openForget} from './helpers/basket-kind.mjs';
import {pickBasketView} from './helpers/forget-view.mjs';
import {noteMenuAction} from './helpers/note-menu.mjs';
import {noteField} from './helpers/note-editor.mjs';

const SB = 'https://xmlkxfjeagycwttklxjw.supabase.co';
const ID = 'b4000000-0000-4000-8000-000000000001', RID = 'dddddddd-0000-4000-8000-000000000002', RID1 = 'dddddddd-0000-4000-8000-000000000001';
const at = '2026-12-05T01:00:00Z';
const line = {type: 'record_line', attrs: {rid: RID, date: '2026-12-05', at: '2026-12-05T01:00:00.000000Z'},
  content: [{type: 'text', text: '둘째 기록'}, {type: 'hard_break'}, {type: 'text', text: '둘째 줄'}]};
const detail = {type: 'record_detail', attrs: {rid: RID}, content: [{type: 'paragraph', attrs: {style: 'body2'}, content: [{type: 'text', text: '상세 글'}]}]};
const line1 = {type: 'record_line', attrs: {rid: RID1, date: '2026-12-01', at: '2026-12-01T01:00:00.000000Z'}, content: [{type: 'text', text: '첫 기록'}]};
const mine = {type: 'paragraph', attrs: {style: 'body2'}, content: [{type: 'text', text: '사람 글'}]};
const note = () => ({id: ID, workspace_id: 'w', kind: 'note', title: 'A 조직', raw_text: '둘째 기록\n둘째 줄\n상세 글\n사람 글\n첫 기록',
  doc: {v: 'ed1', doc: {type: 'doc', content: [line, detail, mine, line1]}}, occurred_at: at, created_at: at, updated_at: at,
  ai_export_allowed: true, attachments: [], metadata: {}, parent_note_id: null, deleted_at: null,
  record_kind: 'org', record_ref: 'aaaaaaaa-0000-4000-8000-000000000001', record_props: {organization_name: 'A 조직'}});

async function fixture(page) {
  const errors = [], patches = [];
  page.on('pageerror', e => errors.push(e.message));
  const db = [note()];
  await openHome(page, {});
  await page.route(`${SB}/rest/v1/app_notes**`, r => {
    const req = r.request(), q = new URL(req.url()).searchParams, id = q.get('id')?.slice(3);
    if (req.method() === 'GET') {
      if (q.get('kind') && q.get('kind') !== 'eq.note') return r.fulfill({json: []});
      return r.fulfill({json: db.filter(n => !id || n.id === id).map(n => structuredClone(n))});
    }
    if (req.method() === 'PATCH') {
      const body = req.postDataJSON(); patches.push(body);
      // 서버 지킴이 흉내: 맨 위 단 기록 블록이 글자 그대로가 아니면 거절.
      const rec = d => JSON.stringify((d?.doc?.content || []).filter(n => /^record_/.test(n.type)));
      if (body.doc && rec(body.doc) !== rec(db[0].doc)) return r.fulfill({status: 403, json: {code: '42501', message: 'RECORD_NOTE_SERVER_PART: the record part of this note follows its record'}});
      Object.assign(db[0], body, {updated_at: '2026-12-06T01:00:00Z'});
      return r.fulfill({json: [structuredClone(db[0])]});
    }
    return r.fulfill({status: 500, json: {}});
  });
  await page.route(`${SB}/rest/v1/app_record_links?**`, r => new URL(r.request().url()).searchParams.has('note_id') ? r.fulfill({json: []}) : r.fallback());
  await openForget(page); await expect(page.locator('#basketView')).toBeVisible();
  await pickBasketView(page, 'unclassified');
  await chooseBasketKind(page, 'note');
  return {db, patches, errors};
}

for (const [name, size] of [['PC 1280', {width: 1280, height: 860}], ['폰 412', {width: 412, height: 860}]]) test.describe(`기록 노트 블록 (${name})`, () => {
  test.use({viewport: size, hasTouch: size.width < 761});
  const press = l => (size.width < 761 ? l.tap() : l.click());

  test('읽기: 날짜 칩 + 한 줄, 상세 · 고치기: 기록 블록은 그대로, 사람 글만 바뀌어 저장', async ({page}) => {
    const {patches, errors} = await fixture(page);
    await press(page.locator(`[data-note-row="${ID}"]`).first());
    const read = page.locator('[data-note-detail] [data-basket-read-text]');
    await expect(read.locator('.ed-rec-line').first()).toContainText('둘째 기록');
    await expect(read.locator('.ed-rec-date').first()).toHaveText('2026.12.05');
    await expect(read.locator('.ed-record-detail')).toContainText('상세 글');

    await noteMenuAction(page, 'data-note-edit', {width: size.width});
    const field = noteField(page); await expect(field).toBeVisible();
    const rec = field.locator('.ed-rec-line').first();
    await expect(rec).toContainText('둘째 기록');
    await expect(rec).toHaveAttribute('contenteditable', 'false');
    // 날짜 줄을 골라 지우거나 글을 쳐도 바뀌지 않는다.
    await rec.click();
    await page.keyboard.press('Delete'); await page.keyboard.press('Backspace'); await page.keyboard.type('몰래');
    await expect(field.locator('.ed-rec-line')).toHaveCount(2);
    await expect(rec).toHaveText(/둘째 기록\s*둘째 줄/);
    // 전체를 골라 지워도 기록 블록은 남는다(그 변경 전체를 받지 않음).
    await field.locator('p', {hasText: '사람 글'}).click();
    await page.keyboard.press('Control+A'); await page.keyboard.press('Delete');
    await expect(field.locator('.ed-rec-line')).toHaveCount(2);
    // 사람 글은 고친다.
    await field.locator('p', {hasText: '사람 글'}).click();
    await page.keyboard.press('End'); await page.keyboard.insertText(' 더함');
    await expect(field.locator('p', {hasText: '사람 글 더함'})).toBeVisible();
    await press(page.locator('[data-note-detail] [data-note-save]'));
    await expect.poll(() => patches.filter(b => b.doc).length).toBeGreaterThan(0);
    const sent = patches.filter(b => b.doc).at(-1).doc.doc.content;
    expect(sent.filter(n => /^record_/.test(n.type))).toEqual([line, detail, line1]);
    expect(JSON.stringify(sent)).toContain('사람 글 더함');
    await expect(page.locator('[data-note-detail] [data-basket-read-text] .ed-rec-line')).toHaveCount(2);
    expect(errors).toEqual([]);
  });
});
