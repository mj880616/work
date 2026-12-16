import { test, expect } from '@playwright/test';
import { openHome } from './helpers/home-entry.mjs';
import { chooseBasketKind } from './helpers/basket-kind.mjs';
import { openNoteFolderMenu } from './helpers/note-row-menu.mjs';
import { installViewPrefsServer } from './helpers/view-prefs-server.mjs';
// PLT-틀 ①(요청 #4187, 설계 docs/design/plants.md 2-1·3-2·9절 ①, 사용자 결정 2026-12-12 '8절 추천대로'):
// - 칸이 없는 폴더 ⋯ [속성 칸…] 창의 [틀로 시작 ▾] → '식물' = 번호(P-, 3자리)·종류·심은 때(나이 표시)·장소·상태(떠나보냄 = 끝)·문제 여섯 칸을 서버 함수로 한 번에 저장.
// - 그 폴더에 새 노트를 만들면 다음 번호(그 칸의 가장 큰 번호 + 1)를 속성 저장 길(읽은 판 조건)로 한 번 채움.
// - 번호를 손으로 고칠 때 같은 번호는 막음(저장 없음). 날짜 칸 나이 표시는 노트 속성 줄 · 표 칸에 '1년 3개월'처럼 보이고, 날짜를 고치면 바로 바뀜.
// - 열 때 깜박임 없음: 속성 줄의 나이는 처음 그림부터 있음. 폰 412·PC 1280. 자료는 모두 가짜(네트워크 없음).
test.use({ hasTouch: true });
const SB = 'https://xmlkxfjeagycwttklxjw.supabase.co';
const U = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const NUM = 'p_num00001', DAY = 'p_day00001', KIND = 'p_kind0001';
const plantDef = [{ id: NUM, name: '번호', type: 'autonum', prefix: 'P-', digits: 3 }, { id: KIND, name: '종류', type: 'text' }, { id: DAY, name: '심은 때', type: 'date', age: true }];
// 화면 시계는 openHome이 2026-10-06(서울)로 고정한다 → 2025-07-06 = '1년 3개월', 2026-05-06 = '5개월'.
const AGO15 = '2025-07-06', AGO5 = '2026-05-06';

async function fixture(page, width, { defs = {}, props = {}, list = false } = {}) {
  await page.setViewportSize({ width, height: width > 900 ? 800 : 900 });
  const errors = [], patches = [], posts = [], rpc = [];
  page.on('pageerror', e => errors.push(e.message));
  if (list) await installViewPrefsServer(page, { note_view: 'list' });
  await openHome(page);
  const row = (id, title, folder, at, p = null) => ({ id, workspace_id: 'w', kind: 'note', title, raw_text: title + ' 본문', occurred_at: at, created_at: at, updated_at: at, archived_at: null,
    ai_export_allowed: true, attachments: [], metadata: folder ? { folder_id: folder } : {}, doc: null, tags: [], props: p });
  const rows = [row('n1', '가 식물', U(1), '2026-10-16T01:00:00Z', props.n1 ?? null), row('n2', '나 식물', U(1), '2026-10-15T01:00:00Z', props.n2 ?? null), row('n3', '다 노트', U(2), '2026-10-14T01:00:00Z')];
  const mk = (n, name) => ({ id: U(n), workspace_id: 'w', parent_id: null, name, sort_order: n * 1024, created_at: `2026-10-0${n}T00:00:00Z`, color: null, note_sort: null, props_def: defs[n] ?? null, table_view: null });
  const folders = [mk(1, '가상 식물'), mk(2, '빈 폴더')];
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_notes', async r => {
    const req = r.request(), q = new URL(req.url()).searchParams, id = (q.get('id') || '').replace(/^eq\./, '');
    if (req.method() === 'PATCH') {
      const body = req.postDataJSON(), hit = rows.find(n => n.id === id);
      patches.push({ id, version: (q.get('updated_at') || '').replace(/^eq\./, ''), body });
      if (!hit || (q.get('updated_at') && 'eq.' + hit.updated_at !== q.get('updated_at'))) return r.fulfill({ json: [] });
      Object.assign(hit, structuredClone(body)); return r.fulfill({ json: [structuredClone(hit)] });
    }
    if (req.method() === 'POST') {
      const body = req.postDataJSON(); posts.push(body);
      const x = { ...row('n-new', body.title, null, '2026-10-20T01:00:00Z'), raw_text: body.raw_text }; rows.unshift(x); return r.fulfill({ status: 201, json: [structuredClone(x)] });
    }
    if (req.method() !== 'GET') return r.fulfill({ status: 500, json: {} });
    if (q.get('metadata')) return r.fulfill({ json: [] });
    return r.fulfill({ json: rows.filter(n => (!q.get('kind') || 'eq.' + n.kind === q.get('kind')) && (!id || n.id === id)).map(x => structuredClone(x)) });
  });
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_note_folders', r => r.request().method() === 'GET' ? r.fulfill({ json: structuredClone(folders) }) : r.fulfill({ status: 500, json: {} }));
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/rpc/app_note_folder_set_props_def', async r => {
    const body = r.request().postDataJSON(); rpc.push(body);
    const x = folders.find(f => f.id === body.p_id); if (!x) return r.fulfill({ status: 403, json: { message: 'NOTE_FOLDER_PROPS_FORBIDDEN' } });
    x.props_def = body.p_def; return r.fulfill({ json: { ok: true, id: body.p_id, props_def: body.p_def } });
  });
  // X2-2: 틀로 시작하면 그 틀의 기록 아이콘 묶음도 켠다(폴더 기록 설정이 없을 때만, 서버 함수 하나).
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/rpc/app_note_folder_set_timeline_def', async r => {
    const body = r.request().postDataJSON(); rpc.push({ timeline: body });
    const x = folders.find(f => f.id === body.p_id); if (!x) return r.fulfill({ status: 403, json: { message: 'NOTE_FOLDER_TIMELINE_FORBIDDEN' } });
    x.timeline_def = body.p_def; return r.fulfill({ json: { ok: true, id: body.p_id, timeline_def: body.p_def } });
  });
  await page.route(SB + '/rest/v1/app_record_links?**', r => r.fulfill({ json: [] }));
  await page.route(SB + '/rest/v1/rpc/app_search_records', r => r.fulfill({ json: { words: [], groups: [] } }));
  await expect(page.locator('#appView')).toHaveClass(/kptu-ui-ready/, { timeout: 20000 });
  await page.waitForFunction(() => window.KPTURouter?.go); await page.evaluate(() => window.KPTURouter.go('basket'));
  await chooseBasketKind(page, 'note'); await expect(page.locator('[data-nx-count]')).toHaveText(`노트 · ${rows.length}`);
  return { rows, folders, patches, posts, rpc, errors };
}
const editor = page => page.locator('#notePropsSheet, #notePropsPanel');
const press = async (page, l, width) => { await expect(l).toBeVisible(); if (width < 761) await l.tap(); else await l.click(); };
async function openEditor(page, id, width) {
  await openNoteFolderMenu(page, id, { root: '[data-nx-tree], #noteRows', tap: width < 761, menu: false });
  await press(page, page.locator('#noteDocMenu [data-nx-props]'), width);
  await expect(editor(page)).toBeVisible();
}
const openNote = async (page, id) => { await page.locator(`[data-note-row="${id}"]`).first().click(); await expect(page.locator('[data-note-detail] [data-note-meta]')).toBeVisible(); };
const propsBox = page => page.locator('[data-note-detail] [data-note-props]');
const noOverflow = async page => expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);

