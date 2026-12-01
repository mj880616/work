import { test, expect } from '@playwright/test';
import { openHome } from './helpers/home-entry.mjs';
import { chooseBasketKind } from './helpers/basket-kind.mjs';
import { treeEnter } from './helpers/tree-enter.mjs';
import { installViewPrefsServer } from './helpers/view-prefs-server.mjs';

// NOTE-바로보이기·펼침기억(2026-11-30 사용자 신고): 노트 [폴더] 보기
// ① "새로고침 안 해도 방금 추가한 노트가 보였으면 함" — 오른쪽 칸에서 펼친 하위 폴더에 새 노트를 만들면 새로고침 없이 그 펼친 폴더 안에 새 줄,
//    왼쪽 나무·오른쪽 칸의 폴더 개수가 함께 +1(목록 자료 하나에서 한 번 그림).
// ② "새로고침 시 폴더 펼침 여부를 기억하고 그대로였으면 함" — 왼쪽 나무·오른쪽 칸·폰 나무 펼침은 서버 보기 설정(view_prefs)에 저장되고,
//    다시 열면 받은 설정으로 처음부터 펼친 채 그린다(접힌 모양이 한 번도 보이지 않음). 지운 폴더 id는 버린다. 로컬 저장 없음.
// 이름은 지어낸 것.
test.use({ hasTouch: true });
const SB = 'https://xmlkxfjeagycwttklxjw.supabase.co';
const U = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const A = U(1), B = U(2), C = U(3), GONE = U(99);

async function fixture(page, width, { prefs = null, denyKeys = [] } = {}) {
  await page.setViewportSize({ width, height: 900 });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const prefsServer = await installViewPrefsServer(page, prefs, { denyKeys });
  await openHome(page);
  const row = (id, title, updated_at, metadata = {}) => ({ id, workspace_id: 'w', kind: 'note', title, raw_text: title + ' 본문', occurred_at: updated_at, created_at: updated_at, updated_at, archived_at: null, ai_export_allowed: true, attachments: [], metadata });
  const rows = [
    row('n1', '가 노트', '2026-11-16T01:00:00Z', { folder_id: B, folder: '가상 상황' }),
    row('n2', '나 노트', '2026-11-12T01:00:00Z', { folder_id: A, folder: '가상 개발' }),
    row('n3', '다 노트', '2026-11-10T01:00:00Z', { folder_id: C, folder: '가상 회의' }),
  ];
  const folders = [
    { id: A, workspace_id: 'w', parent_id: null, name: '가상 개발', sort_order: 1024, created_at: '2026-10-01T00:00:00Z' },
    { id: B, workspace_id: 'w', parent_id: A, name: '가상 상황', sort_order: 1024, created_at: '2026-10-01T00:00:00Z' },
    { id: C, workspace_id: 'w', parent_id: null, name: '가상 회의', sort_order: 2048, created_at: '2026-10-01T00:00:00Z' },
  ];
  let made = 0;
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_notes', async r => {
    const req = r.request(), q = new URL(req.url()).searchParams;
    const pick = x => (!q.get('kind') || 'eq.' + x.kind === q.get('kind')) && (!q.get('id') || 'eq.' + x.id === q.get('id')) && (!q.get('updated_at') || 'eq.' + x.updated_at === q.get('updated_at'));
    if (req.method() === 'GET') return r.fulfill({ json: rows.filter(pick).slice(Number(q.get('offset') || 0)).map(x => structuredClone(x)) });
    if (req.method() === 'PATCH') { const body = req.postDataJSON(); const hit = rows.filter(pick); hit.forEach(x => Object.assign(x, structuredClone(body))); return r.fulfill({ json: hit.map(x => structuredClone(x)) }); }
    if (req.method() === 'POST') { const body = req.postDataJSON(); made++; const x = { ...row(`n-new${made}`, body.title, `2026-11-30T01:0${made}:00Z`, body.metadata || {}), raw_text: body.raw_text }; rows.unshift(x); return r.fulfill({ status: 201, json: [structuredClone(x)] }); }
    return r.fulfill({ status: 500, json: {} });
  });
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_note_folders', r => r.request().method() === 'GET' ? r.fulfill({ json: structuredClone(folders) }) : r.fulfill({ status: 500, json: {} }));
  await page.route(SB + '/rest/v1/app_record_links?**', r => { const q = new URL(r.request().url()).searchParams; return q.has('note_id') ? r.fulfill({ json: [] }) : r.fallback(); });
  // 서버 보기 설정 흉내(installViewPrefsServer, 새로고침해도 시험 쪽에 남는다 — 서버 저장).
  return { rows, errors, prefs: prefsServer, async go() {
    await page.evaluate(() => window.KPTURouter.go('basket'));
    await chooseBasketKind(page, 'note');
    await expect(page.locator('[data-nx-count]')).toHaveText(`노트 · ${rows.length}`);
  } };
}
const tree = page => page.locator('[data-nx-tree]');
const pane = page => page.locator('#noteRows');

