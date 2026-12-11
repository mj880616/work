// NTR2·NTR3 기록 노트(요청 #3984, docs/design/note-records-stage2.md 5절): 서버가 조직 기록과 맞추는 날짜 줄·상세 블록.
// 읽기: 날짜 칩 + 한 줄, 상세. 고치기(NTR3): 날짜 줄 글·날짜 칩(달력 칸)·상세를 고치고, 칩을 지우면(✕·줄 맨 앞 Backspace) 보통 글이 된다.
// 저장은 서버 함수 app_record_note_save 하나(같은 거래에서 조직 기록도 고침) — 칩을 지운 기록이 있으면 먼저 묻는다(휴지통으로 감).
// 가짜 서버, 합성 노트만('A 조직'). PC 1280·폴드 884·폰 412.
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
  const errors = [], patches = [], saves = [];
  page.on('pageerror', e => errors.push(e.message));
  const db = [note()];
  let refuse = null;
  await openHome(page, {});
  await page.route(`${SB}/rest/v1/app_notes**`, r => {
    const req = r.request(), q = new URL(req.url()).searchParams, id = q.get('id')?.slice(3);
    if (req.method() === 'GET') {
      if (q.get('kind') && q.get('kind') !== 'eq.note') return r.fulfill({json: []});
      return r.fulfill({json: db.filter(n => !id || n.id === id).map(n => structuredClone(n))});
    }
    if (req.method() === 'PATCH') {
      const body = req.postDataJSON(); patches.push(body);
      // 서버 지킴이 흉내(DB-1): 기록 블록이 글자 그대로가 아니면 표 직접 고치기는 거절.
      const rec = d => JSON.stringify((d?.doc?.content || []).filter(n => /^record_/.test(n.type)));
      if (body.doc && rec(body.doc) !== rec(db[0].doc)) return r.fulfill({status: 403, json: {code: '42501', message: 'RECORD_NOTE_SERVER_PART: the record part of this note follows its record'}});
      Object.assign(db[0], body, {updated_at: '2026-12-06T01:00:00Z'});
      return r.fulfill({json: [structuredClone(db[0])]});
    }
    return r.fulfill({status: 500, json: {}});
  });
  // 서버 함수 흉내(DB-2): 기준 시각이 맞으면 본문을 저장하고 판을 옮긴다.
  await page.route(`${SB}/rest/v1/rpc/app_record_note_save`, r => {
    const body = r.request().postDataJSON(); saves.push(body);
    if (refuse) return r.fulfill({status: 400, json: {code: refuse.code, message: refuse.message}});
    if (body.p_base !== db[0].updated_at) return r.fulfill({status: 400, json: {code: '40001', message: 'STALE'}});
    Object.assign(db[0], {doc: body.p_doc, updated_at: '2026-12-06T02:00:00.123456+00:00'});
    return r.fulfill({json: {ok: true, updated_at: db[0].updated_at, added: 0, changed: 1, trashed: 0}});
  });
  await page.route(`${SB}/rest/v1/app_record_links?**`, r => new URL(r.request().url()).searchParams.has('note_id') ? r.fulfill({json: []}) : r.fallback());
  await openForget(page); await expect(page.locator('#basketView')).toBeVisible();
  await pickBasketView(page, 'unclassified');
  await chooseBasketKind(page, 'note');
  return {db, patches, saves, errors, refuseWith: x => { refuse = x; }};
}