for (const width of [412, 1280]) {
  test(`[틀로 시작 ▾] 식물 → 여섯 칸 한 번에 저장, 칸이 있으면 틀 고르기 없음 (${width})`, async ({ page }) => {
    const f = await fixture(page, width);
    await openEditor(page, U(2), width);
    const tpl = editor(page).locator('[data-np-ed-tpl]');
    await expect(tpl).toBeVisible();
    await expect(tpl.locator('option')).toHaveText(['틀로 시작', '식물']);
    await tpl.selectOption('plant');
    await expect.poll(() => f.rpc.length).toBe(2);
    const def = f.rpc[0].p_def;
    // 칸 세트 저장 뒤 기록도 켜짐(식물 아이콘 물·비료·분갈이·키·문제).
    expect(f.rpc[1].timeline.p_id).toBe(U(2));
    expect(f.rpc[1].timeline.p_def.marks.map(m => m.icon)).toEqual(['drop', 'sprout', 'pot', 'ruler', 'warn']);
    expect(def.map(p => [p.name, p.type])).toEqual([['번호', 'autonum'], ['종류', 'text'], ['심은 때', 'date'], ['장소', 'select'], ['상태', 'status'], ['문제', 'text']]);
    expect(def[0]).toMatchObject({ prefix: 'P-', digits: 3 });
    expect(def[2].age).toBe(true);
    expect(def[4].options.map(o => [o.name, o.group])).toEqual([['좋음', 'doing'], ['보통', 'doing'], ['나쁨', 'doing'], ['쉼', 'todo'], ['떠나보냄', 'done']]);
    // 칸이 생기면 틀 고르기는 사라지고, 번호 칸은 앞글자, 날짜 칸은 [나이] 체크가 보인다.
    await expect(editor(page).locator('[data-np-ed-row]')).toHaveCount(6);
    await expect(tpl).toHaveCount(0);
    await expect(editor(page).locator(`[data-np-ed-prefix="${def[0].id}"]`)).toHaveValue('P-');
    await expect(editor(page).locator(`[data-np-ed-age="${def[2].id}"]`)).toBeChecked();
    // [나이] 끄기 → 서버 저장(age 키 빠짐)
    await editor(page).locator(`[data-np-ed-age="${def[2].id}"]`).click();
    await expect.poll(() => f.rpc.length).toBe(3);
    expect('age' in f.rpc[2].p_def[2]).toBe(false);
    await noOverflow(page);
    expect(f.errors).toEqual([]);
  });

  test(`번호 겹침 막기 · 나이는 속성 줄에 처음부터, 날짜를 고치면 바로 바뀜 (${width})`, async ({ page }) => {
    const day = AGO15;
    const f = await fixture(page, width, { defs: { 1: plantDef }, props: { n1: { [NUM]: 'P-004', [DAY]: day }, n2: { [NUM]: 'P-011' } } });
    // 나이: 노트를 연 첫 그림부터 '1년 3개월'(늦게 붙지 않음)
    await openNote(page, 'n1');
    const box = propsBox(page);
    await expect(box.locator('.np-name')).toHaveText(['번호', '종류', '심은 때']);
    await expect(box.locator(`[data-np="${DAY}"] [data-np-age]`)).toHaveText('1년 3개월');
    // 날짜를 고치면 나이가 바로 바뀜(저장도 됨)
    const dayIn = box.locator(`[data-np-in="${DAY}"]`);
    await dayIn.fill(AGO5); await dayIn.dispatchEvent('change');
    await expect(box.locator(`[data-np="${DAY}"] [data-np-age]`)).toHaveText('5개월');
    await expect.poll(() => f.patches.length).toBe(1);
    // 같은 번호(다른 노트의 P-011)는 막음: 저장 없음, 안내
    const num = box.locator(`[data-np-in="${NUM}"]`);
    await expect(num).toHaveValue('P-004');
    await num.fill('P-011'); await num.press('Enter');
    await expect.poll(() => num.evaluate(el => el.validationMessage)).toBe('이미 있는 번호예요.');
    expect(f.patches.length).toBe(1);
    await num.fill('P-007'); await num.press('Enter');
    await expect.poll(() => f.patches.length).toBe(2);
    expect(f.patches[1].body.props[NUM]).toBe('P-007');
    await noOverflow(page);
    expect(f.errors).toEqual([]);
  });

  test(`번호 자동: 그 폴더에 새 노트를 만들면 다음 번호를 한 번 채움 (${width})`, async ({ page }) => {
    const f = await fixture(page, width, { defs: { 1: plantDef }, props: { n1: { [NUM]: 'P-004' }, n2: { [NUM]: 'P-011' } } });
    // 그 폴더에서 새 노트 → 다음 번호 P-012 (그 칸의 가장 큰 번호 + 1)
    await openNoteFolderMenu(page, U(1), { tap: width < 761 });
    await press(page, page.locator('#noteDocMenu [data-nx-new-note]'), width);
    const win = page.locator('#edWindow');
    await expect(win.locator('[data-edw-folder]')).toHaveText('가상 식물 ▾');
    await win.locator('[data-edw-title]').fill('새 식물');
    await win.locator('.ed-window-body .ProseMirror').click(); await page.keyboard.type('합성 본문');
    await win.locator('[data-edw-save]').click();
    await expect(win).toHaveCount(0);
    await expect.poll(() => f.rows.find(r => r.id === 'n-new')?.props?.[NUM]).toBe('P-012');
    const fill = f.patches.find(p => p.id === 'n-new' && p.body.props);
    expect(fill.body.props).toEqual({ [NUM]: 'P-012' });
    expect(f.patches.filter(p => p.id === 'n-new' && p.body.props)).toHaveLength(1); // 한 번만
    expect(fill.version).toBe('2026-10-20T01:00:00Z'); // 읽은 판 조건(폴더 넣기가 돌려준 판)
    await noOverflow(page);
    expect(f.errors).toEqual([]);
  });
}

