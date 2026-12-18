import { test, expect } from '@playwright/test';
import { openHome } from './helpers/home-entry.mjs';
import { chooseBasketKind } from './helpers/basket-kind.mjs';
import { installViewPrefsServer } from './helpers/view-prefs-server.mjs';
// NTP-표(요청 #3640 ③, 설계 docs/design/note-properties.md 3-1, 시안 docs/design/approved/note-properties.html, 사용자 결정 2026-12-11 '추천안 그대로'):
// [목록] 거르기 줄 [폴더 ▾]로 폴더를 고르면 그 폴더(와 하위 폴더) 노트만 보이고 그 폴더 속성이 칸이 된다. 속성 칸 머리 = 정렬, '보일 칸'에서 속성 칸 켜기·끄기 —
// 둘 다 폴더마다 서버(table_view, 주인 판정 함수 app_note_folder_set_table_view). PC·펼친 폴드는 칸 안을 눌러 그 값만 고친다(노트 열기 속성 줄과 같은 칸,
// 읽은 판 조건 저장). 폰은 머리 줄 없이 아래 작은 줄에 값. 자료는 모두 가짜(네트워크 없음).
const SB = 'https://xmlkxfjeagycwttklxjw.supabase.co';
const U = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const DAY = 'p_day00001', MONEY = 'p_money001', STATE = 'p_state001';
const DEF = [
  { id: DAY, name: '회의일', type: 'date' },
  { id: MONEY, name: '금액', type: 'number', unit: '원' },
  { id: STATE, name: '상태', type: 'status', options: [{ id: 'o_todo0001', name: '할 일', color: 1, group: 'todo' }, { id: 'o_doing001', name: '진행', color: 3, group: 'doing' }, { id: 'o_done0001', name: '끝', color: 5, group: 'done' }] },
];
const rowsBox = page => page.locator('#basketView [data-note-rows]');
const head = page => rowsBox(page).locator('[data-nl-head]');
const cell = (page, id, prop) => rowsBox(page).locator(`[data-nx-note="${id}"] [data-nl-cell="p:${prop}"]`);
async function fixture(page, width, { touch = false, tableView = null } = {}) {
  await page.setViewportSize({ width, height: 800 });
  const errors = [], patches = [], views = [];
  page.on('pageerror', e => errors.push(e.message));
  await installViewPrefsServer(page, { note_view: 'list' });
  await openHome(page);
  const row = (id, title, folder, at, props = null) => ({ id, workspace_id: 'w', kind: 'note', title, raw_text: title + ' 본문', occurred_at: at, created_at: at, updated_at: at, archived_at: null,
    ai_export_allowed: true, attachments: [], metadata: { folder_id: folder }, doc: null, tags: [], props });
  const rows = [
    row('n1', '가 노트', U(1), '2026-10-16T01:00:00Z', { [DAY]: '2026-12-18', [MONEY]: 1200000, [STATE]: 'o_doing001' }),
    row('n2', '나 노트', U(2), '2026-10-15T01:00:00Z', { [MONEY]: 300 }),
    row('n3', '다 노트', U(3), '2026-10-14T01:00:00Z'),
  ];
  const folders = [
    { id: U(1), workspace_id: 'w', parent_id: null, name: '갑 폴더', sort_order: 1024, created_at: '2026-10-01T00:00:00Z', color: null, note_sort: null, props_def: DEF, table_view: tableView },
    { id: U(2), workspace_id: 'w', parent_id: U(1), name: '을 폴더', sort_order: 2048, created_at: '2026-10-02T00:00:00Z', color: null, note_sort: null, props_def: null, table_view: null },
    { id: U(3), workspace_id: 'w', parent_id: null, name: '병 폴더', sort_order: 3072, created_at: '2026-10-03T00:00:00Z', color: null, note_sort: null, props_def: null, table_view: null },
  ];
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_notes', async r => {
    const req = r.request(), q = new URL(req.url()).searchParams, id = (q.get('id') || '').replace(/^eq\./, '');
    if (req.method() === 'PATCH') {
      const body = req.postDataJSON(), hit = rows.find(n => n.id === id);
      patches.push({ id, version: (q.get('updated_at') || '').replace(/^eq\./, ''), body });
      if (!hit || (q.get('updated_at') && 'eq.' + hit.updated_at !== q.get('updated_at'))) return r.fulfill({ json: [] });
      Object.assign(hit, structuredClone(body)); return r.fulfill({ json: [structuredClone(hit)] });
    }
    if (req.method() !== 'GET') return r.fulfill({ status: 500, json: {} });
    if (q.get('metadata')) return r.fulfill({ json: [] });
    return r.fulfill({ json: rows.filter(n => (!q.get('kind') || 'eq.' + n.kind === q.get('kind')) && (!id || n.id === id)).map(x => structuredClone(x)) });
  });
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_note_folders', r => r.request().method() === 'GET' ? r.fulfill({ json: structuredClone(folders) }) : r.fulfill({ status: 500, json: {} }));
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/rpc/app_note_folder_set_table_view', async r => {
    const body = r.request().postDataJSON(); views.push(body);
    const x = folders.find(f => f.id === body.p_id); if (!x) return r.fulfill({ status: 403, json: { message: 'NOTE_FOLDER_PROPS_FORBIDDEN' } });
    x.table_view = body.p_view; return r.fulfill({ json: { ok: true, id: body.p_id, table_view: body.p_view } });
  });
  await page.route(SB + '/rest/v1/app_record_links?**', r => r.fulfill({ json: [] }));
  const show = async () => {
    await expect(page.locator('#appView')).toHaveClass(/kptu-ui-ready/, { timeout: 20000 });
    await page.waitForFunction(() => window.KPTURouter?.go); await page.evaluate(() => window.KPTURouter.go('basket'));
    await chooseBasketKind(page, 'note'); await expect(page.locator('[data-nx-count]')).toHaveText('노트 · 3');
    await expect(page.locator('#basketView [data-note-view="list"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(rowsBox(page).locator('.nl-cols')).toHaveCount(3);
  };
  await show();
  return { rows, folders, patches, views, errors, show };
}
async function pickFolder(page, name, { touch = false } = {}) {
  // PC·펼친 폴드는 거르기 줄 칩, 폰은 얇은 머리 줄 단추(빈 띠를 더하지 않음).
  const chip = page.locator('#basketView [data-nt-folder], #basketView [data-nl-ph-folder]').filter({ visible: true });
  await expect(chip).toHaveCount(1);
  await expect(chip).toHaveText(/폴더|갑|을|병/);
  if (touch) await chip.tap(); else await chip.click();
  const item = page.locator('#noteDocMenu [data-nl-folder-set]').filter({ hasText: name });
  if (touch) await item.tap(); else await item.click();
  await expect(page.locator('#noteDocMenu')).toBeHidden();
}
const noOverflow = async page => expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);

