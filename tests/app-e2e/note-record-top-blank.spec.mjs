// NTB3 기록 노트 맨 위 빈 줄(요청 #4082): 서버가 만든 회차 노트·조직 노트·회의 이름 묶음 노트 본문 맨 위의 빈 줄을 눌러 바로 쓴다.
// 저장하면 쓴 글이 맨 위(결과 블록·날짜 줄 위)에 남고 서버 블록은 그대로. 묶음 노트는 회차 블록을 붙여도 맨 위 빈 줄이 남는다.
// 가짜 서버, 합성 노트만('A 조직'·'가상 정기 회의'). PC 1280·폰 412.
import {test, expect} from '@playwright/test';
import {openHome} from './helpers/home-entry.mjs';
import {chooseBasketKind, openForget} from './helpers/basket-kind.mjs';
import {pickBasketView} from './helpers/forget-view.mjs';
import {noteMenuAction} from './helpers/note-menu.mjs';
import {noteField} from './helpers/note-editor.mjs';

const SB = 'https://xmlkxfjeagycwttklxjw.supabase.co';
const id = n => `b6000000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`;
const REP = id(1), ORG = id(2), SER = id(3), KID = id(4);
const at = '2026-12-05T01:00:00Z';
const BLANK = {type: 'paragraph', attrs: {style: 'body2'}};
const p = text => ({type: 'paragraph', attrs: {style: 'body2'}, content: [{type: 'text', text}]});
const ed1 = (...content) => ({v: 'ed1', doc: {type: 'doc', content}});
const mk = (nid, title, extra = {}) => ({id: nid, workspace_id: 'w', kind: 'note', title, raw_text: title, occurred_at: at, created_at: at, updated_at: at,
  ai_export_allowed: true, attachments: [], metadata: {}, parent_note_id: null, deleted_at: null, ...extra});
const body = rid => ({type: 'record_body', attrs: {rid}, content: [p('결과 글')]});
const line = {type: 'record_line', attrs: {rid: 'dddddddd-0000-4000-8000-000000000001', date: '2026-12-05', at: '2026-12-05T01:00:00.000000Z'}, content: [{type: 'text', text: '첫 기록'}]};

async function fixture(page) {
  const errors = [], patches = [], saves = [];
  page.on('pageerror', e => errors.push(e.message));
  const db = [
    mk(REP, '261205_가상 보고', {doc: ed1(BLANK, body(REP)), record_kind: 'report', record_ref: id(11)}),
    mk(ORG, 'A 조직', {doc: ed1(BLANK, line), record_kind: 'org', record_ref: id(12), occurred_at: '2026-12-04T01:00:00Z'}),
    mk(SER, '가상 정기 회의', {raw_text: '', doc: ed1(BLANK), record_kind: 'report_series', occurred_at: '2026-12-03T01:00:00Z'}),
    mk(KID, '261201_가상 정기 회의', {parent_note_id: SER, doc: ed1(body(KID)), record_kind: 'report', record_ref: id(13), occurred_at: '2026-12-01T01:00:00Z'}),
  ];
  const byId = nid => db.find(n => n.id === nid);
  await openHome(page, {});
  await page.route(`${SB}/rest/v1/app_notes**`, r => {
    const req = r.request(), q = new URL(req.url()).searchParams, nid = q.get('id')?.slice(3);
    if (req.method() === 'GET') {
      if (q.get('kind') && q.get('kind') !== 'eq.note') return r.fulfill({json: []});
      return r.fulfill({json: db.filter(n => !nid || n.id === nid).map(n => structuredClone(n))});
    }
    if (req.method() === 'PATCH') {
      const b = req.postDataJSON(); patches.push({id: nid, body: b});
      const hit = byId(nid); Object.assign(hit, b, {updated_at: '2026-12-06T01:00:00Z'});
      return r.fulfill({json: [structuredClone(hit)]});
    }
    return r.fulfill({status: 500, json: {}});
  });
  // 서버 함수 흉내(DB-2): 기록 블록이 글자 그대로면 본문을 저장한다.
  await page.route(`${SB}/rest/v1/rpc/app_record_note_save`, r => {
    const b = r.request().postDataJSON(); saves.push(b);
    const hit = byId(b.p_note);
    if (b.p_base !== hit.updated_at) return r.fulfill({status: 400, json: {code: '40001', message: 'STALE'}});
    Object.assign(hit, {doc: b.p_doc, updated_at: '2026-12-06T02:00:00.123456+00:00'});
    return r.fulfill({json: {ok: true, updated_at: hit.updated_at, added: 0, changed: 0, trashed: 0}});
  });
  await page.route(`${SB}/rest/v1/app_record_links?**`, r => new URL(r.request().url()).searchParams.has('note_id') ? r.fulfill({json: []}) : r.fallback());
  await openForget(page); await expect(page.locator('#basketView')).toBeVisible();
  await pickBasketView(page, 'unclassified');
  await chooseBasketKind(page, 'note');
  return {db, patches, saves, errors};
}

