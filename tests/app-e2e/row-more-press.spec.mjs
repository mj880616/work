// S73-136 줄메뉴먹통(사용자 2026-12-01 "업무자료에서 파일 옆 ... 눌러도 반응 없음"): 목록·나무 줄 끝 ⋯(⋮)는 사람 손처럼 눌러도(누르는 사이 1~2px 흔들림,
// 0.1초 남짓 누름) 그 메뉴가 열려야 한다. 원인(사실): 공용 눌림 규칙(ui-standard.css)의 :active가 누른 ⋯의 바깥 단추류(자료 줄 role=button,
// 폴더 머리 summary)에도 걸려 넓은 줄 전체가 .94배로 작아졌다 — 줄 끝 ⋯가 마우스 밑에서 수십 px 빠져나가 손을 뗀 자리가 ⋯ 밖이 되고 클릭이 ⋯에 가지 않았다.
// 화면 표 방식: ⋯가 있는 목록·나무 화면이 생기면 SCREENS에 한 줄 더한다(open(page, width) → {errors, root, pick?}).
// 브리핑 룸 자료 줄은 ⋯가 없다(S63-08 — 폰 왼쪽 밀기·PC 우클릭 메뉴)라 표에 없다.
// 검사 두 가지(PC 1280 마우스 · 폰 412 손가락): ① 누르는 동안 ⋯가 제자리(처음 가운데 점이 계속 그 ⋯ 위) ② 떼면 메뉴가 열림(⋯ aria-expanded 또는 메뉴 상자) · 화면 오류 없음.
// 가짜 서버만. 사진: ROW_MORE_SHOTS 폴더가 있으면 화면마다 메뉴가 열린 모습을 남긴다.
import { test, expect } from '@playwright/test';
import { bootLibrary, libFolder, libDoc } from './helpers/library-folder-server.mjs';
import { expandLibraryTree } from './helpers/library-tree.mjs';
import { treeEnter } from './helpers/tree-enter.mjs';
import { installViewPrefsServer } from './helpers/view-prefs-server.mjs';
import { openHome } from './helpers/home-entry.mjs';
import { chooseBasketKind } from './helpers/basket-kind.mjs';
import { clickView } from './helpers/shell-navigation.mjs';
import { start as startFiles, openFiles } from './helpers/files-server.mjs';

const SB = 'https://xmlkxfjeagycwttklxjw.supabase.co';
const SHOTS = process.env.ROW_MORE_SHOTS || '';
const MENUS = '#rowMenu, #luMorePanel, #luFolderMenu, #noteDocMenu, #forgetRowMenu, [role="menu"]';
const U = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==', 'base64');

