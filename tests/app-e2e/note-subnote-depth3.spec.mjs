// NT3 하위 노트 세 단계(사용자 결정 2026-12-09 "3단계까지 바로", 요청 #3640): 노트 › 하위 › 하위의 하위.
// 가짜 서버는 운영 서버(migration 20261209170000)와 같게 움직인다: 세 단계 넘는 하위 노트는 NOTE_PARENT_DEPTH로 거절,
// 노트를 휴지통에 넣으면 하위 노트도 같은 시각으로 함께, 되살리면 함께 들어간 하위 노트도 함께. 합성 노트만. PC 1280·폰 412.
import {test, expect} from '@playwright/test';
import {openHome} from './helpers/home-entry.mjs';
import {chooseBasketKind, openForget} from './helpers/basket-kind.mjs';
import {pickBasketView} from './helpers/forget-view.mjs';
import {noteMenuAction} from './helpers/note-menu.mjs';
import {noteField} from './helpers/note-editor.mjs';
import {answerAsk} from './helpers/small-notice.mjs';

const SB = 'https://xmlkxfjeagycwttklxjw.supabase.co';
const P = 'b3000000-0000-4000-8000-000000000001', C = 'b3000000-0000-4000-8000-000000000002', G = 'b3000000-0000-4000-8000-000000000003', O = 'b3000000-0000-4000-8000-000000000004';
const NEW = n => `b3000000-0000-4000-8000-0000000001${String(n).padStart(2, '0')}`;
const at = '2026-10-05T01:00:00Z';
const mk = (id, title, parent) => ({id, workspace_id: 'w', kind: 'note', title, raw_text: `${title} 본문`, occurred_at: at, created_at: at, updated_at: at, ai_export_allowed: true, attachments: [], metadata: {}, parent_note_id: parent || null, deleted_at: null});

async function fixture(page, {trashed = []} = {}) {
  const errors = [], posts = [], rpc = [];
  page.on('pageerror', e => errors.push(e.message));
  const db = [mk(P, '상위 시험 노트'), mk(C, '둘째 시험 노트', P), mk(G, '셋째 시험 노트', C), mk(O, '다른 시험 노트')];
  for (const id of trashed) db.find(n => n.id === id).deleted_at = '2026-10-04T01:00:00Z';
  const byId = id => db.find(n => n.id === id);
  const level = id => { let n = 0; for (let cur = byId(id); cur; cur = byId(cur.parent_note_id)) n++; return n; }; // 서버는 휴지통 상위도 센다
  const mark = (id, stamp) => { for (const n of db) if (n.parent_note_id === id && !n.deleted_at) { n.deleted_at = stamp; mark(n.id, stamp); } };
  const unmark = (id, stamp) => { for (const n of db) if (n.parent_note_id === id && n.deleted_at === stamp) { n.deleted_at = null; unmark(n.id, stamp); } };
  const live = () => db.filter(n => !n.deleted_at);
  let seq = 0, clock = 0;
  await openHome(page, {});
  await page.route(`${SB}/rest/v1/rpc/app_trash_*`, r => {
    const fn = new URL(r.request().url()).pathname.split('/').pop(), body = r.request().postDataJSON() || {};
    rpc.push({fn, kind: body.p_kind, id: body.p_id});
    if (fn === 'app_trash_list') return r.fulfill({json: body.p_kind === 'note' ? db.filter(n => n.deleted_at).map(n => ({kind: 'note', id: n.id, workspace_id: 'w', note_kind: 'note', title: n.title, preview: n.raw_text, deleted_at: n.deleted_at, file_count: 0, link_count: 0})) : []});
    const hit = byId(body.p_id);
    if (!hit?.deleted_at) return r.fulfill({status: 400, json: {code: 'P0002', message: 'TRASH_NOT_FOUND'}});
    if (fn === 'app_trash_restore') { const stamp = hit.deleted_at; hit.deleted_at = null; unmark(hit.id, stamp); return r.fulfill({json: {ok: true, kind: 'note', id: hit.id, restored: 1}}); }
    return r.fulfill({status: 400, json: {}});
  });
  await page.route(`${SB}/rest/v1/app_notes**`, r => {
    const req = r.request(), q = new URL(req.url()).searchParams, id = q.get('id')?.slice(3);
    if (req.method() === 'GET') {
      if (q.get('kind') && q.get('kind') !== 'eq.note') return r.fulfill({json: []});
      return r.fulfill({json: live().filter(n => !id || n.id === id).map(n => structuredClone(n))});
    }
    if (req.method() === 'POST') {
      const body = req.postDataJSON(); posts.push(body);
      if (body.parent_note_id && level(body.parent_note_id) >= 3) return r.fulfill({status: 400, json: {code: '23514', message: 'NOTE_PARENT_DEPTH: sub-notes go 3 levels deep at most'}});
      const row = {...mk(NEW(++seq), body.title, body.parent_note_id), raw_text: body.raw_text, created_at: `2026-10-06T0${seq}:00:00Z`, updated_at: `2026-10-06T0${seq}:00:00Z`};
      db.push(row); return r.fulfill({status: 201, json: [structuredClone(row)]});
    }
    if (req.method() === 'PATCH') {
      const body = req.postDataJSON(), hit = live().filter(n => n.id === id);
      for (const n of hit) Object.assign(n, body, {updated_at: `2026-10-07T0${++clock}:00:00Z`});
      return r.fulfill({json: hit.map(n => structuredClone(n))});
    }
    if (req.method() === 'DELETE') { // 삭제 가로채기 흉내: 휴지통 표시 + 하위 노트도 같은 시각으로(app_notes_trash_cascade)
      const hit = byId(id); if (hit && !hit.deleted_at) { const stamp = `2026-10-08T0${++clock}:00:00Z`; hit.deleted_at = stamp; mark(hit.id, stamp); }
      return r.fulfill({json: []});
    }
    return r.fulfill({status: 500, json: {}});
  });
  await page.route(`${SB}/rest/v1/app_record_links?**`, r => new URL(r.request().url()).searchParams.has('note_id') ? r.fulfill({json: []}) : r.fallback());
  await openForget(page); await expect(page.locator('#basketView')).toBeVisible();
  await pickBasketView(page, 'unclassified');
  await chooseBasketKind(page, 'note');
  return {db, posts, rpc, errors};
}
const text = page => page.locator('[data-note-detail] [data-basket-read-text]');
const crumb = page => page.locator('[data-note-detail] [data-note-crumb]');
const slashNames = page => page.locator('.ed-slash[aria-label="넣을 블록"] [role="option"] .ed-slash-name').allTextContents();

