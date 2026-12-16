import { test, expect } from '@playwright/test';
import { openHome } from './helpers/home-entry.mjs';
import { chooseBasketKind } from './helpers/basket-kind.mjs';
import { openNoteFolderMenu } from './helpers/note-row-menu.mjs';
// X2-2 노트 기록(요청 #4187, 설계 docs/design/note-timeline.md 3·3-1, plants.md 8-1·8-2, 사용자 결정 C① 날짜 머리 + 사진 크게):
// - 기록이 켜진 폴더(위 폴더 물려받기 포함)의 노트를 열면 첫 그림부터 탭 머리 [본문] [기록 n] + 한 문장 요약. 꺼진 폴더 노트에는 탭이 없다.
// - [기록] 탭: 날짜 머리(최신 위) + 덩어리(아이콘 칩·숫자·코멘트·사진). 본문 글은 접힘. ← → 키·좌우 밀기로 바꿈.
// - [+ 기록] 판: 날짜·아이콘·숫자(📏 켰을 때만)·코멘트·이 노트 첨부 사진 고르기 → 저장(작업공간은 보내지 않음), 바로 목록 맨 위.
// - ⋯(그리고 우클릭) 메뉴 [수정]: 읽은 판(version) 조건으로 저장. [삭제]: 휴지통(deleted_at) + [되돌리기].
// - 폴더 ⋯ [기록 켜기]: 식물 틀 칸 세트 폴더면 식물 아이콘 묶음으로 서버 함수 저장. 폰 412·PC 1280. 자료는 모두 가짜(네트워크 없음).
test.use({ hasTouch: true });
const SB = 'https://xmlkxfjeagycwttklxjw.supabase.co';
const U = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==', 'base64');
const png = (id, name) => ({ drive_file_id: id, file_name: name, mime_type: 'image/png', size_bytes: 2048 });
const PLANT = { on: true, marks: [{ key: 'water', icon: 'drop', label: '물' }, { key: 'measure', icon: 'ruler', label: '키', unit: 'cm', num: true }, { key: 'issue', icon: 'warn', label: '문제', warn: true }] };
const plantDef = [{ id: 'p_num00001', name: '번호', type: 'autonum', prefix: 'P-', digits: 3 }];