test.describe('PC 1280 마우스', () => {
  test.use({ hasTouch: false });
  test('[폴더 ▾]로 폴더를 고르면 그 폴더·하위 폴더 노트만, 속성이 칸으로 · 머리 눌러 정렬 · 보일 칸 · 설정은 폴더마다 서버', async ({ page }) => {
    const f = await fixture(page, 1280);
    // 고르기 전: 공통 칸만.
    await expect(head(page).locator('[data-nl-col^="p:"]')).toHaveCount(0);
    // 시안 표 보기 가: 칩 글자 '폴더: ○○'(안 고르면 '전체'), 거르기 줄 오른쪽 끝 '노트 N'(거르면 보이는 줄 수).
    const chipCount = page.locator('#basketView [data-nt-chips] [data-nl-chip-count]');
    await expect(page.locator('#basketView [data-nt-folder]')).toContainText('폴더: 전체');
    await expect(chipCount).toHaveText('노트 3');
    await pickFolder(page, '갑 폴더');
    await expect(page.locator('#basketView [data-nt-folder]')).toContainText('폴더: 갑 폴더');
    await expect(chipCount).toHaveText('노트 2');
    const chipBox = await page.locator('#basketView [data-nt-chips]').boundingBox(), countBox = await chipCount.boundingBox();
    expect(chipBox.x + chipBox.width - (countBox.x + countBox.width)).toBeLessThanOrEqual(16); // 오른쪽 끝
    await expect(rowsBox(page).locator('[data-nx-note]')).toHaveCount(2); // 갑 + 하위 을 폴더
    await expect(rowsBox(page).locator('[data-nx-note="n3"]')).toHaveCount(0);
    await expect(head(page).locator('[data-nl-col^="p:"]')).toHaveText(['회의일', '금액', '상태']);
    await expect(cell(page, 'n1', DAY)).toHaveText('12.18 (금)');
    await expect(cell(page, 'n1', MONEY)).toHaveText('1,200,000원');
    await expect(cell(page, 'n1', STATE)).toHaveText('진행');
    await expect(cell(page, 'n2', MONEY)).toHaveText('300원');
    // 머리 줄과 줄 칸이 같은 자리(같은 그리드).
    const hx = await head(page).locator(`[data-nl-col="p:${MONEY}"]`).boundingBox(), cx = await cell(page, 'n1', MONEY).boundingBox();
    expect(Math.abs(hx.x - cx.x)).toBeLessThanOrEqual(1);
    // [금액] 머리 = 정렬(처음 오름 → 다시 누르면 내림), 폴더 표 설정으로 서버에.
    await head(page).locator(`[data-nl-col="p:${MONEY}"] [data-head-sort]`).click();
    await expect.poll(() => f.views.length).toBe(1);
    expect(f.views[0]).toEqual({ p_id: U(1), p_view: { sort: { key: `p:${MONEY}`, dir: 'asc' } } });
    await expect(rowsBox(page).locator('[data-nx-note]')).toHaveText([/나 노트/, /가 노트/]);
    await head(page).locator(`[data-nl-col="p:${MONEY}"] [data-head-sort]`).click();
    await expect.poll(() => f.views.at(-1)?.p_view?.sort?.dir).toBe('desc');
    await expect(rowsBox(page).locator('[data-nx-note]')).toHaveText([/가 노트/, /나 노트/]);
    // 보일 칸: [상태] 끄기 → cols(칸 세트 차례) 저장, 칸이 빠짐.
    await head(page).locator('[data-nl-cols-menu]').click();
    await page.locator(`#noteDocMenu [data-nl-prop-toggle="${STATE}"]`).click();
    await expect.poll(() => f.views.at(-1)?.p_view?.cols).toEqual([DAY, MONEY]);
    await page.keyboard.press('Escape');
    await expect(head(page).locator('[data-nl-col^="p:"]')).toHaveText(['회의일', '금액']);
    // 다시 열어도(서버 값) 같은 칸·정렬. 고른 폴더는 이번 접속만이라 다시 고른다.
    await page.reload(); await f.show();
    await expect(head(page).locator('[data-nl-col^="p:"]')).toHaveCount(0);
    await pickFolder(page, '갑 폴더');
    await expect(head(page).locator('[data-nl-col^="p:"]')).toHaveText(['회의일', '금액']);
    await expect(rowsBox(page).locator('[data-nx-note]')).toHaveText([/가 노트/, /나 노트/]);
    // '전체'로 돌아가면 노트 셋, 속성 칸 없음.
    await pickFolder(page, '전체');
    await expect(rowsBox(page).locator('[data-nx-note]')).toHaveCount(3);
    await expect(head(page).locator('[data-nl-col^="p:"]')).toHaveCount(0);
    await noOverflow(page);
    expect(f.errors).toEqual([]);
  });
  test('속성 칸 너비: 칸 오른쪽 금을 끌면 그 폴더 table_view.widths에 저장(화면 종류별) · 다시 열어도 같은 폭 · Home은 기본 폭 · 다른 폴더·공통 칸 저장과 섞이지 않음', async ({ page }) => {
    const f = await fixture(page, 1280, { tableView: { cols: [DAY, MONEY, STATE] } });
    await pickFolder(page, '갑 폴더');
    const money = head(page).locator(`[data-nl-col="p:${MONEY}"]`), grip = money.locator(`[data-col-grip="p:${MONEY}"]`);
    // 마지막 칸(상태)은 금 없음 — 공통 칸과 같은 규칙.
    await expect(head(page).locator(`[data-col-grip="p:${STATE}"]`)).toHaveCount(0);
    const before = (await cell(page, 'n1', MONEY).boundingBox()).width;
    const g = await grip.boundingBox();
    await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2); await page.mouse.down();
    await page.mouse.move(g.x + g.width / 2 + 20, g.y + g.height / 2, { steps: 4 });
    await page.mouse.move(g.x + g.width / 2 + 44, g.y + g.height / 2, { steps: 4 }); await page.mouse.up();
    await expect.poll(() => f.views.at(-1)?.p_view?.widths?.[MONEY] ?? 0).toBeGreaterThan(before + 30);
    const saved = f.views.at(-1).p_view;
    expect(saved.cols).toEqual([DAY, MONEY, STATE]); // 다른 표 설정은 그대로
    expect(Object.keys(saved.widths)).toEqual([MONEY]); // PC는 꼬리 없음
    await expect.poll(async () => Math.round((await cell(page, 'n1', MONEY).boundingBox()).width)).toBe(saved.widths[MONEY]);
    // 머리 칸과 줄 칸이 같은 폭(같은 그리드).
    expect(Math.abs((await money.boundingBox()).width - (await cell(page, 'n1', MONEY).boundingBox()).width)).toBeLessThanOrEqual(1);
    // 다시 열어도(서버 값) 같은 폭.
    await page.reload(); await f.show(); await pickFolder(page, '갑 폴더');
    await expect.poll(async () => Math.round((await cell(page, 'n1', MONEY).boundingBox()).width)).toBe(saved.widths[MONEY]);
    // 키보드: 금에 초점 → → 8px 넓게 → Home 기본 폭(widths가 비면 칸 자체를 지움).
    await grip.focus(); await page.keyboard.press('ArrowRight');
    await expect.poll(() => f.views.at(-1)?.p_view?.widths?.[MONEY]).toBe(saved.widths[MONEY] + 8);
    await page.keyboard.press('Home');
    await expect.poll(() => 'widths' in (f.views.at(-1)?.p_view || {})).toBe(false);
    await expect.poll(async () => Math.round((await cell(page, 'n1', MONEY).boundingBox()).width)).toBe(Math.round(before));
    // 다른 폴더(속성 없음)를 고르면 저장 없음, 공통 칸 너비는 지금처럼 view_prefs(폴더 표 설정에 들어가지 않음).
    const n = f.views.length;
    await pickFolder(page, '병 폴더');
    await head(page).locator('[data-col-grip="folder"]').focus(); await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(300);
    expect(f.views.length).toBe(n);
    expect(f.errors).toEqual([]);
  });
  test('칸 안 고치기: 속성 칸을 누르면 그 값만 고치는 작은 칸(노트는 열리지 않음) · Enter 저장(읽은 판 조건) · Esc는 저장 없이 닫힘 · 줄 나머지는 노트 열기', async ({ page }) => {
    const f = await fixture(page, 1280);
    await pickFolder(page, '갑 폴더');
    await cell(page, 'n2', MONEY).click();
    const pop = page.locator('#basketView [data-nl-prop-pop]');
    await expect(pop).toBeVisible();
    await expect(page.locator('[data-note-detail]')).toBeHidden();
    const input = pop.locator(`[data-np-in="${MONEY}"]`);
    await expect(input).toBeFocused();
    await input.fill('1500');
    await input.press('Enter');
    await expect(pop).toBeHidden();
    await expect.poll(() => f.patches.length).toBe(1);
    expect(f.patches[0]).toMatchObject({ id: 'n2', version: '2026-10-15T01:00:00Z' });
    expect(f.patches[0].body.props).toEqual({ [MONEY]: 1500 });
    await expect(cell(page, 'n2', MONEY)).toHaveText('1,500원');
    // 상태(고르기): 고르면 바로 저장.
    await cell(page, 'n2', STATE).click();
    await expect(pop).toBeVisible();
    await pop.locator(`[data-np-in="${STATE}"]`).selectOption('o_done0001');
    await expect.poll(() => f.patches.length).toBe(2);
    expect(f.patches[1].body.props).toEqual({ [MONEY]: 1500, [STATE]: 'o_done0001' });
    await expect(cell(page, 'n2', STATE)).toHaveText('끝');
    // Esc: 저장 없이 닫힘, 초점은 그 줄.
    await cell(page, 'n1', MONEY).click();
    await pop.locator(`[data-np-in="${MONEY}"]`).fill('9');
    await page.keyboard.press('Escape');
    await expect(pop).toBeHidden();
    expect(f.patches).toHaveLength(2);
    await expect(rowsBox(page).locator('[data-nx-note="n1"] [data-note-row]')).toBeFocused();
    // 줄 나머지(제목) = 노트 열기.
    await rowsBox(page).locator('[data-nx-note="n1"] .basket-title-text').click();
    await expect(page.locator('[data-note-detail]')).toBeVisible();
    expect(f.errors).toEqual([]);
  });
});