for (const [name, size] of [['PC 1280', {width: 1280, height: 860}], ['폰 412', {width: 412, height: 860}]]) test.describe(`기록 노트 맨 위 빈 줄 (${name})`, () => {
  const touch = size.width < 761;
  test.use({viewport: size, hasTouch: touch, isMobile: touch});
  const press = l => (touch ? l.tap() : l.click());
  async function openEdit(page, nid) {
    await press(page.locator(`[data-note-row="${nid}"]`).first());
    await expect(page.locator('[data-note-detail]')).toBeVisible();
    await noteMenuAction(page, 'data-note-edit', {width: size.width});
    const field = noteField(page); await expect(field).toBeVisible();
    return field;
  }
  // 맨 위 빈 줄을 눌러 바로 쓴다(서식 없이 글자만).
  async function writeTop(page, field, text) {
    const first = field.locator(':scope > *').first();
    await expect(first).toHaveJSProperty('tagName', 'P');
    await expect(first).toHaveText('');
    await press(first);
    await page.keyboard.insertText(text);
    await expect(field.locator(':scope > *').first()).toHaveText(text);
  }

  test('TB1 회차 노트: 맨 위 빈 줄을 눌러 바로 쓰고 저장하면 그 글이 결과 블록 위에 남는다', async ({page}) => {
    const f = await fixture(page);
    const field = await openEdit(page, REP);
    await writeTop(page, field, '손 메모');
    await press(page.locator('[data-note-detail] [data-note-save]'));
    // 회차 노트는 보통 노트 저장(PATCH, 서버 지킴이가 결과 블록은 글자 그대로인지 본다).
    await expect.poll(() => f.patches.filter(x => x.id === REP && x.body.doc).length).toBe(1);
    const rep = f.patches.find(x => x.id === REP && x.body.doc).body.doc.doc.content;
    expect(rep.slice(0, 2).map(n => n.type)).toEqual(['paragraph', 'record_body']); // 끝 빈 줄은 편집기가 늘 둔다
    expect(rep[0].content).toEqual([{type: 'text', text: '손 메모'}]);
    expect(rep[1]).toEqual(body(REP));
    // 저장이 끝나 읽기 화면으로 돌아온 뒤에만 끝낸다.
    await expect(page.locator('[data-note-detail] [data-basket-read-text]')).toContainText('손 메모');
    expect(f.errors).toEqual([]);
  });

  test('TB1b 조직 노트: 맨 위 빈 줄을 눌러 바로 쓰고 저장하면 그 글이 날짜 줄 위에 남는다', async ({page}) => {
    const f = await fixture(page);
    const field = await openEdit(page, ORG);
    await writeTop(page, field, '조직 메모');
    await press(page.locator('[data-note-detail] [data-note-save]'));
    // 조직 노트(날짜 줄)는 서버 함수 하나로 저장.
    await expect.poll(() => f.saves.length).toBe(1);
    expect(f.saves[0].p_doc.doc.content.slice(0, 2).map(n => n.type)).toEqual(['paragraph', 'record_line']);
    expect(f.saves[0].p_doc.doc.content[0].content).toEqual([{type: 'text', text: '조직 메모'}]);
    expect(f.patches.filter(x => x.id === ORG && x.body.doc)).toEqual([]);
    expect(f.errors).toEqual([]);
  });

  test('TB2 묶음 노트: 회차 블록을 붙여도 맨 위 빈 줄이 남고, 눌러 바로 쓰면 회차 블록 위에 저장된다', async ({page}) => {
    const f = await fixture(page);
    const field = await openEdit(page, SER);
    await expect(field.locator('.ed-subnote')).toHaveCount(1);
    await writeTop(page, field, '묶음 메모');
    await press(page.locator('[data-note-detail] [data-note-save]'));
    await expect.poll(() => f.patches.filter(x => x.id === SER && x.body.doc).length).toBe(1);
    const sent = f.patches.find(x => x.id === SER && x.body.doc).body.doc.doc.content;
    expect(sent.slice(0, 2).map(n => n.type)).toEqual(['paragraph', 'subnote']); // 끝 빈 줄은 편집기가 늘 둔다
    expect(sent[0].content).toEqual([{type: 'text', text: '묶음 메모'}]);
    expect(f.errors).toEqual([]);
  });
});
