import { appOrigin } from './helpers/test-origin.mjs';
import { test, expect } from '@playwright/test';
import { enterLogin } from './helpers/login-entry.mjs';
import { signInWithSession } from './helpers/session-login.mjs';
import { expandLibraryTree, openLibraryPhotoFolds } from './helpers/library-tree.mjs';
import { folderSheet } from './helpers/folder-sheet.mjs';
import { treeEnter } from './helpers/tree-enter.mjs';

// UI-나무들여쓰기12(사용자 결정 2026-12-15 "안내선 없이 12") + 사진 묶음 줄 틀(요청 2026-12-15): 폴더 나무 한 단계 = 12px, 깊이 제한 없음(7단까지 확인),
// 사진 묶음 줄·'사진 n' 머리 줄은 같은 깊이 파일 줄과 같은 왼쪽 자리, 묶음 줄 ⋯는 줄 안 오른쪽 끝. 모든 이름·번호는 합성 값.
const SB = 'https://xmlkxfjeagycwttklxjw.supabase.co';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const ID = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const M1 = ID(901), M2 = ID(902), M3 = ID(903);
const now = () => new Date().toISOString();

function makeState({meetingsFail = false} = {}) {
  const doc = (n, title, file_name, extra = {}) => ({id: ID(n), workspace_id: 'workspace-1', project_id: null, title, file_name, mime_type: file_name.endsWith('.pdf') ? 'application/pdf' : 'image/jpeg', category: '투쟁', tags: [], document_date: '2026-10-20', created_at: now(), file_id: 'drive-' + n, ...extra});
  const docs = [];
  for (let k = 1; k <= 5; k++) docs.push(doc(10 + k, '현장 ' + k, `s${k}.jpg`, {meeting_id: M1}));
  docs.push(doc(20, '결과 보고', 'result.pdf', {meeting_id: M1}));
  docs.push(doc(21, '교육 사진', 'edu.jpg', {meeting_id: M2}));
  docs.push(doc(30, '휴지통 사진 1', 't1.jpg', {meeting_id: M3}), doc(31, '휴지통 사진 2', 't2.jpg', {meeting_id: M3}));
  docs.push(doc(40, '직접 올린 그림', 'direct.jpg'));
  docs.push(doc(41, '보고서 깊은 단', 'deep.pdf'));
  return {
    user: {id: 'user-1', email: 'owner@example.org', user_metadata: {display_name: '업무 자료 관리자'}},
    workspace: {id: 'workspace-1', slug: 'team', name: '웹2'},
    photoCalls: [], meetingReads: [], meetingOpens: [], meetingsFail, docs,
    meetings: [{id: M1, title: '○○ 결의대회', series_name: '○○ 결의대회', round_no: null, meeting_at: '2026-10-24T05:00:00Z', activity_kind: 'struggle'}, {id: M2, title: '□□ 교육', series_name: '□□ 교육', round_no: null, meeting_at: '2026-10-10T05:00:00Z', activity_kind: 'education'}]
  };
}

