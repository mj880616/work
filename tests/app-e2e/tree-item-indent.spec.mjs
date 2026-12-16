import { test, expect } from '@playwright/test';
import { openHome } from './helpers/home-entry.mjs';
import { chooseBasketKind } from './helpers/basket-kind.mjs';
// UI-폴더들여쓰기(결정 B, 2026-12-01 16:16 사용자 결정 → docs/design/approved/pending-decisions-2026-12.md B):
// 폴더 안 항목(폴더 그림 없는 줄 = 노트·파일·자료 줄, 'n개 더 보기')은 부모 폴더 '이름 글자'와 같은 x에서 시작한다. 폴더 안 폴더는 한 단계씩(폴더 그림이 한 단계 오른쪽).
// 공용 나무 부품 한 곳(folder-tree.css --ft-item-shift)이 모든 나무 화면의 값을 정한다 — 줄 크기 단계(s·m·l·xl)를 바꿔도 같아야 한다. 이름은 지어낸 것이다.
test.use({ hasTouch: true });
const SB = 'https://xmlkxfjeagycwttklxjw.supabase.co';
const U = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const note = (id, title, t, metadata = {}) => ({ id, workspace_id: 'w', kind: 'note', title, raw_text: title + ' 본문', occurred_at: t, created_at: t, updated_at: t, archived_at: null, ai_export: false, metadata });
// 요소의 왼쪽 끝(글자 줄이면 첫 글자 시작 x).
const left = (loc, text) => loc.first().evaluate((e, byText) => {
  if (!byText) return Math.round(e.getBoundingClientRect().left * 10) / 10;
  const w = document.createTreeWalker(e, NodeFilter.SHOW_TEXT, { acceptNode: n => (n.textContent.trim() ? 1 : 3) });
  const r = document.createRange(); r.selectNodeContents(w.nextNode());
  return Math.round(r.getBoundingClientRect().left * 10) / 10;
}, !!text);
const sizes = ['s', 'm', 'l', 'xl'];
async function sameX(page, parentName, items, label) {
  for (const size of sizes) {
    await page.evaluate(s => { document.documentElement.dataset.rowSize = s; }, size);
    for (const [name, loc, byText] of items) {
      // 줄 크기가 바뀌는 동안 잠깐 움직이므로 멈출 때까지 기다려 같은 x인지 본다.
      await expect.poll(async () => Math.abs((await left(loc, byText)) - (await left(parentName, true))), { message: `${label} ${name} (줄 크기 ${size}): 항목 x가 부모 폴더 이름 x와 달라요`, timeout: 3000 }).toBeLessThanOrEqual(1);
    }
  }
  await page.evaluate(() => { delete document.documentElement.dataset.rowSize; });
}
async function noteFixture(page, width) {
  await page.setViewportSize({ width, height: 915 });
  await openHome(page);
  const folders = [
    { id: U(2), workspace_id: 'w', parent_id: null, name: '개발', sort_order: 1, created_at: '2026-10-01T00:00:00Z' },
    { id: U(3), workspace_id: 'w', parent_id: U(2), name: '웹', sort_order: 1, created_at: '2026-10-01T00:00:00Z' },
  ];
  const rows = [];
  for (let i = 1; i <= 7; i++) rows.push(note('d' + i, `개발 노트 ${i}`, `2026-10-0${i}T01:00:00Z`, { folder_id: U(2), folder: '개발' }));
  rows.push(note('x1', '웹 노트', '2026-10-08T01:00:00Z', { folder_id: U(3), folder: '웹' }));
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_notes', r => r.request().method() === 'GET' ? r.fulfill({ json: rows }) : r.fulfill({ status: 500, json: {} }));
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_note_folders', r => r.request().method() === 'GET' ? r.fulfill({ json: folders }) : r.fulfill({ status: 500, json: {} }));
  await page.route(SB + '/rest/v1/app_record_links?**', r => { const q = new URL(r.request().url()).searchParams; return q.has('note_id') ? r.fulfill({ json: [] }) : r.fallback(); });
  await page.evaluate(() => window.KPTURouter.go('basket'));
  await chooseBasketKind(page, 'note');
}