for (const [name, size] of [['PC 1280', {width: 1280, height: 860}], ['폴드 884', {width: 884, height: 860}], ['폰 412', {width: 412, height: 860}]]) test.describe(`기록 노트 블록 (${name})`, () => {
  test.use({viewport: size, hasTouch: size.width < 761});
  const press = l => (size.width < 761 ? l.tap() : l.click());
  async function openEdit(page) {
    await press(page.locator(`[data-note-row="${ID}"]`).first());
    const read = page.locator('[data-note-detail] [data-basket-read-text]');
    await expect(read.locator('.ed-rec-line').first()).toContainText('둘째 기록');
    await expect(read.locator('.ed-rec-date').first()).toHaveText('2026.12.05');
    await expect(read.locator('.ed-record-detail')).toContainText('상세 글');
    await noteMenuAction(page, 'data-note-edit', {width: size.width});
    const field = noteField(page); await expect(field).toBeVisible();
    return field;
  }

  test('날짜 줄 글·날짜 칩(달력)·상세를 고치면 서버 함수 하나로 저장, 사람 글도 함께', async ({page}) => {
    const {saves, patches, errors} = await fixture(page);
    const field = await openEdit(page);
    const rec = field.locator('.ed-rec-line').first();
    const date = rec.locator('input.ed-rec-date-input');
    await expect(date).toHaveValue('2026-12-05');
    // 칩은 편집 글 밖, 줄 글은 고친다.
    await expect(rec.locator('.ed-rec-chip')).toHaveAttribute('contenteditable', 'false');
    await rec.locator('.ed-rec-text').click();
    await page.keyboard.press('End'); await page.keyboard.insertText(' 고침');
    await date.fill('2026-12-07');
    await expect(date).toHaveValue('2026-12-07');
    await field.locator('.ed-record-detail p').first().click();
    await page.keyboard.press('End'); await page.keyboard.insertText(' 더');
    await field.locator('p', {hasText: '사람 글'}).click();
    await page.keyboard.press('End'); await page.keyboard.insertText(' 더함');
    await press(page.locator('[data-note-detail] [data-note-save]'));
    await expect.poll(() => saves.length).toBe(1);
    expect(patches.filter(b => b.doc)).toEqual([]);
    const [{p_note, p_base, p_props, p_doc}] = saves;
    expect([p_note, p_base, p_props]).toEqual([ID, at, null]);
    const sent = p_doc.doc.content;
    const lines = sent.filter(n => n.type === 'record_line');
    expect(lines.map(n => [n.attrs.rid, n.attrs.date])).toEqual([[RID, '2026-12-07'], [RID1, '2026-12-01']]);
    expect(JSON.stringify(lines[0].content)).toContain('둘째 줄 고침');
    expect(JSON.stringify(sent.find(n => n.type === 'record_detail'))).toContain('상세 글 더');
    expect(JSON.stringify(sent)).toContain('사람 글 더함');
    // 저장 뒤 읽기 화면도 새 날짜.
    await expect(page.locator('[data-note-detail] [data-basket-read-text] .ed-rec-date').first()).toHaveText('2026.12.07');
    expect(errors).toEqual([]);
  });

  test('날짜 칩 지우기(✕)는 보통 글로 — 저장 전에 휴지통으로 간다고 묻고, 취소하면 저장 안 함', async ({page}) => {
    const {saves, errors} = await fixture(page);
    const field = await openEdit(page);
    await press(field.locator(`.ed-rec-line[data-rid="${RID1}"] .ed-rec-unchip`));
    await expect(field.locator('.ed-rec-line')).toHaveCount(1);
    await expect(field.locator('p', {hasText: '첫 기록'})).toBeVisible();
    const save = page.locator('[data-note-detail] [data-note-save]');
    await press(save);
    const ask = page.locator('.kptu-ask-text', {hasText: '휴지통'});
    await expect(ask).toContainText('1개');
    await press(page.locator('.kptu-ask-actions button.secondary'));
    await expect(ask).toHaveCount(0);
    expect(saves).toEqual([]);
    await press(save);
    await press(page.locator('.kptu-ask-actions button.danger'));
    await expect.poll(() => saves.length).toBe(1);
    const sent = saves[0].p_doc.doc.content;
    expect(sent.filter(n => n.type === 'record_line').map(n => n.attrs.rid)).toEqual([RID]);
    expect(sent.some(n => n.type === 'paragraph' && JSON.stringify(n).includes('첫 기록'))).toBe(true);
    expect(errors).toEqual([]);
  });

  test('줄 맨 앞 Backspace도 칩 지우기 · 다른 곳에서 먼저 고쳤거나 빈 줄이면 서버 거절 문구', async ({page}) => {
    const {saves, errors, refuseWith, db} = await fixture(page);
    const field = await openEdit(page);
    await field.locator(`.ed-rec-line[data-rid="${RID}"] .ed-rec-text`).click();
    await page.keyboard.press('Home'); await page.keyboard.press('Home');
    await page.keyboard.press('Control+Home');
    await page.keyboard.press('Backspace');
    await expect(field.locator(`.ed-rec-line[data-rid="${RID}"]`)).toHaveCount(0);
    await page.keyboard.press('Control+z');
    await expect(field.locator(`.ed-rec-line[data-rid="${RID}"]`)).toHaveCount(1);
    refuseWith({code: '22023', message: 'RECORD_LINE_EMPTY'});
    const save = page.locator('[data-note-detail] [data-note-save]');
    await field.locator('p', {hasText: '사람 글'}).click(); await page.keyboard.insertText('x');
    await press(save);
    await expect(page.locator('[data-note-detail] [data-basket-status]')).toContainText('날짜 줄 글이 비었어요');
    refuseWith(null); db[0].updated_at = '2026-12-09T00:00:00Z';
    await press(save);
    await expect(page.locator('[data-note-detail] [data-basket-status]')).toContainText('그사이 바뀌었어요');
    expect(saves.length).toBe(2);
    expect(errors).toEqual([]);
  });
});