async function mock(page, state) {
  await page.route(`${SB}/**`, async route => {
    const req = route.request(), url = new URL(req.url()), path = url.pathname;
    const ok = data => route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(data ?? null)});
    if (path === '/auth/v1/token') return ok({access_token: 'e2e-access', refresh_token: 'e2e-refresh', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: state.user});
    if (path === '/auth/v1/user') return ok(state.user);
    if (path === '/auth/v1/logout') return ok({});
    if (path === '/functions/v1/library-files' && req.method() === 'GET') {
      const q = url.searchParams;
      state.photoCalls.push({action: q.get('action'), id: q.get('document_id'), size: q.get('size')});
      return route.fulfill({status: 200, contentType: 'image/png', body: PNG});
    }
    if (path === '/functions/v1/google-calendar') return ok({connected: false, enabled: false, selected: [], calendars: [], events: [], eventColors: {}});
    if (path.startsWith('/functions/v1/')) return ok({});
    if (path.startsWith('/rest/v1/rpc/')) return ok(null);
    if (path === '/rest/v1/app_workspace_members') return ok([{workspace_id: 'workspace-1', user_id: state.user.id, role: 'owner', workspace: state.workspace, created_at: now()}]);
    // state.two = 두 칸 보기 켠 사람. 기본은 한 칸.
    if (path === '/rest/v1/app_profiles') return ok([{user_id: state.user.id, display_name: '업무 자료 관리자', view_prefs: {library_two: !!state.two}}]);
    if (path === '/rest/v1/app_workspaces') return ok([state.workspace]);
    if (path === '/rest/v1/app_documents' && req.method() === 'GET') return ok(state.docs);
    if (path === '/rest/v1/app_meetings' && req.method() === 'GET') {
      const id = url.searchParams.get('id') || '';
      if (id.startsWith('in.(')) {
        state.meetingReads.push(id);
        if (state.meetingsFail) return route.fulfill({status: 500, contentType: 'application/json', body: '{"message":"QA failure"}'});
        const ids = id.slice(4, -1).split(',');
        return ok(state.meetings.filter(m => ids.includes(m.id)));
      }
      if (!id) return ok(state.meetings.filter(m => m.id !== M3).map(m => ({...m, workspace_id: 'workspace-1', notes: '', decisions: '', transcript: ''})));
      state.meetingOpens.push(id);
      return ok(state.meetings.filter(m => 'eq.' + m.id === id).map(m => ({...m, workspace_id: 'workspace-1', notes: '', decisions: '', transcript: ''})));
    }
    // LIB-정리보충 ②: 폴더 표(합성). state.failItem 자료의 넣기는 서버가 거절한다(일부만 옮겨지는 상황 만들기).
    if (path === '/rest/v1/app_library_folders' && req.method() === 'GET') return ok(state.folders || []);
    if (path === '/rest/v1/app_library_folder_items') {
      const m = req.method(), did = (url.searchParams.get('document_id') || '').replace(/^eq\./, '');
      state.items ||= [];
      if (m === 'GET') return ok(state.items);
      (state.itemWrites ||= []).push(m);
      if (m === 'POST') {const b = req.postDataJSON(); if (b.document_id === state.failItem) return route.fulfill({status: 500, contentType: 'application/json', body: '{"message":"QA failure"}'}); state.items.push({document_id: b.document_id, folder_id: b.folder_id}); return route.fulfill({status: 201, body: ''});}
      if (m === 'DELETE') {state.items = state.items.filter(x => x.document_id !== did); return route.fulfill({status: 204, body: ''});}
      if (m === 'PATCH') {const b = req.postDataJSON(); state.items.filter(x => x.document_id === did).forEach(x => {x.folder_id = b.folder_id;}); return route.fulfill({status: 204, body: ''});}
    }
    if (path.startsWith('/rest/v1/')) return ok([]);
    return ok({});
  });
}


async function open(page, state, width) {
  await page.setViewportSize({width, height: 900});
  await mock(page, state);
  await page.goto(`${appOrigin}/app/?view=library`);
  await enterLogin(page);
  await signInWithSession(page, 'owner@example.org');
  await expect(page.locator('[data-lu-document],[data-lu-photoset]').first()).toBeAttached({timeout: 10000});
  await expandLibraryTree(page);
}
const F = n => ID(700 + n);
const DEPTH = 7;
// 폴더 7단 사슬. 묶음 줄·파일 줄은 3단에, 깊은 파일 줄은 7단에.
function nest(state) {
  state.folders = Array.from({length: DEPTH}, (_, i) => ({id: F(i + 1), workspace_id: 'workspace-1', project_id: null, parent_id: i ? F(i) : null, name: `단계${i + 1} 폴더`, sort_order: 1024, created_at: now()}));
  state.items = [];
  for (const n of [11, 12, 13, 14, 15, 40, 20]) state.items.push({document_id: ID(n), folder_id: F(3)});
  state.items.push({document_id: ID(41), folder_id: F(DEPTH)});
  return state;
}

