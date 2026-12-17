import { test, expect } from '@playwright/test';
import { openHome } from './helpers/home-entry.mjs';
import { chooseBasketKind } from './helpers/basket-kind.mjs';
import { installViewPrefsServer } from './helpers/view-prefs-server.mjs';
import { openNoteFolderMenu, enterNoteFolder, openNoteRowMenu } from './helpers/note-row-menu.mjs';
// X1-2a 옷장 폴더 보기(요청 #4185, 확정 docs/design/approved/wardrobe.md A① 그림 칸): 폴더 ⋯ [옷장으로 보기]로 켠 폴더를 열면 노트 줄 대신
// 그림 칸(폰 3열·PC 6열, 그림 + 이름 한 줄). 그림 = Claude 그림(metadata.wardrobe.svg, data: 주소 img) → 첫 사진 → 종류·색 아이콘.
// 종류 칩 = 옷장 바로 아래 하위 폴더('코디'는 뺌). 카드는 노트 줄과 같은 메뉴(우클릭·⋯)·같은 열기. 켜고 끄기는 서버 폴더 보기 설정(table_view.wardrobe),
// 칸이 없는 폴더를 켜면 옷장 틀 칸을 함께 넣는다. 자료는 모두 가짜(네트워크 없음).
const SB = 'https://xmlkxfjeagycwttklxjw.supabase.co';
const U = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const COLOR = 'p_color001', GRAY = 'o_gray0001', NAVY = 'o_navy0001';
const DEF = [{ id: COLOR, name: '색', type: 'select', options: [{ id: GRAY, name: '회색', color: 8 }, { id: NAVY, name: '남색', color: 1 }] }];
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="M20 10 L80 10 L85 90 L15 90 Z" fill="#c8b48c" stroke="#333"/></svg>';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const rowsBox = page => page.locator('#basketView #noteRows');
const cards = page => rowsBox(page).locator('.nw-card');

