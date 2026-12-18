// S73-136·S73-137 줄 메뉴 화면 표: ⋯(줄 메뉴)가 있는 목록·나무 화면을 여는 공용 열기(가짜 서버만).
// open(page, width) → {errors, root, pick?, row?, focus?, dots?}: pick = 그 화면 줄 ⋯, row = 그 ⋯의 줄(마우스 기기에서 ⋯ 대신 우클릭할 자리),
// focus = 키보드 초점을 둘 곳(Shift+F10), dots = 줄 안의 ⋯(손가락 기기),
// rowOnly = 마우스 기기(PC)에서 ⋯를 그리지 않고 우클릭·Shift+F10으로 같은 메뉴(UI-PC줄⋯없앰 S73-137, 기준표 C11).
// holdMenu = 넓은 화면이면 손가락 기기(펼친 폴드)도 ⋯ 없이 꾹 누르기 = 같은 메뉴(PCM2, 꾹 누르기가 고르기·끌기에 쓰이지 않는 줄만).
import { expect } from '@playwright/test';
import { bootLibrary, libFolder, libDoc } from './library-folder-server.mjs';
import { expandLibraryTree } from './library-tree.mjs';
import { treeEnter } from './tree-enter.mjs';
import { installViewPrefsServer } from './view-prefs-server.mjs';
import { openHome } from './home-entry.mjs';
import { chooseBasketKind } from './basket-kind.mjs';
import { clickView } from './shell-navigation.mjs';
import { start as startFiles, openFiles } from './files-server.mjs';
import { appOrigin } from './test-origin.mjs';