test('PC 1280: 오른쪽 칸에서 펼친 하위 폴더에 새 노트를 만들면 새로고침 없이 그 안에 새 줄 · 개수 +1', async ({ page }) => {
  const f = await fixture(page, 1280);
  await f.go();
  await treeEnter(tree(page).locator(`[data-nx-folder="${A}"] .ft-main`));
  const subRow = pane(page).locator(`[data-nx-folder="${B}"]`).first();
  await expect(subRow).toBeVisible();
  await subRow.locator('[data-nx-open]').first().click();
  await expect(pane(page).locator('[data-nx-note="n1"]')).toBeVisible();
  // 그 하위 폴더 ⋯ [새 노트] → 큰 창 저장.
  await pane(page).locator(`[data-nx-folder-more="${B}"]`).first().click();
  await page.locator('#noteDocMenu [data-nx-new-note]').click();
  const win = page.locator('#edWindow');
  await expect(win).toBeVisible();
  await win.locator('[data-edw-title]').fill('새 가상 노트');
  await win.locator('.ed-window-body .ProseMirror').click(); await page.keyboard.type('합성 본문');
  await win.locator('[data-edw-save]').click();
  await expect(win).toHaveCount(0);
  await expect.poll(() => f.rows.find(r => r.id === 'n-new1')?.metadata?.folder_id).toBe(B);
  // 저장한 새 노트는 오른쪽에 열리고, 왼쪽 나무에도 바로 그 줄이 보인다(들어 있는 폴더까지 펼쳐 '지금 연 노트' 표시).
  await expect(page.locator('[data-note-detail]')).toBeVisible();
  await expect(tree(page).locator('[data-nx-note="n-new1"]')).toBeVisible();
  await expect(tree(page).locator('[data-nx-note="n-new1"]')).toHaveClass(/nx-current/);
  // 왼쪽·오른쪽 개수 +1: 머리 개수와 그 폴더 줄 개수.
  await expect(page.locator('[data-nx-count]')).toHaveText('노트 · 4');
  // 닫으면 오른쪽 칸은 펼친 하위 폴더 그대로, 그 안에 새 줄.
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-note-detail]')).toBeHidden();
  await expect(pane(page).locator('[data-nx-note="n-new1"]')).toBeVisible();
  await expect(pane(page).locator('[data-nx-note="n1"]')).toBeVisible(); // 펼친 그대로
  expect(f.errors).toEqual([]);
});

test('PC 1280: 빠른 입력칸 [추가]도 목록을 다시 읽지 않고 그 자리에 새 줄 · 개수 +1', async ({ page }) => {
  const f = await fixture(page, 1280);
  let listReads = 0;
  page.on('request', r => { const u = new URL(r.url()); if (u.origin === SB && u.pathname === '/rest/v1/app_notes' && r.method() === 'GET' && !u.searchParams.get('id')) listReads++; });
  await f.go();
  await treeEnter(tree(page).locator(`[data-nx-folder="${A}"] .ft-main`));
  await pane(page).locator(`[data-nx-folder="${B}"] [data-nx-open]`).first().click();
  await expect(pane(page).locator('[data-nx-note="n1"]')).toBeVisible();
  const before = listReads;
  await page.locator('[data-note-list] [data-quick-input]').fill('빠른 가상 노트');
  await page.locator('[data-note-list] [data-quick-save]').click();
  await expect(pane(page).locator('[data-nx-note="n-new1"]')).toBeVisible();
  await expect(page.locator('[data-nx-count]')).toHaveText('노트 · 4');
  await expect(pane(page).locator('[data-nx-note="n1"]')).toBeVisible(); // 펼친 하위 폴더 그대로
  expect(f.rows.find(r => r.id === 'n-new1').metadata.folder_id).toBe(A);
  expect(listReads).toBe(before); // 목록 전체 다시 읽기 없음
  expect(f.errors).toEqual([]);
});

// 그리는 동안 접힌 모양이 한 번이라도 보였는지(새로고침 직후부터): 펼친 폴더 줄은 있는데 그 안 줄이 없는 순간을 센다.
async function watchCollapsed(page, box, parent, child) {
  await page.addInitScript(({ box, parent, child }) => {
    window.__collapsedSeen = 0;
    const look = () => { const b = document.querySelector(box); if (b && b.querySelector(`[data-nx-folder="${parent}"]`) && !b.querySelector(child)) window.__collapsedSeen++; };
    new MutationObserver(look).observe(document, { subtree: true, childList: true, attributes: true });
  }, { box, parent, child });
}