test('표 칸: 번호는 그대로, 나이 표시 날짜는 날짜 옆에 나이 (PC 1280)', async ({ page }) => {
  const f = await fixture(page, 1280, { list: true, defs: { 1: plantDef }, props: { n1: { [NUM]: 'P-004', [DAY]: AGO15 }, n2: { [NUM]: 'P-011', [DAY]: AGO5 } } });
  await expect(page.locator('#basketView [data-note-view="list"]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#basketView [data-nt-folder]').filter({ visible: true }).click();
  await page.locator('#noteDocMenu [data-nl-folder-set]').filter({ hasText: '가상 식물' }).click();
  await expect(page.locator('#noteDocMenu')).toBeHidden();
  const cell = (id, prop) => page.locator(`#basketView [data-note-rows] [data-nx-note="${id}"] [data-nl-cell="p:${prop}"]`);
  await expect(cell('n1', NUM)).toHaveText('P-004');
  await expect(cell('n1', DAY).locator('.nl-prop-age')).toHaveText('1년 3개월');
  await expect(cell('n2', DAY).locator('.nl-prop-age')).toHaveText('5개월');
  const w = await cell('n1', DAY).evaluate(el => el.getBoundingClientRect().width);
  expect(w).toBeGreaterThan(120);
  await noOverflow(page);
  expect(f.errors).toEqual([]);
});
