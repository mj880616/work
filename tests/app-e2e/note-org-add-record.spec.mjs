// NRI2 조직 노트 [+ 기록](요청 #4088, docs/design/note-record-input.md 2절 A-1).
// 조직 노트(record_kind 'org') 머리 [+ 기록] → 수정 화면, 첫 날짜 줄 위에 오늘 날짜 칩 + 빈 줄, 커서는 그 줄. 쓰고 저장하면 서버 함수 하나로(조직 기록 1행은 서버가).
// 날짜 칩을 과거로 고르면 그 순간 날짜 순서 자리로 옮기고 잠깐 칠함. 빈 채로 둔 새 줄은 저장하지 않는다.
// 보통 노트에는 [+ 기록]이 없고 '/ 날짜 줄'은 모양만 같은 줄(등록 안 됨, A-2). 붙여넣기: 등록 줄 → 다른 노트에서는 모양만, 모양만 같은 줄 → 조직 노트에서는 새 등록 줄. 날짜 줄이 하나도 없는 조직 노트도 서버 함수로 저장한다.
// 가짜 서버, 합성 노트만('A 조직'·'B 조직'·'메모'). PC 1280·폰 412.
import {test, expect} from '@playwright/test';
import {openHome} from './helpers/home-entry.mjs';
import {chooseBasketKind, openForget} from './helpers/basket-kind.mjs';
import {pickBasketView} from './helpers/forget-view.mjs';
import {noteField} from './helpers/note-editor.mjs';
import {noteMenuAction} from './helpers/note-menu.mjs';

const SB = 'https://xmlkxfjeagycwttklxjw.supabase.co';
const ORG = 'b4000000-0000-4000-8000-000000000011', EMPTY = 'b4000000-0000-4000-8000-000000000012', PLAIN = 'b4000000-0000-4000-8000-000000000013';
const RID = 'dddddddd-0000-4000-8000-000000000002', RID1 = 'dddddddd-0000-4000-8000-000000000001';
const at = '2026-10-05T01:00:00Z';
const blank = {type: 'paragraph', attrs: {style: 'body2'}};
const para = text => ({type: 'paragraph', attrs: {style: 'body2'}, content: [{type: 'text', text}]});
const line = (rid, date, text) => ({type: 'record_line', attrs: {rid, date, at: `${date}T01:00:00.000000Z`}, content: [{type: 'text', text}]});
const row = (id, title, content, extra = {}) => ({id, workspace_id: 'w', kind: 'note', title, raw_text: title, doc: {v: 'ed1', doc: {type: 'doc', content}},
  occurred_at: at, created_at: at, updated_at: at, ai_export_allowed: true, attachments: [], metadata: {}, parent_note_id: null, deleted_at: null, tags: [], ...extra});
const orgRow = (id, title, content) => row(id, title, content, {record_kind: 'org', record_ref: id.replace('b4', 'aa'), record_props: {organization_name: title}});
// 화면 시계(시험 도구가 고정할 수 있음)로 본 서울 오늘.
const todayOf = page => page.evaluate(() => {
  const p = new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit'}).formatToParts(new Date());
  const g = t => p.find(x => x.type === t).value; return `${g('year')}-${g('month')}-${g('day')}`;
});