test('PC 1280: 왼쪽 나무·오른쪽 칸 펼침은 서버에 기억되고, 새로고침하면 처음부터 펼친 채 그려진다', async ({ page }) => {
  const f = await fixture(page, 1280);
  await f.go();
  // 왼쪽 나무: 맨 위 폴더를 꺾쇠로 펼침 → 하위 폴더 줄.
  await tree(page).locator(`[data-nx-folder="${A}"] > .ft-tog, [data-nx-folder="${A}"] .ft-tog`).first().click();
  await expect(tree(page).locator(`[data-nx-folder="${B}"]`)).toBeVisible();
  await expect.poll(() => f.prefs.value?.note_open?.tree).toEqual([A]);
  await watchCollapsed(page, '[data-nx-tree]', A, `[data-nx-folder="${B}"]`);
  await page.reload();
  await expect(page.locator('#appView')).toHaveClass(/kptu-ui-ready/, { timeout: 20000 });
  await expect(page.locator('[data-nx-count]')).toHaveText(/노트 · 3/, { timeout: 15000 }); // 새로고침은 노트 화면 그대로 연다
  await expect(tree(page).locator(`[data-nx-folder="${B}"]`)).toBeVisible();
  expect(await page.evaluate(() => window.__collapsedSeen)).toBe(0);
  // 오른쪽 칸: 그 폴더에 들어가 하위 폴더를 펼침 → 새로고침해도 펼친 채(왼쪽과 따로).
  await treeEnter(tree(page).locator(`[data-nx-folder="${A}"] .ft-main`));
  await pane(page).locator(`[data-nx-folder="${B}"] [data-nx-open]`).first().click();
  await expect(pane(page).locator('[data-nx-note="n1"]')).toBeVisible();
  await expect.poll(() => f.prefs.value?.note_open?.pane).toEqual([B]);
  await watchCollapsed(page, '#noteRows', B, '[data-nx-note="n1"]');
  await page.reload();
  await expect(page.locator('#appView')).toHaveClass(/kptu-ui-ready/, { timeout: 20000 });
  await expect(page.locator('[data-nx-count]')).toHaveText(/노트 · 3/, { timeout: 15000 }); // 새로고침은 노트 화면 그대로 연다
  await expect(pane(page).locator('[data-nx-note="n1"]')).toBeVisible();
  expect(await page.evaluate(() => window.__collapsedSeen)).toBe(0);
  // 접으면 그 칸에서 빠진다.
  await pane(page).locator(`[data-nx-folder="${B}"] [data-nx-open]`).first().click();
  await expect(pane(page).locator('[data-nx-note="n1"]')).toHaveCount(0);
  await expect.poll(() => f.prefs.value?.note_open?.pane).toBeUndefined();
  expect(f.errors).toEqual([]);
});

test('폰 412: 나무 펼침도 새로고침 뒤 그대로', async ({ page }) => {
  const f = await fixture(page, 412);
  await f.go();
  await pane(page).locator(`[data-nx-folder="${C}"] [data-nx-open]`).first().tap();
  await expect(pane(page).locator('[data-nx-note="n3"]')).toBeVisible();
  await expect.poll(() => f.prefs.value?.note_open?.tree).toEqual([C]);
  await watchCollapsed(page, '#noteRows', C, '[data-nx-note="n3"]');
  await page.reload();
  await expect(page.locator('#appView')).toHaveClass(/kptu-ui-ready/, { timeout: 20000 });
  await expect(page.locator('[data-nx-count]')).toHaveText(/노트 · 3/, { timeout: 15000 }); // 새로고침은 노트 화면 그대로 연다
  await expect(pane(page).locator('[data-nx-note="n3"]')).toBeVisible();
  expect(await page.evaluate(() => window.__collapsedSeen)).toBe(0);
  expect(f.errors).toEqual([]);
});

test('PC 1280: 서버에 남은 지운 폴더 id는 읽을 때 버린다', async ({ page }) => {
  const f = await fixture(page, 1280, { prefs: { note_open: { tree: [GONE, A] } } });
  await f.go();
  await expect(tree(page).locator(`[data-nx-folder="${B}"]`)).toBeVisible(); // A는 펼친 채
  await expect(tree(page).locator(`[data-nx-folder="${GONE}"]`)).toHaveCount(0);
  // 접으면 지운 폴더 id 없이 빈 값(칸 지움)으로.
  await tree(page).locator(`[data-nx-folder="${A}"] .ft-tog`).first().click();
  await expect(tree(page).locator(`[data-nx-folder="${B}"]`)).toHaveCount(0);
  await expect.poll(() => f.prefs.value?.note_open).toBeUndefined();
  expect(f.errors).toEqual([]);
});

test('PC 1280: 서버 검사가 note_open을 아직 모르면(DB 적용 전) 펼침은 이번 접속만, 알림·오류 없음', async ({ page }) => {
  const f = await fixture(page, 1280, { denyKeys: ['note_open'] });
  await f.go();
  await tree(page).locator(`[data-nx-folder="${A}"] .ft-tog`).first().click();
  await expect(tree(page).locator(`[data-nx-folder="${B}"]`)).toBeVisible();
  await page.waitForTimeout(900); // 보내기 묶음(0.4초) 뒤
  await tree(page).locator(`[data-nx-folder="${C}"] .ft-tog`).first().click().catch(() => {});
  await expect(tree(page).locator(`[data-nx-folder="${B}"]`)).toBeVisible(); // 되돌려 접지 않는다
  expect(f.prefs.value?.note_open).toBeUndefined();
  expect(f.errors).toEqual([]);
});