async function fixture(page, width) {
  await page.setViewportSize({ width, height: 860 });
  const errors = [], views = [], defs = [];
  page.on('pageerror', e => errors.push(e.message));
  await installViewPrefsServer(page, { note_view: 'folder' });
  await openHome(page);
  const row = (id, title, folder, extra = {}) => ({ id, workspace_id: 'w', kind: 'note', title, raw_text: '', occurred_at: '2026-12-10T01:00:00Z', created_at: '2026-12-10T01:00:00Z',
    updated_at: '2026-12-10T01:00:00Z', archived_at: null, ai_export_allowed: true, attachments: [], metadata: { folder_id: folder }, doc: null, tags: [], props: null, ...extra });
  const rows = [
    row('n1', '가상 회색 니트', U(2), { props: { [COLOR]: GRAY } }),
    row('n2', '가상 면바지', U(3), { metadata: { folder_id: U(3), wardrobe: { svg: SVG } } }),
    row('n3', '가상 남색 셔츠', U(2), { props: { [COLOR]: NAVY }, attachments: [{ drive_file_id: 'f1', file_name: 'a.png', mime_type: 'image/png', size: 70 }] }),
    row('n4', '가상 코디 1', U(4)),
    row('n5', '다른 노트', U(5)),
  ];
  const folder = (n, name, parent, extra = {}) => ({ id: U(n), workspace_id: 'w', parent_id: parent, name, sort_order: n * 1024, created_at: '2026-12-01T00:00:00Z', color: null, note_sort: null, props_def: null, table_view: null, ...extra });
  const folders = [
    folder(1, '가상 옷장', null, { props_def: DEF, table_view: { wardrobe: { on: true } } }),
    folder(2, '상의', U(1)), folder(3, '하의', U(1)), folder(4, '코디', U(1)), folder(5, '가상 서랍', null),
  ];
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_notes', r => {
    const req = r.request(), q = new URL(req.url()).searchParams, id = (q.get('id') || '').replace(/^eq\./, '');
    if (req.method() !== 'GET') return r.fulfill({ status: 500, json: {} });
    if (q.get('metadata')) return r.fulfill({ json: [] });
    return r.fulfill({ json: rows.filter(n => (!q.get('kind') || 'eq.' + n.kind === q.get('kind')) && (!id || n.id === id)).map(x => structuredClone(x)) });
  });
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_note_folders', r => r.request().method() === 'GET' ? r.fulfill({ json: structuredClone(folders) }) : r.fulfill({ status: 500, json: {} }));
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/rpc/app_note_folder_set_table_view', r => {
    const body = r.request().postDataJSON(); views.push(body);
    const x = folders.find(f => f.id === body.p_id); x.table_view = body.p_view; return r.fulfill({ json: { ok: true, id: body.p_id, table_view: body.p_view } });
  });
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/rpc/app_note_folder_set_props_def', r => {
    const body = r.request().postDataJSON(); defs.push(body);
    const x = folders.find(f => f.id === body.p_id); x.props_def = body.p_def; return r.fulfill({ json: { ok: true, id: body.p_id, props_def: body.p_def } });
  });
  await page.route(u => u.origin === SB && u.pathname === '/functions/v1/basket-files', r => r.fulfill({ status: 200, contentType: 'image/png', body: PNG }));
  await page.route(SB + '/rest/v1/app_record_links?**', r => r.fulfill({ json: [] }));
  await expect(page.locator('#appView')).toHaveClass(/kptu-ui-ready/, { timeout: 20000 });
  await page.waitForFunction(() => window.KPTURouter?.go); await page.evaluate(() => window.KPTURouter.go('basket'));
  await chooseBasketKind(page, 'note');
  await expect(page.locator('[data-nx-count]')).toHaveText('노트 · 5');
  return { rows, folders, views, defs, errors };
}
async function showWardrobe(page, width) {
  if (width >= 761) await enterNoteFolder(page, U(1), { root: '[data-nx-tree]' });
  else { await openNoteFolderMenu(page, U(1), { root: '#noteRows', tap: true }); await page.locator('#noteDocMenu [data-nx-enter]').tap(); await expect(rowsBox(page).locator('[data-nx-focus]')).toBeVisible(); }
  await expect(cards(page)).toHaveCount(3);
}
const columns = page => rowsBox(page).locator('.nw-grid').evaluate(el => getComputedStyle(el).gridTemplateColumns.split(' ').length);