// 폰 한 칸(토글 안 토글): 머리 들여쓰기 = 깊이 × 12px(7단까지 멈추지 않음), 사진 묶음 줄·머리 줄이 같은 깊이 파일 줄과 같은 자리, ⋯는 줄 안 오른쪽 끝.
for (const width of [390, 412]) {
  test(`library tree indent is 12px per level without a cap and photo set row shares the row frame ${width}`, async ({page}) => {
    const state = nest(makeState());
    await open(page, state, width);
    await page.locator('#libraryGroupBy').selectOption({label: '폴더'});
    await expandLibraryTree(page);
    await openLibraryPhotoFolds(page);
    const m = await page.evaluate(({ids, deep, m1}) => {
      const num = v => parseFloat(v) || 0;
      const rect = e => e.getBoundingClientRect();
      const node = id => document.querySelector(`#documentList details[data-lu-node="f:${id}"]`);
      const heads = ids.map(id => { const d = node(id), s = d.querySelector(':scope > summary'); return {depth: num(getComputedStyle(d).getPropertyValue('--lu-depth')), pad: num(getComputedStyle(s).paddingLeft), icon: rect(s.querySelector('svg,.ft-ico,.lu-folder-shape')).left}; });
      const row = id => document.querySelector(`#documentList [data-lu-document="${id}"]`);
      const set = document.querySelector(`#documentList [data-lu-photoset="${m1}"]`);
      const fold = set.closest('.lu-photo-fold');
      const toggle = fold.querySelector('.photo-fold-toggle');
      const more = set.querySelector('.lu-more-trigger');
      const file = row(deep.file3), fileDeep = row(deep.file7);
      const after = getComputedStyle(more, '::after');
      return {
        heads,
        filePad3: num(getComputedStyle(file).paddingLeft), filePad7: num(getComputedStyle(fileDeep).paddingLeft),
        setPad: num(getComputedStyle(set).paddingLeft), toggleMargin: num(getComputedStyle(toggle).marginLeft),
        setRect: rect(set).toJSON(), moreRect: rect(more).toJSON(), fileRect: rect(file).toJSON(), titleW: rect(set.querySelector('.lu-row-title')).width,
        touch: [num(after.width), num(after.height)], overflow: document.documentElement.scrollWidth - innerWidth,
      };
    }, {ids: Array.from({length: DEPTH}, (_, i) => F(i + 1)), deep: {file3: ID(20), file7: ID(41)}, m1: M1});
    // 머리: 단마다 정확히 12px씩 늘고(자르지 않음) 깊이 0~6이 그대로 나온다.
    expect(m.heads.map(h => h.depth)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    for (let i = 1; i < DEPTH; i++) expect(m.heads[i].pad - m.heads[i - 1].pad).toBe(12);
    for (let i = 1; i < DEPTH; i++) expect(Math.round(m.heads[i].icon - m.heads[i - 1].icon)).toBe(12);
    // 파일 줄도 단마다 12px(3단 → 7단 = 4단 차이 48px).
    expect(m.filePad7 - m.filePad3).toBe(48);
    // 사진 묶음 줄·'사진 n' 머리 줄 = 같은 깊이(3단) 파일 줄과 같은 왼쪽 자리(줄 종류마다 따로 맞추지 않음).
    expect(m.setPad).toBe(m.filePad3);
    expect(m.toggleMargin).toBe(m.filePad3);
    // ⋯: 줄 안 오른쪽 끝(줄 아래 빈 줄로 떨어지지 않음), 누르는 범위 44px, 글을 밀어내지 않음.
    expect(m.moreRect.top).toBeGreaterThanOrEqual(m.setRect.top - 1);
    expect(m.moreRect.bottom).toBeLessThanOrEqual(m.setRect.bottom + 1);
    expect(m.setRect.right - m.moreRect.right).toBeLessThanOrEqual(4);
    expect(m.setRect.right - m.moreRect.right).toBeGreaterThanOrEqual(0);
    expect(m.setRect.height).toBeLessThan(70);
    expect(m.touch[0]).toBeGreaterThanOrEqual(44); expect(m.touch[1]).toBeGreaterThanOrEqual(44);
    expect(m.titleW).toBeGreaterThanOrEqual(80);
    expect(m.overflow).toBeLessThanOrEqual(1);
    await page.screenshot({path: test.info().outputPath(`library-tree-indent-${width}.png`)});
  });
}

// 두 칸 보기(PC 1280): 칸 안 폴더 단 12px씩, 사진 묶음 줄·머리 줄 = 같은 깊이 파일 줄 자리, ⋯ 줄 안 오른쪽 끝(파일 줄 ⋯와 같은 가로 자리).
test('library two-pane indent is 12px per level and photo set row shares the row frame 1280', async ({page}) => {
  const state = nest(makeState()); state.two = true;
  await open(page, state, 1280);
  await page.locator('#libraryGroupBy').selectOption({label: '폴더'});
  await expandLibraryTree(page);
  await openLibraryPhotoFolds(page);
  const m = await page.evaluate(([m1, ID20]) => {
    const rect = e => e.getBoundingClientRect();
    const pane = document.querySelector('#documentList [data-lu-pane-i]');
    const folders = [...pane.querySelectorAll('.lu-pane-list .ft-row.ft-folder')].map(r => ({depth: parseFloat(getComputedStyle(r).getPropertyValue('--ft-depth')), icon: rect(r.querySelector('.ft-ico,svg')).left}));
    const sub = e => e.closest('.lu-pane-sub');
    const set = document.querySelector(`#documentList [data-lu-photoset="${m1}"]`);
    const toggle = set.closest('.lu-photo-fold').querySelector('.photo-fold-toggle');
    const file = document.querySelector(`#documentList [data-lu-document="${ID20}"]`);
    return {folders, setLeft: rect(set).left, toggleLeft: rect(toggle).left, fileLeft: rect(file).left, subPad: parseFloat(getComputedStyle(sub(set)).paddingLeft), setRect: rect(set).toJSON(), moreRect: rect(set.querySelector('.lu-more-trigger')).toJSON(), titleW: rect(set.querySelector('.lu-row-title')).width};
  }, [M1, ID(20)]);
  const byDepth = new Map(m.folders.map(f => [f.depth, f.icon]));
  for (let d = 1; d < DEPTH; d++) expect(byDepth.get(d) - byDepth.get(d - 1)).toBe(12);
  // 같은 깊이(3단) 파일 줄과 사진 묶음 줄·'사진 n' 머리 줄이 같은 왼쪽 자리, 그 자리는 폴더 단 × 12px.
  expect(m.subPad).toBe(36);
  expect(m.setLeft).toBe(m.fileLeft);
  expect(m.toggleLeft).toBe(m.fileLeft);
  expect(m.moreRect.top).toBeGreaterThanOrEqual(m.setRect.top - 1);
  expect(m.moreRect.bottom).toBeLessThanOrEqual(m.setRect.bottom + 1);
  expect(m.setRect.right - m.moreRect.right).toBeLessThanOrEqual(4);
  expect(m.titleW).toBeGreaterThanOrEqual(80);
});

// 한 칸 탐색기(폴드 884·PC 1280): 왼쪽 나무 폴더 줄 단 12px씩(7단 모두 펼쳐 확인), 오른쪽 묶음 줄 ⋯ 줄 안 오른쪽 끝.
for (const width of [884, 1280]) {
  test(`library one-pane tree indent is 12px per level ${width}`, async ({page}) => {
    const state = nest(makeState());
    await open(page, state, width);
    await page.locator('#libraryGroupBy').selectOption({label: '폴더'});
    await expandLibraryTree(page);
    for (let i = 0; i < DEPTH + 1; i++) {
      const tog = page.locator('#libraryFolderNav .ft-tog[aria-expanded="false"]').first();
      if (!(await tog.count())) break;
      await tog.click();
    }
    const m = await page.evaluate(() => {
      const rect = e => e.getBoundingClientRect();
      const rows = [...document.querySelectorAll('#libraryFolderNav .ft-row.ft-folder')].map(r => ({depth: parseFloat(getComputedStyle(r).getPropertyValue('--ft-depth')) || 0, ico: r.querySelector('.ft-ico,svg')})).filter(r => r.ico).map(r => ({depth: r.depth, icon: rect(r.ico).left}));
      return {rows};
    });
    const byDepth = new Map(m.rows.map(r => [r.depth, r.icon]));
    expect([...byDepth.keys()].sort((a, b) => a - b).slice(-1)[0]).toBeGreaterThanOrEqual(DEPTH - 1);
    for (const [d, left] of byDepth) if (byDepth.has(d - 1) && d > 0) expect(left - byDepth.get(d - 1)).toBe(12);
    await openLibraryPhotoFolds(page);
    const set = page.locator(`#documentList [data-lu-photoset="${M1}"]`).first();
    if (await set.count()) {
      const [sb, mb] = await Promise.all([set.boundingBox(), set.locator('.lu-more-trigger').boundingBox()]);
      expect(mb.y).toBeGreaterThanOrEqual(sb.y - 1);
      expect(mb.y + mb.height).toBeLessThanOrEqual(sb.y + sb.height + 1);
      expect(sb.x + sb.width - (mb.x + mb.width)).toBeLessThanOrEqual(4);
    }
  });
}