test.describe('폰 412', () => {
  test.use({ hasTouch: true, isMobile: true });
  test('머리 줄 없이 아래 작은 줄에 속성 값 · 줄을 누르면 노트 열기(칸 안 고치기 없음)', async ({ page }) => {
    const f = await fixture(page, 412, { touch: true });
    await expect(page.locator('#basketView [data-nt-chips]')).toBeHidden(); // 폰: 거르기 줄 없음(빈 띠 없음) — [폴더 ▾]는 머리 줄
    const count = page.locator('#basketView [data-nl-ph-count]'), recent = page.locator('#basketView [data-nx-recent]');
    await expect(count).toHaveText('노트 3');
    await expect(recent).toBeVisible();
    await pickFolder(page, '갑 폴더', { touch: true });
    await expect(page.locator('#basketView [data-nl-ph-folder]')).toContainText('갑 폴더'); // 고르면 그 폴더 이름(고르기 전은 '폴더 ▾')
    await expect(page.locator('#basketView [data-nl-ph-folder]')).toHaveAttribute('aria-pressed', 'true');
    // 고른 폴더 기준: '노트 N'은 거른 줄 수, '최근' 상자는 찾을 때처럼 두지 않음(시안 표 보기 가 폰).
    await expect(count).toHaveText('노트 2');
    await expect(recent).toBeHidden();
    await expect(page.locator('#basketView [data-nl-ph-recent]')).toBeHidden();
    await expect(rowsBox(page).locator('[data-nx-note]')).toHaveCount(2);
    await expect(head(page)).toBeHidden();
    await expect(rowsBox(page).locator('[data-nx-note="n1"] .note-row')).toContainText('1,200,000원');
    await expect(rowsBox(page).locator('[data-nx-note="n1"] .note-row')).toContainText('진행');
    await cell(page, 'n1', MONEY).tap();
    await expect(page.locator('#basketView [data-nl-prop-pop]')).toBeHidden();
    await expect(page.locator('[data-note-detail]')).toBeVisible();
    await noOverflow(page);
    expect(f.errors).toEqual([]);
  });
});