for (const [label, width, touch] of [['PC 1280 마우스', 1280, false], ['폰 412 손가락', 412, true]]) {
  test.describe(label, () => {
    test.use({ hasTouch: touch });
    test('옷장 폴더를 열면 그림 칸: 코디 폴더 노트는 빠지고, 종류 칩으로 거르고, 그림·사진·아이콘 자리, 카드 메뉴·열기는 노트와 같음', async ({ page }) => {
      const { errors } = await fixture(page, width);
      await showWardrobe(page, width);
      expect(await columns(page)).toBe(width >= 761 ? 6 : 3);
      await expect(cards(page).locator('.nw-t')).toHaveText(['가상 남색 셔츠', '가상 회색 니트', '가상 면바지']);
      // 그림: Claude 그림은 data: 주소 img(문서에 SVG를 넣지 않음), 사진은 기존 노트 사진 길, 그 밖은 색 아이콘 + 색 점.
      await expect(rowsBox(page).locator('[data-nx-note="n2"] img.nw-svg')).toHaveAttribute('src', /^data:image\/svg\+xml/);
      expect(await rowsBox(page).locator('[data-nx-note="n2"] svg').count()).toBe(0);
      await expect(rowsBox(page).locator('[data-nx-note="n3"] [data-nw-photo] img')).toHaveCount(1);
      await expect(rowsBox(page).locator('[data-nx-note="n1"] svg.nw-ico')).toHaveCount(1);
      await expect(rowsBox(page).locator('[data-nx-note="n1"] .nw-dot')).toHaveCount(1);
      // 그림 자리는 정사각형으로 처음부터 같은 크기(사진이 늦게 와도 움직이지 않음).
      const sizes = await cards(page).locator('.nw-pic').evaluateAll(els => els.map(e => [Math.round(e.getBoundingClientRect().width), Math.round(e.getBoundingClientRect().height)]));
      for (const [w, h] of sizes) { expect(Math.abs(w - h)).toBeLessThanOrEqual(1); expect(w).toBe(sizes[0][0]); }
      // 종류 칩: 전체 3 · 상의 2 · 하의 1(코디는 칩도 없음). 누르면 그 종류만, 한 번 더 누르면 전체.
      const chips = rowsBox(page).locator('[data-nw-kind]');
      await expect(chips).toHaveText(['전체 3', '상의 2', '하의 1']);
      const top = chips.filter({ hasText: '상의' });
      if (touch) await top.tap(); else await top.click();
      await expect(cards(page)).toHaveCount(2); await expect(top).toHaveAttribute('aria-pressed', 'true');
      if (touch) await rowsBox(page).locator('[data-nw-kind]').filter({ hasText: '상의' }).tap(); else await rowsBox(page).locator('[data-nw-kind]').filter({ hasText: '상의' }).click();
      await expect(cards(page)).toHaveCount(3);
      // 카드 메뉴 = 노트 줄 메뉴(우클릭·⋯ 같은 길).
      await openNoteRowMenu(page, 'n1', { root: '#noteRows', width });
      await expect(page.locator('#noteDocMenu')).toContainText('삭제');
      await page.keyboard.press('Escape'); await expect(page.locator('#noteDocMenu')).toBeHidden();
      // 카드 누르기 = 노트 열기.
      const open = rowsBox(page).locator('[data-nx-note="n1"] [data-note-row]');
      if (touch) await open.tap(); else await open.click();
      await expect(page.locator('#basketView [data-note-detail]')).toBeVisible();
      await expect(page.locator('#basketView [data-note-detail]')).toContainText('폴더 상의'); // 연 노트 = 그 옷(속성 '색 회색')
      await expect(page.locator('#basketView [data-note-detail] [data-note-props]')).toContainText('회색');
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
      expect(errors).toEqual([]);
    });

    test('폴더 ⋯ [옷장으로 보기]: 칸 없는 폴더면 옷장 틀 칸까지 서버에 · [옷장 보기 끄기]로 되돌림', async ({ page }) => {
      const { views, defs, errors } = await fixture(page, width);
      const root = width >= 761 ? '[data-nx-tree]' : '#noteRows';
      await openNoteFolderMenu(page, U(5), { root, tap: touch });
      const on = page.locator('#noteDocMenu [data-nx-wardrobe]');
      await expect(on).toHaveText('옷장으로 보기');
      if (touch) await on.tap(); else await on.click();
      await expect.poll(() => defs.length).toBe(1);
      expect(views[0]).toEqual({ p_id: U(5), p_view: { wardrobe: { on: true } } });
      expect(defs[0].p_def.map(p => p.name)).toEqual(['브랜드', '사이즈', '가격', '산 날', '색', '재질', '봄', '여름', '가을', '겨울', '두께', '방수', '상태', '관리법', '마지막 입은 날']);
      await openNoteFolderMenu(page, U(5), { root, tap: touch });
      const off = page.locator('#noteDocMenu [data-nx-wardrobe]');
      await expect(off).toHaveText('옷장 보기 끄기');
      if (touch) await off.tap(); else await off.click();
      await expect.poll(() => views.length).toBe(2);
      expect(views[1]).toEqual({ p_id: U(5), p_view: null });
      expect(defs.length).toBe(1); // 끌 때 칸은 그대로(노트 값도 그대로)
      expect(errors).toEqual([]);
    });
  });
}