async function fixture(page) {
  const errors = [], patches = [], saves = [];
  page.on('pageerror', e => errors.push(e.message));
  const db = [
    orgRow(ORG, 'A 조직', [blank, line(RID, '2026-10-05', '둘째 기록'), para('사람 글'), line(RID1, '2026-10-01', '첫 기록')]),
    orgRow(EMPTY, 'B 조직', [blank]),
    row(PLAIN, '메모', [para('보통 글')]),
  ];
  await openHome(page, {});
  await page.route(`${SB}/rest/v1/app_notes**`, r => {
    const req = r.request(), q = new URL(req.url()).searchParams, id = q.get('id')?.slice(3);
    if (req.method() === 'GET') {
      if (q.get('kind') && q.get('kind') !== 'eq.note') return r.fulfill({json: []});
      return r.fulfill({json: db.filter(n => !id || n.id === id).map(n => structuredClone(n))});
    }
    if (req.method() === 'PATCH') {
      const body = req.postDataJSON(), n = db.find(x => x.id === id); patches.push({id, body});
      // 서버 지킴이 흉내: 조직 노트 본문은 표 직접 고치기로 바꿀 수 없다(서버 함수로만).
      if (n?.record_kind && body.doc) return r.fulfill({status: 403, json: {code: '42501', message: 'RECORD_NOTE_SERVER_PART'}});
      Object.assign(n, body, {updated_at: '2026-12-06T01:00:00Z'});
      return r.fulfill({json: [structuredClone(n)]});
    }
    return r.fulfill({status: 500, json: {}});
  });
  // 서버 함수 흉내: 빈 날짜 줄은 거절(RECORD_LINE_EMPTY), 아니면 본문 저장.
  await page.route(`${SB}/rest/v1/rpc/app_record_note_save`, r => {
    const body = r.request().postDataJSON(), n = db.find(x => x.id === body.p_note); saves.push(body);
    const empty = body.p_doc.doc.content.some(x => x.type === 'record_line' && !(x.content || []).some(c => (c.text || '').trim()));
    if (empty) return r.fulfill({status: 400, json: {code: '22023', message: 'RECORD_LINE_EMPTY'}});
    if (body.p_base !== n.updated_at) return r.fulfill({status: 400, json: {code: '40001', message: 'STALE'}});
    Object.assign(n, {doc: body.p_doc, updated_at: '2026-12-06T02:00:00.123456+00:00'});
    return r.fulfill({json: {ok: true, updated_at: n.updated_at, added: 1, changed: 0, trashed: 0}});
  });
  await page.route(`${SB}/rest/v1/app_record_links?**`, r => new URL(r.request().url()).searchParams.has('note_id') ? r.fulfill({json: []}) : r.fallback());
  await openForget(page); await expect(page.locator('#basketView')).toBeVisible();
  await pickBasketView(page, 'unclassified');
  await chooseBasketKind(page, 'note');
  return {db, patches, saves, errors};
}