// NTP-달력(요청 #3640 ④, 설계 4절 가): [달력] 달 제목 줄 오른쪽 [폴더 ▾] — 폴더를 고르면 그 폴더 노트만, 날짜 속성이 있으면 '기준: 노트 날짜 ▾'에서 그 속성(회의일)을 고른다
// (폴더 table_view.cal_key, 서버). 기준이 속성이면 그 값 날짜에 놓이고, 값이 없는 노트는 달력 아래 '회의일 없음 n'. 다시 열어도 기준은 서버 값(그린 뒤 바뀌지 않음).
for (const [width, touch] of [[1280, false], [412, true]]) test.describe(`달력 ${width}`, () => {
  test.use(touch ? { hasTouch: true, isMobile: true } : { hasTouch: false });
  test(`[달력] [폴더 ▾] → '기준: 노트 날짜 ▾'에서 날짜 속성 고르기 → 그 날짜에 놓임 · 값 없는 노트는 '없음 n' · 다시 열어도 같음 (${width})`, async ({ page }) => {
    const f = await fixture(page, width, { touch });
    f.rows[0].props = { ...f.rows[0].props, [DAY]: '2026-10-20' }; // 시험 시계(2026-10-06)와 같은 달
    await page.reload(); await f.show();
    const press = l => (touch ? l.tap() : l.click());
    await press(page.locator('#basketView [data-note-view="calendar"]'));
    const cal = page.locator('#noteRows [data-nt-cal]');
    await expect(cal).toHaveAttribute('data-nt-cal', '2026-10');
    await expect(cal.locator('[data-nt-cal-key]')).toHaveCount(0); // 폴더를 고르기 전에는 기준 고르기 없음(늘 노트 날짜)
    await press(cal.locator('[data-nt-folder]'));
    await press(page.locator('#noteDocMenu [data-nl-folder-set]').filter({ hasText: '갑 폴더' }));
    const key = page.locator('#noteRows [data-nt-cal-key]');
    await expect(key).toHaveText(/기준: 노트 날짜/);
    await expect(page.locator('#noteRows [data-nt-folder]')).toContainText(touch ? '갑 폴더' : '폴더: 갑 폴더'); // 시안: PC '폴더: ○○', 폰은 이름만
    await press(key);
    await expect(page.locator('#noteDocMenu [data-nt-cal-key-set]')).toHaveText([/노트 날짜/, /회의일/]);
    await press(page.locator(`#noteDocMenu [data-nt-cal-key-set="${DAY}"]`));
    await expect.poll(() => f.views.at(-1)?.p_view?.cal_key).toBe(DAY);
    await expect(key).toHaveText(/기준: 회의일/);
    await (width >= 600 ? expect(page.locator('#noteRows [data-nt-cal-cell="2026-10-20"] .nt-cal-chip')).toHaveCount(1) : expect(page.locator('#noteRows [data-nt-cal-cell="2026-10-20"] .nt-cal-count')).toHaveText('1')); // NTP-달력2: 폭 600 이상은 수 대신 제목
    await expect(page.locator('#noteRows [data-nt-cal-undated]')).toHaveText('회의일 없음 1'); // 나 노트는 회의일이 없다
    await press(page.locator('#noteRows [data-nt-cal-day="2026-10-20"]'));
    await expect(page.locator('#noteRows [data-nt-cal-list="2026-10-20"] [data-nx-note]')).toHaveText([/가 노트/]);
    // 다시 열어도(서버 값) 같은 기준. 고른 폴더는 이번 접속만이라 다시 고른다.
    await page.reload(); await expect(page.locator('#appView')).toHaveClass(/kptu-ui-ready/, { timeout: 20000 });
    await page.evaluate(() => window.KPTURouter.go('basket')); await chooseBasketKind(page, 'note');
    await press(page.locator('#basketView [data-note-view="calendar"]')); // [달력]은 보기 기억 대상이 아니라 다시 누른다
    await expect(page.locator('#noteRows [data-nt-cal]')).toBeVisible();
    await press(page.locator('#noteRows [data-nt-folder]'));
    await press(page.locator('#noteDocMenu [data-nl-folder-set]').filter({ hasText: '갑 폴더' }));
    await expect(page.locator('#noteRows [data-nt-cal-key]')).toHaveText(/기준: 회의일/);
    await (width >= 600 ? expect(page.locator('#noteRows [data-nt-cal-cell="2026-10-20"] .nt-cal-chip')).toHaveCount(1) : expect(page.locator('#noteRows [data-nt-cal-cell="2026-10-20"] .nt-cal-count')).toHaveText('1')); // NTP-달력2: 폭 600 이상은 수 대신 제목
    await noOverflow(page);
    expect(f.errors).toEqual([]);
  });
});