test('노트 폰 412: 폴더 안 노트·n개 더 보기는 부모 폴더 이름과 같은 x, 하위 폴더는 한 단계', async ({ page }) => {
  await noteFixture(page, 412);
  await page.locator(`#noteRows [data-nx-folder="${U(2)}"] .ft-main`).tap();
  await expect(page.locator(`#noteRows [data-ft-parent="${U(2)}"] [data-note-row]`).first()).toBeVisible();
  const parent = page.locator(`#noteRows [data-nx-folder="${U(2)}"] .ft-name`);
  await sameX(page, parent, [
    ['노트', page.locator('#noteRows [data-nx-note="d7"] .basket-title'), false],
    ['n개 더 보기', page.locator(`#noteRows [data-nx-more="${U(2)}"]`), true],
  ], '노트 폰');
  const iconTop = await left(page.locator(`#noteRows [data-nx-folder="${U(2)}"] .ft-ico`), false);
  const iconSub = await left(page.locator(`#noteRows [data-nx-folder="${U(3)}"] .ft-ico`), false);
  expect(Math.abs(iconSub - iconTop - 12)).toBeLessThan(1); // 하위 폴더 = 한 단계 12px(폴더 그림 기준, UI-나무들여쓰기12)
});

test('노트 PC 1280: 왼쪽 나무 안 노트 줄도 부모 폴더 이름과 같은 x', async ({ page }) => {
  await noteFixture(page, 1280);
  await page.locator(`[data-nx-tree] [data-nx-folder="${U(2)}"] .ft-tog`).first().click();
  await expect(page.locator('[data-nx-tree] [data-nx-note="d7"]')).toBeVisible();
  const parent = page.locator(`[data-nx-tree] [data-nx-folder="${U(2)}"] .ft-name`);
  await sameX(page, parent, [['노트', page.locator('[data-nx-tree] [data-nx-note="d7"] .basket-title'), true]], '노트 PC');
});

test('자료실 폰 412: 폴더 안 자료 줄은 부모 폴더 이름과 같은 x', async ({ page }) => {
  const { bootLibrary, libFolder } = await import('./helpers/library-folder-server.mjs');
  await bootLibrary(page, 412, { folders: [libFolder('fa', 'top-a', { name: '가상 A', sort_order: 1024, color: 4 }), libFolder('fc', 'top-a', { name: '가상 C', parent_id: 'fa', sort_order: 0 })], items: [{ document_id: 'a-1', folder_id: 'fc' }, { document_id: 'n-1', folder_id: 'fa' }] });
  await page.locator('#libraryGroupBy').selectOption({ label: '폴더' });
  const node = key => page.locator(`#documentList details[data-lu-node="${key}"]`);
  const head = node('f:fa').locator('> summary');
  { const r = await head.boundingBox(), i = await head.locator('.lu-folder-emoji').boundingBox(); await head.tap({ position: { x: i.x - r.x + i.width / 2, y: r.height / 2 } }); }
  await expect(node('f:fa').locator('> .lu-node-body > .lu-row').first()).toBeVisible();
  const parent = node('f:fa').locator('> summary .lu-node-name');
  await sameX(page, parent, [['자료 줄', node('f:fa').locator('> .lu-node-body > .lu-row .lu-file-kind'), false]], '자료실');
});

test('파일 폰 412: 폴더 안 파일 줄·n개 더 보기는 부모 폴더 이름과 같은 x', async ({ page }) => {
  const { start, openFiles } = await import('./helpers/files-server.mjs');
  const { server } = await start(page, 412);
  for (let i = 1; i <= 7; i++) server.items.push({ source: 'od', item_id: 'OD!3' + i, parent_id: 'OD!2', name: `가짜 문서 ${i}.pdf`, is_folder: false, mime: 'application/pdf', size_bytes: 1000, modified_at: `2026-09-0${i}T01:00:00Z`, hash: null, trashed: false, starred: false, library_doc_id: null });
  await openFiles(page, 412);
  const od = page.locator('#filesRoot [data-fx-tree] [data-fx-box="od"]');
  await od.locator('[data-fx-fold="od:OD!2"] .ft-main').tap();
  await expect(od.locator('[data-ft-parent="od:OD!2"] [data-fx-tfile]').first()).toBeVisible();
  const parent = od.locator('[data-fx-fold="od:OD!2"] .ft-name');
  await sameX(page, parent, [
    ['파일', od.locator('[data-ft-parent="od:OD!2"] .fx-tkind'), false],
    ['n개 더 보기', od.locator('[data-fx-tmore="od:OD!2"]'), true],
  ], '파일');
});