for (const [name, size] of [['PC 1280', {width: 1280, height: 860}], ['폰 412', {width: 412, height: 860}]]) test.describe(`조직 노트 [+ 기록] (${name})`, () => {
  test.use({viewport: size, hasTouch: size.width < 761});
  const press = l => (size.width < 761 ? l.tap() : l.click());
  const addBtn = page => page.locator('[data-note-detail] [data-note-add-record]');
  async function openNote(page, id, text) {
    await press(page.locator(`[data-note-row="${id}"]`).first());
    await expect(page.locator('[data-note-detail] [data-basket-read-text]')).toContainText(text);
  }

  test('A1 [+ 기록]: 첫 날짜 줄 위에 오늘 칩 + 빈 줄, 커서 그 줄 — 쓰고 저장하면 서버 함수 하나로', async ({page}) => {
    const {saves, patches, errors} = await fixture(page);
    await openNote(page, ORG, '둘째 기록');
    // 등록된 날짜 칩 읽기 이름(채운 칩 + ✓는 그림).
    await expect(page.locator('[data-note-detail] [data-basket-read-text] .ed-rec-date').first()).toHaveAttribute('title', '기록에 등록된 날짜');
    await expect(addBtn(page)).toBeVisible();
    await expect(addBtn(page)).toHaveText('+ 기록');
    await press(addBtn(page));
    const field = noteField(page); await expect(field).toBeVisible();
    const lines = field.locator('.ed-rec-line');
    await expect(lines).toHaveCount(3);
    await expect(lines.first().locator('input.ed-rec-date-input')).toHaveValue(await todayOf(page));
    await expect(lines.first().locator('.ed-rec-text')).toHaveText('');
    // 맨 위 빈 손글 줄(NTB3)은 새 줄 위에 남는다.
    const firstTop = await field.evaluate(el => el.firstElementChild?.tagName);
    expect(firstTop).toBe('P');
    await page.keyboard.insertText('상반기 일정 회신 받음');
    await expect(lines.first().locator('.ed-rec-text')).toHaveText('상반기 일정 회신 받음');
    await press(page.locator('[data-note-detail] [data-note-save]'));
    await expect.poll(() => saves.length).toBe(1);
    expect(patches.filter(p => p.body.doc)).toEqual([]);
    const sent = saves[0].p_doc.doc.content.filter(n => n.type === 'record_line');
    expect(sent.map(n => n.attrs.date)).toEqual([await todayOf(page), '2026-10-05', '2026-10-01']);
    expect(sent[0].attrs.rid).toMatch(/^[0-9a-f-]{36}$/);
    expect([RID, RID1]).not.toContain(sent[0].attrs.rid);
    expect(JSON.stringify(sent[0].content)).toContain('상반기 일정 회신 받음');
    expect(errors).toEqual([]);
  });

  test('A2 과거 날짜를 고르면 그 순간 날짜 순서 자리로 옮기고 잠깐 칠함 — 사람 글은 원래 기록을 따라감', async ({page}) => {
    const {saves, errors} = await fixture(page);
    await openNote(page, ORG, '둘째 기록');
    await press(addBtn(page));
    const field = noteField(page); await expect(field.locator('.ed-rec-line')).toHaveCount(3);
    await page.keyboard.insertText('보충 기록');
    await field.locator('.ed-rec-line').first().locator('input.ed-rec-date-input').fill('2026-10-03');
    // 10-05(+ 그 아래 사람 글)와 10-01 사이로.
    await expect(field.locator('.ed-rec-line .ed-rec-text')).toHaveText(['둘째 기록', '보충 기록', '첫 기록']);
    const moved = field.locator('.ed-rec-line').nth(1);
    await expect(moved).toHaveClass(/is-moved/);
    await expect(moved).not.toHaveClass(/is-moved/, {timeout: 3000});
    const order = await field.evaluate(el => [...el.children].map(n => n.textContent.trim().replace(/\s+/g, ' ')));
    expect(order.filter(Boolean).map(t => t.replace(/^.*?✕/, ''))).toEqual(['둘째 기록', '사람 글', '보충 기록', '첫 기록']);
    // 되돌리기 한 번 = 날짜와 자리 함께.
    await expect(page.locator('[data-note-detail] [data-note-body-field] .ProseMirror')).toBeFocused();
    await page.keyboard.press('Control+z');
    await expect(field.locator('.ed-rec-line .ed-rec-text')).toHaveText(['보충 기록', '둘째 기록', '첫 기록']);
    await field.locator('.ed-rec-line').first().locator('input.ed-rec-date-input').fill('2026-09-20');
    await expect(field.locator('.ed-rec-line .ed-rec-text')).toHaveText(['둘째 기록', '첫 기록', '보충 기록']);
    await press(page.locator('[data-note-detail] [data-note-save]'));
    await expect.poll(() => saves.length).toBe(1);
    expect(saves[0].p_doc.doc.content.filter(n => n.type === 'record_line').map(n => n.attrs.date)).toEqual(['2026-10-05', '2026-10-01', '2026-09-20']);
    expect(errors).toEqual([]);
  });

  test('A3 빈 채로 둔 새 줄은 저장하지 않는다(빈 기록 없음) · 두 번 눌러도 빈 새 줄은 하나', async ({page}) => {
    const {saves, errors} = await fixture(page);
    await openNote(page, ORG, '둘째 기록');
    await press(addBtn(page));
    const field = noteField(page); await expect(field.locator('.ed-rec-line')).toHaveCount(3);
    await field.locator('p', {hasText: '사람 글'}).click();
    await page.keyboard.press('End'); await page.keyboard.insertText(' 더함');
    await press(page.locator('[data-note-detail] [data-note-save]'));
    await expect.poll(() => saves.length).toBe(1);
    const sent = saves[0].p_doc.doc.content;
    expect(sent.filter(n => n.type === 'record_line').map(n => n.attrs.rid)).toEqual([RID, RID1]);
    expect(JSON.stringify(sent)).toContain('사람 글 더함');
    await expect(page.locator('[data-note-detail] [data-basket-status]')).not.toContainText('비었어요');
    expect(errors).toEqual([]);
  });

  test('A4 날짜 줄이 없는 조직 노트: [+ 기록] → 맨 위 빈 줄 아래 새 줄, 서버 함수로 저장', async ({page}) => {
    const {saves, patches, errors} = await fixture(page);
    await press(page.locator(`[data-note-row="${EMPTY}"]`).first());
    await expect(addBtn(page)).toBeVisible();
    await press(addBtn(page));
    const field = noteField(page); await expect(field.locator('.ed-rec-line')).toHaveCount(1);
    const firstTop = await field.evaluate(el => el.firstElementChild?.tagName);
    expect(firstTop).toBe('P');
    await page.keyboard.insertText('첫 만남');
    await press(page.locator('[data-note-detail] [data-note-save]'));
    await expect.poll(() => saves.length).toBe(1);
    expect(patches.filter(p => p.body.doc)).toEqual([]);
    const sent = saves[0].p_doc.doc.content.filter(n => n.type === 'record_line');
    expect(sent.map(n => n.attrs.date)).toEqual([await todayOf(page)]);
    expect(errors).toEqual([]);
  });

  test('A5 \'/ 날짜 줄\'은 조직 노트에서만 — 쓰던 줄이 오늘 날짜 줄이 되어 날짜 자리로', async ({page}) => {
    const {errors} = await fixture(page);
    await openNote(page, ORG, '둘째 기록');
    await noteMenuAction(page, 'data-note-edit', {width: size.width});
    const field = noteField(page); await expect(field).toBeVisible();
    // 맨 끝 빈 줄에서 '/날짜'.
    await field.locator(':scope > p').last().click();
    await page.keyboard.insertText('/날짜');
    const item = page.locator('.ed-slash [role="option"]', {hasText: '날짜 줄'});
    await expect(item).toBeVisible();
    await press(item);
    await expect(field.locator('.ed-rec-line')).toHaveCount(3);
    await expect(field.locator('.ed-rec-line').first().locator('input.ed-rec-date-input')).toHaveValue(await todayOf(page));
    await page.keyboard.insertText('바로 쓴 기록');
    await expect(field.locator('.ed-rec-line').first().locator('.ed-rec-text')).toHaveText('바로 쓴 기록');
    expect(errors).toEqual([]);
  });

  test('A6 보통 노트에는 [+ 기록]이 없다(\'/ 날짜 줄\'은 모양만 같은 줄 — B1)', async ({page}) => {
    const {errors} = await fixture(page);
    await openNote(page, PLAIN, '보통 글');
    await expect(addBtn(page)).toBeHidden();
    expect(errors).toEqual([]);
  });

  // NRI2 A-2: 다른 노트의 날짜 줄은 모양만 같다(등록 안 됨, 테두리 칩). 조직 노트에 붙여 넣으면 등록 줄(새 기록)이 된다.
  const pasteHtml = (page, html) => page.evaluate(h => {
    const dt = new DataTransfer(); dt.setData('text/html', h); dt.setData('text/plain', 'x');
    document.querySelector('[data-note-detail] [data-note-body-field] .ProseMirror').dispatchEvent(new ClipboardEvent('paste', {clipboardData: dt, bubbles: true, cancelable: true}));
  }, html);

  test('B1 보통 노트 \'/ 날짜 줄\' = 모양만 같은 줄(테두리 칩, ✓ 없음) — 보통 저장, 조직 기록 함수 안 부름', async ({page}) => {
    const {saves, patches, errors} = await fixture(page);
    await openNote(page, PLAIN, '보통 글');
    await noteMenuAction(page, 'data-note-edit', {width: size.width});
    const field = noteField(page); await expect(field).toBeVisible();
    await field.locator(':scope > p').last().click();
    await page.keyboard.press('End'); await page.keyboard.press('Enter');
    await page.keyboard.insertText('/날짜');
    await press(page.locator('.ed-slash [role="option"]', {hasText: '날짜 줄'}));
    const loose = field.locator('.ed-rec-line.ed-date-line');
    await expect(loose).toHaveCount(1);
    await expect(loose.locator('input.ed-rec-date-input')).toHaveAttribute('aria-label', '날짜(등록 안 됨)');
    const after = await loose.locator('.ed-rec-chip').evaluate(el => getComputedStyle(el, '::after').content);
    expect(after).toBe('none');
    await page.keyboard.insertText('개인 메모 날짜');
    await press(page.locator('[data-note-detail] [data-note-save]'));
    await expect.poll(() => patches.filter(p => p.body.doc).length).toBe(1);
    expect(saves).toEqual([]);
    const sent = patches.find(p => p.body.doc).body.doc.doc.content;
    expect(sent.filter(n => n.type === 'date_line').map(n => [n.attrs.date, JSON.stringify(n.content)])).toEqual([['2026-10-06', JSON.stringify([{type: 'text', text: '개인 메모 날짜'}])]]);
    expect(sent.some(n => n.type === 'record_line')).toBe(false);
    await expect(page.locator('[data-note-detail] [data-basket-read-text] .ed-date-line .ed-rec-date')).toHaveAttribute('title', '날짜(등록 안 됨)');
    expect(errors).toEqual([]);
  });

  test('B2 붙여넣기: 조직 노트 등록 줄을 다른 노트에 붙이면 모양만 같은 줄(기록 id 안 옮김) — 보통 저장', async ({page}) => {
    const {saves, patches, errors} = await fixture(page);
    // 보통 노트에 조직 노트 날짜 줄(복사한 모양) 붙이기 → 기록 id 없는 date_line.
    await openNote(page, PLAIN, '보통 글');
    await noteMenuAction(page, 'data-note-edit', {width: size.width});
    const field = noteField(page); await expect(field).toBeVisible();
    await field.locator(':scope > p').last().click();
    await page.keyboard.press('End'); await page.keyboard.press('Enter');
    await pasteHtml(page, `<div data-pm-slice="0 0 []" class="ed-rec-line" data-rid="${RID}" data-date="2026-10-05"><span class="ed-rec-text">복사한 기록</span></div>`);
    await expect(field.locator('.ed-date-line .ed-rec-text')).toHaveText('복사한 기록');
    await press(page.locator('[data-note-detail] [data-note-save]'));
    await expect.poll(() => patches.filter(p => p.body.doc).length).toBe(1);
    const plain = patches.find(p => p.body.doc).body.doc.doc.content;
    expect(plain.filter(n => n.type === 'date_line').map(n => n.attrs)).toEqual([{date: '2026-10-05'}]);
    expect(JSON.stringify(plain)).not.toContain(RID);
    expect(saves).toEqual([]);
    expect(errors).toEqual([]);
  });

  test('B3 붙여넣기: 날짜 줄(모양만)을 조직 노트에 붙이면 새 등록 줄 — 저장은 서버 함수로', async ({page}) => {
    const {saves, errors} = await fixture(page);
    await press(page.locator(`[data-note-row="${EMPTY}"]`).first());
    await press(addBtn(page));
    const field = noteField(page); await expect(field.locator('.ed-rec-line')).toHaveCount(1);
    await page.keyboard.insertText('먼저 쓴 기록');
    await field.locator(':scope > p').last().click();
    await pasteHtml(page, '<div data-pm-slice="0 0 []" class="ed-rec-line ed-date-line" data-date="2026-10-02"><span class="ed-rec-text">옮겨 온 메모</span></div>');
    await expect(field.locator('.ed-rec-line:not(.ed-date-line) .ed-rec-text')).toHaveText(['먼저 쓴 기록', '옮겨 온 메모']);
    await press(page.locator('[data-note-detail] [data-note-save]'));
    await expect.poll(() => saves.length).toBe(1);
    const lines = saves[0].p_doc.doc.content.filter(n => n.type === 'record_line');
    expect(lines.map(n => n.attrs.date)).toEqual(['2026-10-06', '2026-10-02']);
    expect(lines[1].attrs.rid).toMatch(/^[0-9a-f-]{36}$/);
    expect(saves[0].p_doc.doc.content.some(n => n.type === 'date_line')).toBe(false);
    expect(errors).toEqual([]);
  });
});