async function fixture(page, width, { rootTl = null, childTl = null, records = [], defs = {} } = {}) {
  await page.setViewportSize({ width, height: width > 900 ? 800 : 900 });
  const errors = [], posts = [], patches = [], rpc = [];
  page.on('pageerror', e => errors.push(e.message));
  await openHome(page);
  const row = (id, title, folder, at, attachments = []) => ({ id, workspace_id: 'w', kind: 'note', title, raw_text: title + ' 본문 글', occurred_at: at, created_at: at, updated_at: at, archived_at: null,
    ai_export_allowed: true, attachments, metadata: folder ? { folder_id: folder } : {}, doc: null, tags: [], props: null });
  const notes = [row('n1', '가상 화분', U(2), '2026-10-05T01:00:00Z', [png('ph1', '잎.png'), png('ph2', '화분.png')]), row('n2', '그냥 노트', U(3), '2026-10-04T01:00:00Z')];
  const mk = (n, name, parent, tl, def = null) => ({ id: U(n), workspace_id: 'w', parent_id: parent, name, sort_order: n * 1024, created_at: `2026-10-0${n}T00:00:00Z`, color: null, note_sort: null, props_def: def, table_view: null, timeline_def: tl });
  // 가상 식물(기록 켜짐) > 안쪽 칸(물려받음) · 다른 폴더(꺼짐)
  const folders = [mk(1, '가상 식물', null, rootTl, defs[1] ?? null), mk(2, '안쪽 칸', U(1), childTl), mk(3, '다른 폴더', null, null)];
  const tl = records.map((r, i) => ({ id: 'r' + i, note_id: 'n1', marks: [], nums: {}, memo: null, photo_files: [], source: 'app', version: 1, created_at: `2026-10-0${i + 1}T00:00:00Z`, updated_at: `2026-10-0${i + 1}T00:00:00Z`, deleted_at: null, ...r }));
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_notes', r => {
    const q = new URL(r.request().url()).searchParams, id = (q.get('id') || '').replace(/^eq\./, '');
    if (r.request().method() !== 'GET') return r.fulfill({ status: 500, json: {} });
    if (q.get('metadata')) return r.fulfill({ json: [] });
    return r.fulfill({ json: notes.filter(n => (!q.get('kind') || 'eq.' + n.kind === q.get('kind')) && (!id || n.id === id)).map(x => structuredClone(x)) });
  });
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_note_folders', r => r.request().method() === 'GET' ? r.fulfill({ json: structuredClone(folders) }) : r.fulfill({ status: 500, json: {} }));
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/rpc/app_note_folder_set_timeline_def', r => {
    const body = r.request().postDataJSON(); rpc.push(body);
    const x = folders.find(f => f.id === body.p_id); if (!x) return r.fulfill({ status: 403, json: { message: 'NOTE_FOLDER_TIMELINE_FORBIDDEN' } });
    x.timeline_def = body.p_def; return r.fulfill({ json: { ok: true, id: body.p_id, timeline_def: body.p_def } });
  });
  let seq = 0;
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_note_timeline', async r => {
    const req = r.request(), q = new URL(req.url()).searchParams, m = req.method();
    if (m === 'GET') {
      const note = (q.get('note_id') || '').replace(/^eq\./, '');
      return r.fulfill({ json: tl.filter(x => x.note_id === note && !x.deleted_at).map(x => structuredClone(x)) });
    }
    if (m === 'POST') {
      const body = req.postDataJSON(); posts.push(body);
      const x = { id: 'new' + (++seq), marks: [], nums: {}, memo: null, photo_files: [], source: 'app', version: 1, created_at: '2026-10-06T03:00:00Z', updated_at: '2026-10-06T03:00:00Z', deleted_at: null, ...body };
      tl.push(x); return r.fulfill({ status: 201, json: [structuredClone(x)] });
    }
    if (m === 'PATCH') {
      const body = req.postDataJSON(), id = (q.get('id') || '').replace(/^eq\./, ''), ver = q.get('version'), hit = tl.find(x => x.id === id);
      patches.push({ id, version: ver, body });
      if (!hit || (ver && 'eq.' + hit.version !== ver)) return r.fulfill({ json: [] });
      Object.assign(hit, body); if (!('deleted_at' in body)) hit.version++;
      return r.fulfill({ json: [structuredClone(hit)] });
    }
    return r.fulfill({ status: 500, json: {} });
  });
  await page.route(u => u.origin === SB && u.pathname === '/functions/v1/basket-files', r => r.fulfill({ status: 200, contentType: 'image/png', body: PNG }));
  await page.route(SB + '/rest/v1/app_record_links?**', r => r.fulfill({ json: [] }));
  await page.route(SB + '/rest/v1/rpc/app_search_records', r => r.fulfill({ json: { words: [], groups: [] } }));
  await expect(page.locator('#appView')).toHaveClass(/kptu-ui-ready/, { timeout: 20000 });
  await page.waitForFunction(() => window.KPTURouter?.go); await page.evaluate(() => window.KPTURouter.go('basket'));
  await chooseBasketKind(page, 'note'); await expect(page.locator('[data-nx-count]')).toHaveText(`노트 · ${notes.length}`);
  return { tl, folders, posts, patches, rpc, errors };
}
const openNote = async (page, id) => { await page.locator(`[data-note-row="${id}"]`).first().click(); await expect(page.locator('[data-note-detail] [data-note-meta]')).toBeVisible(); };
const head = page => page.locator('[data-note-detail] .note-tl-head');
const tab = (page, t) => page.locator(`[data-note-detail] [data-tl-tab="${t}"]`);
const press = async (page, l, width) => { await expect(l).toBeVisible(); if (width < 761) await l.tap(); else await l.click(); };
const noOverflow = async page => expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);