for (const [name, size] of [['PC 1280', {width: 1280, height: 860}], ['폰 412', {width: 412, height: 860}]]) test.describe(`하위 노트 세 단계 (${name})`, () => {
  test.use({viewport: size, hasTouch: size.width < 761});
  const press = l => (size.width < 761 ? l.tap() : l.click());
  const openRow = async (page, id) => press(page.locator(`[data-note-row="${id}"]`).first());
  const goSub = async (page, title) => press(page.locator('[data-note-read] .ed-subnote', {hasText: title}));
  const back = page => page.evaluate(() => history.back());
  async function slash(page, typed) {
    await noteMenuAction(page, 'data-note-edit', {width: size.width});
    const field = noteField(page); await expect(field).toBeVisible();
    await field.focus(); await page.keyboard.press('Control+End'); // NTB3: 가운데를 누르면 하위 노트 줄 제목 칸에 커서가 가므로 편집기에 직접 커서
    await page.keyboard.press('Enter'); await page.keyboard.type(typed);
    await expect(page.locator('.ed-slash[aria-label="넣을 블록"]')).toBeVisible();
  }

  test('둘째 단계에서 하위 노트를 만들면 셋째 단계 — 위 줄은 세 칸, 셋째 단계에는 [하위 노트] 없음, 뒤로가기는 한 칸씩', async ({page}) => {
    const f = await fixture(page);
    await expect(page.locator(`[data-note-row="${C}"]`)).toHaveCount(0);
    await openRow(page, P); await expect(text(page)).toContainText('상위 시험 노트 본문');
    await goSub(page, '둘째 시험 노트'); await expect(text(page)).toContainText('둘째 시험 노트 본문');
    await expect(crumb(page)).toContainText('상위 시험 노트');
    // 둘째 단계(C)에서 '/' › 하위 노트 = 셋째 단계 새 노트(서버에 상위 노트 C로)
    await slash(page, '/하위');
    expect(await slashNames(page)).toEqual(['하위 노트']);
    await page.keyboard.press('Enter');
    await expect(page.locator('#toast')).toContainText('하위 노트를 만들었어요.');
    expect(f.posts.map(b => b.parent_note_id)).toEqual([C]);
    await press(page.locator('[data-note-detail] [data-note-save]'));
    await expect(page.locator('[data-note-detail] [data-note-read] .ed-subnote')).toHaveText(['셋째 시험 노트', '새 하위 노트']); // NTB2: 본문 속 블록 — 블록 없던 하위 노트는 열 때 끝에, '/' 블록은 커서 자리(끝)
    // 셋째 단계 열기: 위 줄 '상위 › 둘째 › 이 노트'
    await goSub(page, '새 하위 노트'); await expect(text(page)).toContainText('새 하위 노트');
    await expect(crumb(page).locator('.note-crumb-up')).toHaveText(['상위 시험 노트', '둘째 시험 노트']);
    await expect(crumb(page).locator('.note-crumb-here')).toHaveText('새 하위 노트');
    // 셋째 단계에는 '/' 목록에 [하위 노트]가 없다(4단계는 만들 수 없음)
    await slash(page, '/');
    expect(await slashNames(page)).not.toContain('하위 노트');
    expect(await slashNames(page)).toContain('접기 블록');
    await page.keyboard.press('Escape');
    await press(page.locator('[data-note-detail] [data-note-cancel]'));
    if (await page.locator('.kptu-ask').isVisible().catch(() => false)) await answerAsk(page, true);
    await expect(text(page)).toContainText('새 하위 노트');
    expect(f.posts.length).toBe(1);
    // 뒤로가기: 셋째 → 둘째 → 상위 → 목록
    await back(page); await expect(text(page)).toContainText('둘째 시험 노트 본문');
    await back(page); await expect(text(page)).toContainText('상위 시험 노트 본문');
    await back(page);
    await expect(page.locator('[data-note-detail]')).toBeHidden(); await expect(page.locator('[data-note-list]')).toBeVisible();
    expect(f.errors).toEqual([]);
  });

  test('셋째 단계 노트도 위 줄·뒤로가기가 맞고, 위 줄 맨 위를 누르면 바로 상위로', async ({page}) => {
    const f = await fixture(page);
    await openRow(page, P); await goSub(page, '둘째 시험 노트'); await goSub(page, '셋째 시험 노트');
    await expect(text(page)).toContainText('셋째 시험 노트 본문');
    await expect(crumb(page).locator('.note-crumb-up')).toHaveText(['상위 시험 노트', '둘째 시험 노트']);
    await expect(page.locator('[data-note-detail] [data-note-read] .ed-subnote')).toHaveCount(0);
    await press(crumb(page).locator('.note-crumb-up', {hasText: '둘째 시험 노트'}));
    await expect(text(page)).toContainText('둘째 시험 노트 본문');
    await expect(page.locator('[data-note-detail] [data-note-read] .ed-subnote')).toHaveText(['셋째 시험 노트']);
    await back(page); await expect(text(page)).toContainText('상위 시험 노트 본문');
    expect(f.errors).toEqual([]);
  });

  test('서버가 4단계를 거절하면 일상어 한 줄(상위가 휴지통이라 화면이 단계를 덜 세는 경우)', async ({page}) => {
    const f = await fixture(page, {trashed: [P]}); // C는 따로 되살린 상태: 화면에는 맨 위, 서버에는 둘째 단계
    await openRow(page, C); await goSub(page, '셋째 시험 노트');
    await slash(page, '/하위');
    await page.keyboard.press('Enter');
    await expect(page.locator('#toast')).toContainText('하위 노트는 세 단계까지만 만들 수 있어요.');
    expect(f.posts.map(b => b.parent_note_id)).toEqual([G]);
    expect(f.db.filter(n => n.parent_note_id === G)).toEqual([]);
    expect(f.errors).toEqual([]);
  });

  test('상위 노트를 지우면 하위·하위의 하위까지 휴지통, [되돌리기]로 함께 돌아온다', async ({page}) => {
    const f = await fixture(page);
    await openRow(page, P); await expect(text(page)).toContainText('상위 시험 노트 본문');
    await noteMenuAction(page, 'data-note-delete', {width: size.width});
    expect(await answerAsk(page, true)).toContain('하위 노트 2개도 함께 들어가고, 되돌리면 함께 돌아옵니다.');
    const notice = page.locator('[data-undo-notice]');
    await expect(notice.getByRole('button', {name: '되돌리기'})).toBeVisible();
    await expect(page.locator('[data-note-detail]')).toBeHidden();
    expect(f.db.filter(n => n.deleted_at).map(n => n.id).sort()).toEqual([P, C, G].sort());
    // 목록에서도 하위 노트가 맨 위로 튀어나오지 않는다
    for (const id of [P, C, G]) await expect(page.locator(`[data-note-row="${id}"]`)).toHaveCount(0);
    await expect(page.locator(`[data-note-row="${O}"]`).first()).toBeVisible();
    await notice.getByRole('button', {name: '되돌리기'}).click();
    await expect(notice).toContainText('되돌렸습니다.');
    expect(f.rpc.filter(r => r.fn === 'app_trash_restore')).toEqual([{fn: 'app_trash_restore', kind: 'note', id: P}]);
    expect(f.db.filter(n => n.deleted_at)).toEqual([]);
    await expect(page.locator(`[data-note-row="${P}"]`).first()).toBeVisible();
    await expect(page.locator(`[data-note-row="${C}"]`)).toHaveCount(0);
    await openRow(page, P); await goSub(page, '둘째 시험 노트'); await goSub(page, '셋째 시험 노트');
    await expect(text(page)).toContainText('셋째 시험 노트 본문');
    expect(f.errors).toEqual([]);
  });
});