const SB = 'https://xmlkxfjeagycwttklxjw.supabase.co';
// sheet = 줄 메뉴 항목이 하나뿐이라 메뉴 대신 공용 고르기 창(#forgetSendSheet)이 열리는 줄.
export const MENUS = '#rowMenu, #luMorePanel, #luFolderMenu, #noteDocMenu, #forgetRowMenu, #forgetSendSheet, #rdRowMenu, #photosFolderMenu, #photosPhoneFolderMenu, #photosGdFolderMenu, #soTeamMenu, [role="menu"]';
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
const libTreeDoc = async (page, width) => ({ ...(await libTree(page, width)), pick: '[data-lu-document] [data-lu-menu]', row: '.lu-row[data-lu-document]', focus: '.lu-row[data-lu-document]', dots: '[data-lu-menu]', rowOnly: true });
const libTreeFolder = async (page, width) => ({ ...(await libTree(page, width)), pick: 'summary [data-lu-node-menu]', row: 'summary.lu-node-head[data-lu-head-menu^="f:"]', focus: 'summary.lu-node-head[data-lu-head-menu^="f:"]', dots: '[data-lu-node-menu]', rowOnly: true });
// 업무 자료 [폴더] 묶기: 왼쪽 나무(PC) 폴더 줄 ⋯ · 폴더 안 자료 줄 ⋯.
const EXP_FOLDERS = [libFolder('fa', 'top-a', { name: '가상 A', sort_order: 1024 }), libFolder('fb', 'top-a', { name: '가상 B', sort_order: 2048 })];
const EXP_DOCS = [libDoc('d1', 'top-a', { file_id: 'FILE_a', file_name: '가상.pdf', mime_type: 'application/pdf' }), libDoc('d2', 'top-a', { file_id: 'FILE_b', file_name: '가상.hwp', category: '교섭자료' })];
async function libFolderDoc(page, width) {
  const { errors } = await bootLibrary(page, width, { folders: EXP_FOLDERS, docs: EXP_DOCS, items: EXP_DOCS.map(d => ({ document_id: d.id, folder_id: 'fa' })), group: '폴더' });
  if (width > 760) await treeEnter(page.locator('#libraryFolderNav [data-lu-nav="fa"]'));
  else await expandLibraryTree(page);
  await expect(page.locator('#documentList [data-lu-document]').first()).toBeVisible();
  return { errors, root: '#documentList', pick: '[data-lu-document] [data-lu-menu]', row: '.lu-row[data-lu-document]', focus: '.lu-row[data-lu-document]', dots: '[data-lu-menu]', rowOnly: true };
}
async function libFolderNav(page, width) {
  const { errors } = await bootLibrary(page, width, { folders: EXP_FOLDERS, docs: EXP_DOCS, items: [], group: '폴더' });
  const root = width > 760 ? '#libraryFolderNav' : '#documentList';
  await expect(page.locator(`${root} :is([data-lu-nav],summary.lu-node-head[data-lu-head-menu^="f:"])`).first()).toBeVisible();
  return { errors, root, pick: ':is([data-lu-nav-more],[data-lu-node-menu])', row: width > 760 ? '.ft-row:has([data-lu-nav]:not([data-lu-nav=""]):not([data-lu-nav="x:out"]))' : 'summary.lu-node-head[data-lu-head-menu^="f:"]', focus: width > 760 ? '[data-lu-nav]:not([data-lu-nav=""]):not([data-lu-nav="x:out"])' : 'summary.lu-node-head[data-lu-head-menu^="f:"]', dots: width > 760 ? '[data-lu-nav-more]' : '[data-lu-node-menu]', rowOnly: true };
}
async function files(page, width) {
  const { errors } = await startFiles(page, width);
  await openFiles(page, width);
  await expect(page.locator('#filesRoot .ft-row[data-fx-rmenu]').first()).toBeVisible();
  return { errors, root: '#filesRoot', pick: '[data-fx-tmenu]', row: '.ft-row[data-fx-rmenu]', focus: '.ft-row[data-fx-rmenu] .ft-main', dots: '[data-fx-tmenu]', rowOnly: true };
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
  // 요청 3979(PCM5 노트 폴더 줄, C11): 넓은 화면은 폴더 줄 ⋯ 없이 줄 우클릭·Shift+F10, 손가락은 꾹 눌러 고른 뒤 막대 [메뉴].
  // '폴더 없음' 줄은 고를 수 없어 손가락 넓은 화면에서 ⋯ 그대로(C11 touchPath 없음)라 셈에서 뺀다.
  const real = '.ft-row[data-nx-folder]';
  return { errors, root: '#basketView', pick: `${real} [data-nx-folder-more]`, row: real, focus: `${real} [data-nx-open]`, dots: '[data-nx-folder-more]', rowOnly: true };
}
// LIST-DRAG(요청 3658 ④): 노트 목록의 노트 줄 — 마우스 기기·넓은 화면은 ⋯ 없이 줄 우클릭·Shift+F10, 꾹 눌러 고른 뒤 막대 [메뉴](C11).
async function notesNoteRows(page, width) {
  await page.setViewportSize({ width, height: 900 });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await openHome(page);
  await installViewPrefsServer(page);
  const note = (id, title, d) => ({ id, workspace_id: 'w', kind: 'note', title, raw_text: title + ' 본문', occurred_at: '2026-10-10T01:00:00Z', created_at: '2026-10-10T01:00:00Z', updated_at: `2026-10-1${d}T01:00:00Z`, archived_at: null, ai_export_allowed: true, attachments: [], metadata: {} });
  const rows = [note('n1', '가상 가 노트', 1), note('n2', '가상 나 노트', 2)];
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_notes', r => r.request().method() === 'GET' ? r.fulfill({ json: structuredClone(rows) }) : r.fulfill({ status: 500, json: {} }));
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_note_folders', r => r.request().method() === 'GET' ? r.fulfill({ json: [] }) : r.fulfill({ status: 500, json: {} }));
  await page.route(SB + '/rest/v1/app_record_links?**', r => { const q = new URL(r.request().url()).searchParams; return q.has('note_id') ? r.fulfill({ json: [] }) : r.fallback(); });
  await page.evaluate(() => window.KPTURouter.go('basket'));
  await chooseBasketKind(page, 'note');
  if (width >= 600) await treeEnter(page.locator('[data-nx-tree] [data-nx-open]').first()); // 왼쪽 나무 '폴더 없음' = 오른쪽에 노트 줄
  await expect(page.locator('#noteRows [data-nx-note]').filter({ visible: true })).toHaveCount(2);
  return { errors, root: '#noteRows', pick: '[data-note-row-more]', row: '[data-nx-note]', focus: '[data-nx-note] [data-note-row]', dots: '[data-note-row-more]', rowOnly: true };
}
// 사진 [폴더]: 폴더 줄 ⋯(PCM5 — 넓은 화면은 ⋯ 없이 줄 우클릭·꾹 눌러 고른 뒤 사진 폴더 막대 [메뉴]). 폴드 펼침(761~1199px)의 맨 위 단계는
// 표지 카드(카드 ⋯는 그대로 — C11 범위 밖)라 첫 카드를 펼쳐 그 안 하위 폴더 줄을 쓴다.
async function photos(page, width) {
  const folders = [...[0, 1, 2].map(i => ({ id: 'S' + i, name: '가상 폴더 ' + i, parent_id: 'T' })), { id: 'S0a', name: '가상 하위 폴더', parent_id: 'S0' }];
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
  const row = '.ft-row[data-photos-folder]:not(.photos-fx-card):not([data-photos-folder="T"])';
  if (width > 760 && width < 1200) {
    await page.locator('#photosRoot .photos-fx-card[data-photos-folder="S0"] .ft-main').first().click();
    await expect(page.locator(`#photosRoot ${row}`).first()).toBeVisible();
  }
  return { errors, root: '#photosRoot', pick: `${row} [data-photos-fx-more]`, row, focus: `${row} .ft-main`, dots: '[data-photos-fx-more]', rowOnly: true };
}
// 저장한 글: 글 줄 ⋯(PCM5 — 넓은 화면은 ⋯ 없이 줄 우클릭, 손가락은 꾹 눌러(폰은 오른쪽 밀기) 고른 뒤 고르기 막대 [메뉴]).
async function reading(page, width) {
  await page.setViewportSize({ width, height: 900 });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await openHome(page);
  await installViewPrefsServer(page);
  const item = n => ({ id: U(310 + n), url: `https://example.com/${n}`, title: `가상 저장 글 ${n}`, site: 'example.com', saved_at: `2026-11-2${n}T01:00:00Z`, read_at: null, body_state: 'ok',
    body_at: '2026-11-25T01:00:10Z', business_area_id: null, updated_at: '2026-11-25T01:00:10Z', folder_id: null, body: '가상 본문' });
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_reading_items', r => { if (r.request().method() !== 'GET') return r.fulfill({ status: 500, json: {} }); const one = (new URL(r.request().url()).searchParams.get('id') || '').replace(/^eq\./, ''); return r.fulfill({ json: [1, 2, 3].map(item).filter(x => !one || x.id === one) }); });
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_reading_folders', r => r.request().method() === 'GET' ? r.fulfill({ json: [] }) : r.fulfill({ status: 500, json: {} }));
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_news_highlights', r => r.fulfill({ json: [] }));
  await page.evaluate(() => window.KPTURouter.go('reading'));
  const list = page.locator('#readingView [data-rd-list]');
  await list.locator('.rd-switch [data-filter-value="all"]').click();
  await expect(list.locator('.rd-row[data-rd-pick]')).toHaveCount(3);
  return { errors, root: '#readingView [data-rd-list]', pick: '.rd-row [data-rd-more]', row: '.rd-row[data-rd-pick]', focus: '.rd-row[data-rd-pick]', dots: '[data-rd-more]', rowOnly: true, menus: '#rdRowMenu' };
}
// 잊지 말기: 홈 맨 아래 입구 → 줄마다 [이미 함][참고함][무시][보낼 곳](메뉴 항목이 하나뿐이라 ⋯ 대신 단추 — FORGET-보낼곳바깥단추, 2026-12-18 사용자 결정). 우클릭·꾹 누르기도 같은 보낼 곳 창.
// FORGETWORK(2026-12-14 사용자 결정, 요청 4411): 업무 제안(후보) 줄은 목록에 없다 — 가족 제안 줄로 본다(가족 기능 작업공간).
async function forget(page, width) {
  await page.setViewportSize({ width, height: 900 });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const fid = n => `f0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const fam = [1, 2].map(n => ({ id: fid(n), kind: 'plan', body: `가상 가족 약속 ${n}`, said_when: null, firmness: 'planned', origin: 'telegram', origin_day: '2026-10-05', status: 'new', created_at: `2026-10-06T0${n}:00:00Z` }));
  await openHome(page, { beforeLoad: async () => {
    await page.route(u => u.origin === SB && u.pathname === '/rest/v1/rpc/app_my_features', r => r.fulfill({ json: ['family'] }));
    await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_family_notes', r => r.fulfill({ json: r.request().method() === 'GET' ? fam : [] }));
    for (const t of ['app_todo_candidates', 'app_todo_feedback', 'app_feed_items', 'app_notes', 'app_record_links', 'app_journal_memorable']) await page.route(u => u.origin === SB && u.pathname === `/rest/v1/${t}`, r => r.fulfill({ json: [] }));
  } });
  await page.evaluate(() => window.KPTURouter.go('basket'));
  await expect(page.locator('#basketView [data-forget-section]')).toBeVisible();
  await expect(page.locator('#basketView [data-forget-section] [data-nbx-row^="f:"]')).toHaveCount(2);
  // PCM2: 넓은 화면은 줄 ⋯ 없이 줄 우클릭·Shift+F10·손가락 꾹 누르기(holdMenu — 꾹 누르기가 다른 일에 쓰이지 않는 줄).
  return { errors, root: '#basketView [data-forget-section]', pick: width > 760 ? '.nbx-more' : '[data-nbx-act="send"]', row: '[data-nbx-row^="f:"]', focus: '[data-nbx-row^="f:"] [data-nbx-act]', dots: '[data-nbx-act="send"]', rowOnly: true, holdMenu: true };
}

export const SCREENS = [
  ['업무 자료 나무 · 자료 줄', libTreeDoc, { rowOnly: true }],
  ['업무 자료 나무 · 폴더 줄', libTreeFolder, { rowOnly: true }],
  ['업무 자료 폴더 · 자료 줄', libFolderDoc, { rowOnly: true }],
  ['업무 자료 폴더 · 폴더 줄', libFolderNav, { rowOnly: true }],
  ['파일', files, { rowOnly: true }],
  ['노트', notes, { rowOnly: true }],
  ['노트 · 노트 줄', notesNoteRows, { rowOnly: true }],
  ['사진', photos, { rowOnly: true }],
  ['저장한 글', reading, { rowOnly: true }],
  ['잊지 말기', forget, { rowOnly: true, holdMenu: true, sheet: true }],
];

// MNU2(요청 #3791): 줄이 아니라 화면 머리 ⋯가 여는 메뉴 표. menu-no-scroll·menu-look-all이 SCREENS와 함께 돌고(줄 메뉴 전용 시험은 SCREENS만),
// maxLines = 그 메뉴가 구분선 빼고 넘지 않을 줄 수(RC1-04 8줄 안쪽). 새 화면 머리 ⋯는 여기 한 줄 더한다.
async function orgManageHead(page, width) {
  await page.setViewportSize({ width, height: 900 });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(`${appOrigin}/tests/app-e2e/suborganization-filters-canonical-fixture.html?orgs=order&collab`);
  await expect(page.locator('#soTeamMore')).toBeVisible();
  return { errors, root: 'body', pick: '#soTeamMore', row: '#soTeamMore', focus: '#soTeamMore', dots: '#soTeamMore' };
}
export const SCREEN_MENUS = [
  ['조직 관리 · 화면 머리 ⋯', orgManageHead, { maxLines: 8 }],
];