// NTP-표 ③-나 거르기(설계 3-1): 고른 폴더의 고르기·상태·체크·날짜 속성으로 거른다(폴더 table_view.filters — 서버, 조건끼리 '그리고').
// PC·펼친 폴드는 거르기 줄 [+ 거르기]·걸린 조건 칩, 폰은 얇은 머리 줄 '거르기 n'. 값 메뉴 '거르기 끄기'로 그 조건만 끈다.
for (const [width, touch] of [[1280, false], [412, true]]) test.describe(`거르기 ${width}`, () => {
  test.use(touch ? { hasTouch: true, isMobile: true } : { hasTouch: false });
  test(`[+ 거르기] → 속성 → 값: 상태 '진행'만 · 거르기 끄기 · 회의일 '날짜 비어 있음' · 다시 열어도 같음 (${width})`, async ({ page }) => {
    const f = await fixture(page, width, { touch });
    const press = l => (touch ? l.tap() : l.click());
    await pickFolder(page, '갑 폴더', { touch });
    const add = page.locator('#basketView [data-nt-filter-add], #basketView [data-nl-ph-filter]').filter({ visible: true });
    await expect(add).toHaveCount(1);
    await press(add);
    await expect(page.locator('#noteDocMenu [data-nt-filter-prop]')).toHaveText(['회의일', '금액', '상태']);
    await press(page.locator(`#noteDocMenu [data-nt-filter-prop="${STATE}"]`));
    await expect(page.locator('#noteDocMenu [data-nt-fv-opt]')).toHaveText(['할 일', '진행', '끝']);
    await press(page.locator('#noteDocMenu [data-nt-fv-opt="o_doing001"]'));
    await expect.poll(() => f.views.at(-1)?.p_view?.filters).toEqual([{ id: STATE, op: 'in', v: ['o_doing001'] }]);
    await expect(page.locator('#noteDocMenu [data-nt-fv-opt="o_doing001"]')).toHaveAttribute('aria-checked', 'true'); // 메뉴는 열린 채
    await page.keyboard.press('Escape');
    await expect(rowsBox(page).locator('[data-nx-note]')).toHaveText([/가 노트/]);
    if (touch) await expect(page.locator('#basketView [data-nl-ph-filter]')).toHaveText('거르기 1');
    else await expect(page.locator('#basketView [data-nt-filter]')).toHaveText(/상태: 진행/);
    await expect(page.locator('#basketView [data-nl-chip-count], #basketView [data-nl-ph-count]').filter({ visible: true })).toHaveText('노트 1'); // 거른 줄 수
    // 그 조건 끄기.
    if (touch) { await press(page.locator('#basketView [data-nl-ph-filter]')); await press(page.locator(`#noteDocMenu [data-nt-filter-prop="${STATE}"]`)); }
    else await press(page.locator(`#basketView [data-nt-filter="${STATE}"]`));
    await press(page.locator('#noteDocMenu [data-nt-fv-clear]'));
    await expect.poll(() => f.views.at(-1)?.p_view?.filters ?? null).toBe(null);
    await expect(rowsBox(page).locator('[data-nx-note]')).toHaveCount(2);
    // 날짜: 회의일 '날짜 비어 있음' = 나 노트만.
    await press(page.locator('#basketView [data-nt-filter-add], #basketView [data-nl-ph-filter]').filter({ visible: true }));
    await press(page.locator(`#noteDocMenu [data-nt-filter-prop="${DAY}"]`));
    await press(page.locator('#noteDocMenu [data-nt-fv-op="none"]'));
    await expect.poll(() => f.views.at(-1)?.p_view?.filters).toEqual([{ id: DAY, op: 'none' }]);
    await expect(rowsBox(page).locator('[data-nx-note]')).toHaveText([/나 노트/]);
    // 숫자: 금액 '이상…' → 작은 입력 창에 1000 → 그리고 조건(날짜 비어 있음 + 1000 이상) = 없음 → 금액 거르기를 300으로 바꾸면 나 노트.
    await press(page.locator('#basketView [data-nt-filter-add], #basketView [data-nl-ph-filter]').filter({ visible: true }));
    await press(page.locator(`#noteDocMenu [data-nt-filter-prop="${MONEY}"]`));
    await press(page.locator('#noteDocMenu [data-nt-fv-ask="gte"]'));
    const ask = page.locator('.kptu-ask');
    await expect(ask.locator('.kptu-ask-field')).toBeFocused();
    await ask.locator('.kptu-ask-field').fill('1,000');
    await ask.locator('.kptu-ask-field').press('Enter');
    await expect.poll(() => f.views.at(-1)?.p_view?.filters).toEqual([{ id: DAY, op: 'none' }, { id: MONEY, op: 'gte', v: 1000 }]);
    await expect(rowsBox(page).locator('[data-nx-note]')).toHaveCount(0);
    await expect(rowsBox(page)).toContainText('맞는 노트 없음');
    await press(page.locator('#basketView [data-nt-filter-add], #basketView [data-nl-ph-filter]').filter({ visible: true }));
    await press(page.locator(`#noteDocMenu [data-nt-filter-prop="${MONEY}"]`));
    await expect(page.locator('#noteDocMenu [data-nt-fv-ask="gte"]')).toContainText('1,000원 이상');
    await press(page.locator('#noteDocMenu [data-nt-fv-ask="gte"]'));
    await expect(ask.locator('.kptu-ask-field')).toHaveValue('1000');
    await ask.locator('.kptu-ask-field').fill('300');
    await ask.locator('.kptu-ask-field').press('Enter');
    await expect.poll(() => f.views.at(-1)?.p_view?.filters?.at(-1)).toEqual({ id: MONEY, op: 'gte', v: 300 });
    await expect(rowsBox(page).locator('[data-nx-note]')).toHaveText([/나 노트/]);
    // 다시 열어도(서버 값) 같은 거르기.
    await page.reload(); await f.show();
    await pickFolder(page, '갑 폴더', { touch });
    await expect(rowsBox(page).locator('[data-nx-note]')).toHaveText([/나 노트/]);
    await noOverflow(page);
    expect(f.errors).toEqual([]);
  });
});