for (const width of [412, 1280]) {
  test(`물려받은 기록: 첫 그림부터 탭 머리, [기록] 날짜 머리 + 사진, 키로 바꾸기, 꺼진 폴더는 탭 없음 (${width})`, async ({ page }) => {
    const f = await fixture(page, width, { rootTl: PLANT, records: [
      { day: '2026-09-20', marks: ['water'] },
      { day: '2026-10-01', marks: ['measure', 'issue'], nums: { measure: 64.5 }, memo: '잎 끝 마름\n물 줄임', photo_files: ['ph1', 'ph2'] },
    ] });
    // 탭 머리가 그려지기 전 모습이 없게: 노트를 열자마자 [본문]이 골라진 탭 머리가 있다.
    await openNote(page, 'n1');
    await expect(head(page)).toBeVisible();
    await expect(tab(page, 'body')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('[data-note-detail] [data-tl-n]')).toHaveText('2');
    await expect(page.locator('[data-note-detail] [data-tl-sum]')).toHaveText('기록 2개 · 마지막 5일 전');
    await expect(page.locator('[data-note-detail] [data-basket-read-text]')).toBeVisible();
    // [기록] 탭: 본문 글은 접히고 최신 날짜가 위.
    await press(page, tab(page, 'log'), width);
    await expect(tab(page, 'log')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('[data-note-detail] [data-basket-read-text]')).toBeHidden();
    await expect(page.locator('[data-note-detail] .note-tl-day-head')).toHaveText(['2026. 10. 1. (목)', '2026. 9. 20. (일)']);
    const first = page.locator('[data-note-detail] [data-tl-item="r1"]');
    await expect(first.locator('[data-tl-mark-chip]')).toHaveText(['키 64.5cm', '문제']);
    await expect(first.locator('[data-tl-photo]')).toHaveCount(2);
    await expect(first.locator('[data-tl-photo] img').first()).toHaveJSProperty('complete', true);
    // ← 키로 본문.
    await tab(page, 'log').focus(); await page.keyboard.press('ArrowLeft');
    await expect(tab(page, 'body')).toHaveAttribute('aria-selected', 'true');
    await expect(tab(page, 'body')).toBeFocused();
    await noOverflow(page);
    expect(f.errors).toEqual([]);
  });

  test(`기록이 꺼진 폴더 노트에는 탭이 없고 본문 그대로 (${width})`, async ({ page }) => {
    const f = await fixture(page, width, { rootTl: PLANT });
    await openNote(page, 'n2');
    await expect(page.locator('[data-note-detail] [data-basket-read-text]')).toBeVisible();
    await expect(head(page)).toHaveCount(0);
    await expect(page.locator('[data-note-detail] [data-note-tl]')).toBeHidden();
    expect(f.errors).toEqual([]);
  });

  test(`[+ 기록] 판: 날짜·아이콘·숫자·코멘트·사진 → 저장(작업공간 안 보냄), 수정(판 확인), 삭제 + 되돌리기 (${width})`, async ({ page }) => {
    const f = await fixture(page, width, { rootTl: PLANT, records: [{ day: '2026-10-02', marks: ['water'] }] });
    await openNote(page, 'n1');
    await press(page, tab(page, 'log'), width);
    await press(page, page.locator('[data-note-detail] .note-tl-head [data-tl-add]'), width);
    const sheet = page.locator('#noteTlSheet');
    await expect(sheet).toBeVisible();
    await expect(sheet.locator('[data-tl-day]')).toHaveValue('2026-10-06');
    // 숫자 칸은 📏를 켰을 때만.
    await expect(sheet.locator('[data-tl-num-row="measure"]')).toBeHidden();
    await press(page, sheet.locator('[data-tl-pick-mark="measure"]'), width);
    await expect(sheet.locator('[data-tl-num-row="measure"]')).toBeVisible();
    await sheet.locator('[data-tl-num="measure"]').fill('72');
    await sheet.locator('[data-tl-memo-in]').fill('큰 화분으로 옮김');
    await press(page, sheet.locator('[data-tl-pick-photo="ph2"]'), width);
    await press(page, sheet.locator('[data-tl-save]'), width);
    await expect(sheet).toHaveCount(0);
    expect(f.posts).toEqual([{ note_id: 'n1', day: '2026-10-06', marks: ['measure'], nums: { measure: 72 }, memo: '큰 화분으로 옮김', photo_files: ['ph2'] }]);
    await expect(page.locator('[data-note-detail] .note-tl-day-head').first()).toHaveText('2026. 10. 6. (화)');
    await expect(page.locator('[data-note-detail] [data-tl-n]')).toHaveText('2');
    // ⋯ [수정]: 읽은 판 조건.
    const item = page.locator('[data-note-detail] [data-tl-item="new1"]');
    await press(page, item.locator('[data-tl-more]'), width);
    await page.locator('.row-menu, #rowMenu, [data-row-menu]').getByText('수정', { exact: true }).click();
    await expect(sheet).toBeVisible();
    await expect(sheet.locator('[data-tl-memo-in]')).toHaveValue('큰 화분으로 옮김');
    await sheet.locator('[data-tl-memo-in]').fill('큰 화분으로 옮김. 뿌리 꽉 참');
    await press(page, sheet.locator('[data-tl-save]'), width);
    await expect(sheet).toHaveCount(0);
    expect(f.patches.at(-1)).toMatchObject({ id: 'new1', version: 'eq.1' });
    expect(f.patches.at(-1).body.memo).toBe('큰 화분으로 옮김. 뿌리 꽉 참');
    await expect(item.locator('[data-tl-memo]')).toHaveText('큰 화분으로 옮김. 뿌리 꽉 참');
    // ⋯ [삭제]: 휴지통 + 되돌리기.
    await press(page, item.locator('[data-tl-more]'), width);
    await page.locator('.row-menu, #rowMenu, [data-row-menu]').getByText('삭제', { exact: true }).click();
    await expect(item).toHaveCount(0);
    expect(f.patches.at(-1).body.deleted_at).toBeTruthy();
    await page.getByRole('button', { name: '되돌리기' }).click();
    await expect(page.locator('[data-note-detail] [data-tl-item="new1"]')).toBeVisible();
    expect(f.patches.at(-1).body).toEqual({ deleted_at: null });
    await noOverflow(page);
    expect(f.errors).toEqual([]);
  });

  test(`폴더 ⋯ [기록 켜기]: 식물 칸 세트 폴더는 식물 아이콘으로 저장, 다시 누르면 [기록 끄기] (${width})`, async ({ page }) => {
    const f = await fixture(page, width, { defs: { 1: plantDef } });
    await openNoteFolderMenu(page, U(1), { root: '[data-nx-tree], #noteRows', tap: width < 761, menu: false });
    await press(page, page.locator('#noteDocMenu [data-nx-timeline]'), width);
    await expect.poll(() => f.rpc.length).toBe(1);
    expect(f.rpc[0].p_def.on).toBe(true);
    expect(f.rpc[0].p_def.marks.map(m => m.key)).toEqual(['water', 'feed', 'repot', 'measure', 'issue']);
    await openNoteFolderMenu(page, U(1), { root: '[data-nx-tree], #noteRows', tap: width < 761, menu: false });
    await expect(page.locator('#noteDocMenu [data-nx-timeline]')).toHaveText('기록 끄기');
    await press(page, page.locator('#noteDocMenu [data-nx-timeline]'), width);
    await expect.poll(() => f.rpc.length).toBe(2);
    expect(f.rpc[1].p_def).toMatchObject({ on: false });
    expect(f.rpc[1].p_def.marks).toHaveLength(5); // 끌 때 아이콘 묶음은 그대로 둔다
    expect(f.errors).toEqual([]);
  });
}

test('PC 우클릭도 같은 기록 메뉴 (1280)', async ({ page }) => {
  const f = await fixture(page, 1280, { rootTl: PLANT, records: [{ day: '2026-10-02', marks: ['water'] }] });
  await openNote(page, 'n1');
  await tab(page, 'log').click();
  await page.locator('[data-note-detail] [data-tl-item="r0"]').click({ button: 'right' });
  const menu = page.locator('.row-menu, #rowMenu, [data-row-menu]');
  await expect(menu.getByText('수정', { exact: true })).toBeVisible();
  await expect(menu.getByText('삭제', { exact: true })).toBeVisible();
  expect(f.errors).toEqual([]);
});