// ---------- 화면 열기 ----------
// 업무 자료: 사용자 화면처럼 종류 칩·분류 칩이 붙은 자료 줄(드라이브 파일·한글 파일)과 폴더 머리 줄.
const LIB_FOLDERS = [libFolder('fa', 'top-a', { name: '가상 A' })];
const LIB_ITEMS = [{ document_id: 'n-1', folder_id: 'fa' }];
async function libTree(page, width) {
  const { errors } = await bootLibrary(page, width, { folders: LIB_FOLDERS, items: LIB_ITEMS });
  await expandLibraryTree(page);
  return { errors, root: '#documentList' };
}
const libTreeDoc = async (page, width) => ({ ...(await libTree(page, width)), pick: '[data-lu-document] [data-lu-menu]' });
const libTreeFolder = async (page, width) => ({ ...(await libTree(page, width)), pick: 'summary [data-lu-node-menu]' });
// 업무 자료 [폴더] 묶기: 왼쪽 나무(PC) 폴더 줄 ⋯ · 폴더 안 자료 줄 ⋯.
const EXP_FOLDERS = [libFolder('fa', 'top-a', { name: '가상 A', sort_order: 1024 }), libFolder('fb', 'top-a', { name: '가상 B', sort_order: 2048 })];
const EXP_DOCS = [libDoc('d1', 'top-a', { file_id: 'FILE_a', file_name: '가상.pdf', mime_type: 'application/pdf' }), libDoc('d2', 'top-a', { file_id: 'FILE_b', file_name: '가상.hwp', category: '교섭자료' })];
async function libFolderDoc(page, width) {
  const { errors } = await bootLibrary(page, width, { folders: EXP_FOLDERS, docs: EXP_DOCS, items: EXP_DOCS.map(d => ({ document_id: d.id, folder_id: 'fa' })), group: '폴더' });
  if (width > 760) await treeEnter(page.locator('#libraryFolderNav [data-lu-nav="fa"]'));
  else await expandLibraryTree(page);
  await expect(page.locator('#documentList [data-lu-document]').first()).toBeVisible();
  return { errors, root: '#documentList', pick: '[data-lu-document] [data-lu-menu]' };
}
async function libFolderNav(page, width) {
  const { errors } = await bootLibrary(page, width, { folders: EXP_FOLDERS, docs: EXP_DOCS, items: [], group: '폴더' });
  const root = width > 760 ? '#libraryFolderNav' : '#documentList';
  await expect(page.locator(`${root} :is([data-lu-nav-more],[data-lu-node-menu])`).first()).toBeVisible();
  return { errors, root, pick: ':is([data-lu-nav-more],[data-lu-node-menu])' };
}
async function files(page, width) {
  const { errors } = await startFiles(page, width);
  await openFiles(page, width);
  return { errors, root: '#filesRoot', pick: '[data-fx-tmenu]' };
}
async function notes(page, width) {
  await page.setViewportSize({ width, height: 900 });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await openHome(page);
  await installViewPrefsServer(page);
  const folders = [0, 1, 2].map(i => ({ id: U(100 + i), workspace_id: 'w', parent_id: null, name: '가상 폴더 ' + i, sort_order: 1024 * (i + 1), created_at: '2026-10-01T00:00:00Z' }));
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_notes', r => r.request().method() === 'GET' ? r.fulfill({ json: [] }) : r.fulfill({ status: 500, json: {} }));
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_note_folders', r => r.request().method() === 'GET' ? r.fulfill({ json: structuredClone(folders) }) : r.fulfill({ status: 500, json: {} }));
  await page.route(SB + '/rest/v1/app_record_links?**', r => { const q = new URL(r.request().url()).searchParams; return q.has('note_id') ? r.fulfill({ json: [] }) : r.fallback(); });
  await page.evaluate(() => window.KPTURouter.go('basket'));
  await chooseBasketKind(page, 'note');
  return { errors, root: '#basketView', pick: '[data-nx-folder-more]' };
}
async function photos(page, width) {
  const folders = [0, 1, 2].map(i => ({ id: 'S' + i, name: '가상 폴더 ' + i, parent_id: 'T' }));
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.setViewportSize({ width, height: 900 });
  await openHome(page);
  await installViewPrefsServer(page);
  await page.route(u => u.origin === SB && ['/rest/v1/app_diary_stars', '/rest/v1/app_photo_tags', '/rest/v1/app_photo_tag_items'].includes(u.pathname), r => r.fulfill({ json: [] }));
  await page.route(u => u.origin === SB && u.pathname === '/functions/v1/onedrive-photos', async r => {
    const body = r.request().postDataJSON();
    if (body.action === 'photo') return r.fulfill({ status: 200, contentType: 'image/png', body: PNG });
    if (body.action === 'status') return r.fulfill({ json: { configured: true, connected: true, folder: { name: '가상 카메라' }, can_delete: true } });
    if (body.action === 'sync') return r.fulfill({ json: { more: false, indexing: false } });
    if (body.action === 'months') return r.fulfill({ json: { months: {}, total: 0 } });
    if (body.action === 'library') return r.fulfill({ json: { items: [], next_cursor: null, indexing: false } });
    if (body.action === 'folders-tree') return r.fulfill({ json: { top: { id: 'T', name: '가상 카메라', count: 0, total: 0 }, folders: folders.map(f => ({ ...f, enabled: true, count: 0, total: 0 })), indexing: false } });
    return r.fulfill({ status: 400, json: { error: 'action_invalid' } });
  });
  await clickView(page, 'photos');
  await page.locator('[data-sf-tools="photos"] [data-photos-view]').selectOption('folders');
  return { errors, root: '#photosRoot', pick: '[data-photos-fx-more]' };
}
// 잊지 말기: 홈 맨 아래 입구 → 줄마다 [이미 함][참고함][무시] ⋯(그 줄 메뉴).
async function forget(page, width) {
  await page.setViewportSize({ width, height: 900 });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const cid = n => `c0000000-0000-4000-8000-${String(n).padStart(12, '0')}`, fid = n => `a0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const cands = [1, 2].map(n => ({ id: cid(n), kind: 'request', summary: `가상 요청 ${n}`, due: null, source_kind: 'basket', source_id: fid(n), source_day: '2026-10-06', evidence: '근거',
    project_id: null, organization_id: null, status: 'open', task_id: null, task_due: null, created_at: `2026-10-06T0${n}:00:00Z`, decided_at: null }));
  await openHome(page, { beforeLoad: async () => {
    await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_todo_candidates', r => r.fulfill({ json: new URL(r.request().url()).searchParams.get('status') === 'eq.open' ? cands : [] }));
    for (const t of ['app_todo_feedback', 'app_feed_items', 'app_notes', 'app_record_links', 'app_journal_memorable']) await page.route(u => u.origin === SB && u.pathname === `/rest/v1/${t}`, r => r.fulfill({ json: [] }));
  } });
  await page.evaluate(() => window.KPTURouter.go('basket'));
  await expect(page.locator('#basketView [data-forget-section]')).toBeVisible();
  return { errors, root: '#basketView [data-forget-section]', pick: '.nbx-more' };
}

const SCREENS = [
  ['업무 자료 나무 · 자료 줄', libTreeDoc],
  ['업무 자료 나무 · 폴더 줄', libTreeFolder],
  ['업무 자료 폴더 · 자료 줄', libFolderDoc],
  ['업무 자료 폴더 · 폴더 줄', libFolderNav],
  ['파일', files],
  ['노트', notes],
  ['사진', photos],
  ['잊지 말기', forget],
];

// 화면 안 보이는 ⋯(⋮) 하나를 고른다: pick이 있으면 그것, 없으면 글자가 ⋯·⋮인 단추.
async function moreButton(page, { root, pick }) {
  const sel = `${root} ${pick || ':is(button,summary,[role="button"])'}`;
  await expect(page.locator(sel).filter({ visible: true }).first()).toBeVisible();
  // 화면이 막 다시 그려지는 중이면 한 번 더 본다(그 순간 크기 0인 줄을 '없음'으로 보지 않게).
  const find = () => page.locator(sel).evaluateAll((xs, plain) => xs.findIndex(x => {
    const r = x.getBoundingClientRect();
    if (!r.width || !r.height || !x.checkVisibility()) return false;
    return !plain || ['\u22EF', '\u22EE'].includes(x.textContent.trim());
  }), !pick);
  await expect.poll(find, { message: '⋯ 단추가 있다' }).toBeGreaterThanOrEqual(0);
  const i = await find();
  const b = page.locator(sel).nth(i);
  await b.scrollIntoViewIfNeeded();
  return b;
}
// 누르는 동안 처음 가운데 점이 여전히 그 ⋯ 위인지(바깥 줄이 작아져 ⋯가 빠져나가지 않는지).
const stillUnder = (b, x, y) => b.evaluate((el, [px, py]) => { const hit = document.elementFromPoint(px, py); return !!hit && (hit === el || el.contains(hit)); }, [x, y]);
// 사람 손처럼: 내려놓고 1~2px 흔들리며 0.12초 누른 뒤 뗀다(마우스) · 손가락은 닿고 1px 움직였다 뗀다.
async function press(page, b, width) {
  const box = await b.boundingBox(), x = box.x + box.width / 2, y = box.y + box.height / 2;
  if (width > 760) {
    await page.mouse.move(x, y); await page.mouse.down();
    await page.mouse.move(x + 2, y + 1, { steps: 3 });
    await page.waitForTimeout(120);
    const under = await stillUnder(b, x, y);
    await page.mouse.up();
    return under;
  }
  const cdp = await page.context().newCDPSession(page);
  const pt = (dx = 0) => [{ x: x + dx, y, radiusX: 4, radiusY: 4, force: 1, id: 1 }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt() });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(1) });
  await page.waitForTimeout(120);
  const under = await stillUnder(b, x, y);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
  return under;
}

for (const [name, open] of SCREENS) for (const width of [1280, 412]) test.describe(`${name} ${width}`, () => {
  test.use({ hasTouch: width <= 760, isMobile: false });
  test(`⋯를 사람 손처럼 눌러도 제자리에 있고 메뉴가 열린다`, async ({ page }) => {
    const screen = await open(page, width);
    const b = await moreButton(page, screen);
    const under = await press(page, b, width);
    expect(under, '누르는 동안 ⋯가 손 밑에 그대로').toBe(true);
    await expect.poll(async () => (await b.getAttribute('aria-expanded')) === 'true' || (await page.locator(MENUS).filter({ visible: true }).count()) > 0, { message: '메뉴가 열림' }).toBe(true);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${width}-${name.replace(/[^\p{L}\p{N}]+/gu, '-')}.png` });
    expect(screen.errors).toEqual([]);
  });
});