// NOTECOLS(요청 #4527): 속성 칸을 잇달아 끄면, 앞 저장의 늦은 답이 뒤에 끈 칸을 다시 켜던 것. 폴더마다 저장을 한 줄로 세워 마지막 값만 남는다.
test('보일 칸: 속성 칸을 잇달아 끄면(앞 저장 답이 늦어도) 다시 켜지지 않고, 서버에도 마지막 값만 남음', async ({ page }) => {
  test.setTimeout(60000);
  const f = await fixture(page, 1280);
  await pickFolder(page, '갑 폴더');
  await expect(head(page).locator('[data-nl-col^="p:"]')).toHaveText(['회의일', '금액', '상태']);
  // 첫 저장 답을 늦춘다(뒤 것은 바로).
  let first = true;
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/rpc/app_note_folder_set_table_view', async r => { if (first) { first = false; await new Promise(res => setTimeout(res, 1200)); } return r.fallback(); });
  await head(page).locator('[data-nl-cols-menu]').click();
  await page.locator(`#noteDocMenu [data-nl-prop-toggle="${STATE}"]`).click();
  await page.locator(`#noteDocMenu [data-nl-prop-toggle="${MONEY}"]`).click();
  await page.locator(`#noteDocMenu [data-nl-prop-toggle="${DAY}"]`).click();
  for (const id of [STATE, MONEY, DAY]) await expect(page.locator(`#noteDocMenu [data-nl-prop-toggle="${id}"]`)).toHaveAttribute('aria-checked', 'false');
  await expect.poll(() => f.views.at(-1)?.p_view?.cols ?? null, { timeout: 8000 }).toEqual([]);
  await page.waitForTimeout(1500); // 늦은 첫 답이 온 뒤에도
  await expect(head(page).locator('[data-nl-col^="p:"]')).toHaveCount(0);
  await expect(f.folders[0].table_view.cols).toEqual([]);
  await page.keyboard.press('Escape');
  await head(page).locator('[data-nl-cols-menu]').click();
  for (const id of [STATE, MONEY, DAY]) await expect(page.locator(`#noteDocMenu [data-nl-prop-toggle="${id}"]`)).toHaveAttribute('aria-checked', 'false');
  expect(f.errors).toEqual([]);
});
