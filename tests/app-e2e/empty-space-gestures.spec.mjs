// S51-24 UI-빈칸손짓(요청함 11/06 21:52, 시안 docs/design/mockups/folder-focus-continuity.html 왼쪽 두 화면 점선 칸):
// 손짓(두 손가락 벌리기·오므리기, 좌우 밀기)은 내용이 끝난 아래 빈 곳에서도 된다 — 손짓 칸이 아래 바 바로 위까지 채워진다(app/gesture-fill.js).
// UI-폴더줄크기(S69-99): 두 손가락은 줄 크기 한 단계(나무로 돌아가거나 들어가지 않는다). 들어가기는 ⋯ 첫 줄.
// 화면마다 '목록이 짧아 아래가 빈' 상태에서 빈 곳 좌표가 손짓 칸 안인지 보고, 그 좌표에서 실제 손짓을 흉내 낸다. 이름은 모두 지어낸 것이다.
import { test, expect } from '@playwright/test';
import { openHome } from './helpers/home-entry.mjs';
import { chooseBasketKind } from './helpers/basket-kind.mjs';
import { pinchAt, swipeAt, settledEmptySpot, spotIn } from './helpers/pinch.mjs';
import { openNoteFolderMenu } from './helpers/note-row-menu.mjs';

test.use({ hasTouch: true });
const SB = 'https://xmlkxfjeagycwttklxjw.supabase.co';
const rowSize = page => page.evaluate(() => document.documentElement.dataset.rowSize || 'm');
// 빈 곳: 내용 끝 아래, 아래 바보다 위(목록이 짧은 상태여야 시험이 뜻이 있다).
// 화면 그림이 멈춘 같은 틀에서 재고 확인한다(helpers/pinch.mjs settledEmptySpot — 따로 재면 그 사이 그림이 바뀌어 흔들렸다).
async function emptyIn(page, items, host) {
  const { inside, ...spot } = await settledEmptySpot(page, items, host);
  expect(spot.y).toBeLessThan(spot.barTop - 8);
  expect(inside).toBe(true);
  return spot;
}

test('파일 폰 412: 그 폴더만 아래 빈 곳에서 오므리기 = 줄 크기 한 단계 작게(나무로 가지 않음), 나무 아래 빈 곳도 손짓 칸', async ({ page }) => {
  const { start, openFiles, phoneFolder } = await import('./helpers/files-server.mjs');
  const { errors } = await start(page, 412);
  // NAV-파일·읽기합침: 폰 [파일] 화면 맨 위에 하위 탭 줄([파일 | 업무 자료])이 생겨 나무가 그만큼 내려온다. 이 시험은 '목록이 짧아 아래 빈 곳이 있는' 상태가 뜻이라
  // 그 줄 높이만큼 큰 화면(412×960)으로 연다.
  await page.setViewportSize({ width: 412, height: 960 });
  await openFiles(page, 412);
  const tree = page.locator('#filesRoot [data-fx-tree]');
  await expect(tree.locator('[data-fx-fold="od:OD!2"]')).toBeVisible();
  await emptyIn(page, '#filesRoot [data-fx-tree] .ft-box', '#filesRoot');
  await phoneFolder(page, 'od', 'OD!2');
  // LIB-사진숨김(S60-10): 사진만 든 폴더는 줄 대신 [사진 1] 하나.
  await expect(page.locator('#filesRoot [data-fx-list] [data-fx-photos]')).toHaveText('사진 1');
  const spot = await emptyIn(page, '#filesRoot [data-fx-list] .ft-focus', '#filesRoot');
  await pinchAt(page, spot.x, spot.y, 'in');
  await expect.poll(() => rowSize(page)).toBe('s');
  await expect(tree).toBeHidden();
  // 아래 바 바로 위까지 손짓 칸이고, 그 때문에 화면이 더 길어지지 않는다(짧은 목록이면 스크롤 없음).
  // V93-FT1: 폰 [파일|업무 자료] 탭 줄이 아래 바 바로 위에 붙어 있으므로 손짓 칸은 그 탭 줄 바로 위까지다(노트 보기 탭 줄과 같은 규칙, gesture-fill.js barTopOf).
  const dockTop = await page.locator('#filesView > .menu-sub-tabs-dock').evaluate(el => el.getBoundingClientRect().top);
  expect(dockTop).toBeLessThan(spot.barTop);
  expect(await spotIn(page, { x: spot.x, y: dockTop - 6 }, '#filesRoot')).toBe(true);
  expect(await page.evaluate(() => document.scrollingElement.scrollHeight - innerHeight)).toBeLessThanOrEqual(1);
  // 빈 곳 손짓은 화면 확대가 아니다(손짓 칸 touch-action).
  expect(await page.evaluate(() => visualViewport.scale)).toBe(1);
  expect(errors).toEqual([]);
});

test('노트 폰 412: 아래 빈 곳에서 좌우 밀기 = 보기 전환, 그 폴더만 아래 빈 곳에서 오므리기 = 줄 크기 작게(나무로 가지 않음)', async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 915 });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await openHome(page);
  const U = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const folders = [{ id: U(1), workspace_id: 'w', parent_id: null, name: '가상 메모', sort_order: 1024, created_at: '2026-10-01T00:00:00Z' }];
  const note = (id, title, folder) => ({ id, workspace_id: 'w', kind: 'note', title, raw_text: title, occurred_at: '2026-10-02T01:00:00Z', created_at: '2026-10-02T01:00:00Z', updated_at: '2026-10-02T01:00:00Z', archived_at: null, ai_export_allowed: true, attachments: [], metadata: folder ? { folder_id: U(1), folder: '가상 메모' } : {} });
  const rows = [note('a1', '가상 노트 하나', true), note('a2', '가상 노트 둘', true)];
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_notes', r => r.request().method() === 'GET' ? r.fulfill({ json: structuredClone(rows) }) : r.fulfill({ status: 500, json: {} }));
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_note_folders', r => r.request().method() === 'GET' ? r.fulfill({ json: structuredClone(folders) }) : r.fulfill({ status: 500, json: {} }));
  await page.route(SB + '/rest/v1/app_record_links?**', r => { const q = new URL(r.request().url()).searchParams; return q.has('note_id') ? r.fulfill({ json: [] }) : r.fallback(); });
  await page.evaluate(() => window.KPTURouter.go('basket'));
  await chooseBasketKind(page, 'note');
  const folderRow = page.locator(`#noteRows [data-nx-folder="${U(1)}"]`);
  await expect(folderRow).toBeVisible();
  // 그 폴더만(⋯ 첫 줄) → 아래 빈 곳 오므리기 = 줄 크기 작게, 그 폴더만 그대로 → [‹]로 나무.
  await openNoteFolderMenu(page, U(1), { root: '#noteRows', menu: false });
  await page.locator('#noteDocMenu [data-nx-enter]').click();
  await expect(page.locator('#noteRows [data-nx-focus]')).toBeVisible();
  let spot = await emptyIn(page, '#noteRows [data-nx-focus]', '[data-nx-body]');
  await pinchAt(page, spot.x, spot.y, 'in');
  await expect.poll(() => rowSize(page)).toBe('s');
  await expect(page.locator('#noteRows [data-nx-focus]')).toBeVisible();
  await page.locator('#noteRows [data-nx-focus] .ft-focus-back').click();
  await expect(page.locator('#noteRows [data-nx-focus]')).toHaveCount(0);
  await expect(folderRow).toBeVisible();
  // 나무 아래 빈 곳에서 왼쪽으로 밀기 = [목록] 보기.
  spot = await emptyIn(page, '#noteRows > *, [data-nx-recent] > *', '[data-nx-body]');
  await swipeAt(page, spot.x + 100, spot.y, -200);
  await expect(page.locator('[data-note-view="list"]')).toHaveAttribute('aria-pressed', 'true');
  expect(errors).toEqual([]);
});

test('자료실 폰 412: 그 폴더만 아래 빈 곳에서 오므리기 = 줄 크기 작게(나무로 가지 않음)', async ({ page }) => {
  const { bootLibrary, libFolder } = await import('./helpers/library-folder-server.mjs');
  const { errors } = await bootLibrary(page, 412, { folders: [libFolder('fa', 'top-a', { name: '가상 A', sort_order: 1024 })], items: [{ document_id: 'n-1', folder_id: 'fa' }] });
  await page.locator('#libraryGroupBy').selectOption({label:'폴더'});
  const head = page.locator('#documentList details[data-lu-node="f:fa"] > summary');
  await expect(head).toBeVisible();
  await head.locator('[data-lu-node-menu]').click();
  await page.locator('#luFolderMenu').getByRole('button', { name: '이 폴더로 들어가기' }).click();
  const path = page.locator('#libraryPath');
  await expect(path).toBeVisible();
  // 손짓 칸은 자료실 화면 전체(테두리 있는 목록 상자는 늘이지 않는다).
  const spot = await emptyIn(page, '#libraryListCard', '#libraryView');
  expect(await spotIn(page, { x: spot.x, y: spot.barTop - 6 }, '#libraryView')).toBe(true);
  await pinchAt(page, spot.x, spot.y, 'in');
  await expect.poll(() => rowSize(page)).toBe('s');
  await expect(path).toBeVisible();
  expect(errors).toEqual([]);
});

// RSW1(2026-12-10 사용자 결정, 요청 3976번): [읽기]는 좌우 밀기로 탭을 옮기지 않는다 — 빈 곳에서 밀어도 그대로(밀기 칸을 아래까지 늘리던 것도 없앰).
test('News 폰 412: 글 아래 빈 곳에서 좌우로 밀어도 탭은 그대로', async ({ page }) => {
  const { start, openNews } = await import('./helpers/news-server.mjs');
  const { errors } = await start(page, 412);
  await openNews(page, 412);
  await expect(page.locator('#nowPanelNews')).toBeVisible();
  // 글 줄을 다 그린 뒤에 빈 곳을 잰다(늦게 그려진 줄 위를 밀면 줄 밀기가 가져간다).
  await expect(page.locator('#outsideRoot [data-nc-item]')).toHaveCount(5);
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
  // 밀기 칸을 아래까지 늘리던 것(gesture-fill.js)을 없앴으니 빈 곳이 #outsideRoot 안이 아니어도 된다 — 글 아래 화면 빈 곳.
  const { inside: _inside, ...spot } = await settledEmptySpot(page, '#outsideRoot > *:not([hidden])', '#outsideRoot');
  expect(spot.y).toBeLessThan(spot.barTop - 8);
  expect(await page.evaluate(([x, y]) => !document.elementFromPoint(x, y)?.closest('[data-nc-item], .now-row'), [spot.x, spot.y])).toBe(true);
  for (const dx of [-200, 200]) {
    await swipeAt(page, spot.x + (dx < 0 ? 100 : -100), spot.y, dx);
    await page.waitForTimeout(300);
    // RTB2: 화면 안 [글|밑줄|메모] 탭 줄은 없고 아래 막대(read-bar.js) — 밀어도 같은 화면·같은 칸·막대 [읽을 거리] 그대로.
    expect(await page.evaluate(() => window.KPTURouter?.current)).toBe('outside');
    await expect(page.locator('#outsideRoot')).toHaveAttribute('data-tab', 'media');
    await expect(page.locator('[data-read-bar] [data-read-bar-item="feed"]')).toHaveAttribute('aria-pressed', 'true');
  }
  expect(errors).toEqual([]);
});

test('사진 폰 412: 본문 아래 빈 곳도 손짓 칸(아래 하위 탭 줄 바로 위까지)', async ({ page }) => {
  const { phonePhotosFixture, openPhotos } = await import('./helpers/phone-photos-fixture.mjs');
  await page.setViewportSize({ width: 412, height: 915 });
  const state = await phonePhotosFixture(page);
  await openPhotos(page, 412);
  const body = page.locator('#photosView [data-photos-body]');
  await expect(body).toBeVisible();
  // MENU125: [사진]은 [파일] 하위 탭이라 하단바 바로 위에 [업무 자료|드라이브|사진] 줄이 있다 — 본문은 그 줄 위 끝까지(줄에 가리지도, 틈이 남지도 않게).
  // 본문 아래 끝이 그 줄 위 끝까지(사진을 그린 뒤 다시 재므로 잠깐 기다린다).
  await expect.poll(() => page.evaluate(() => {
    const b = document.querySelector('#photosView [data-photos-body]'), bar = document.querySelector('#photosView > [data-menu-sub-tabs]');
    return Math.abs(b.getBoundingClientRect().bottom - bar.getBoundingClientRect().top) <= 2;
  })).toBe(true);
  expect(state.errors || []).toEqual([]);
});

// FT2(PR #3886 흔들림): 화면을 바꾼 그 일 안에서(다음 그림 전에) 손짓 칸이 이미 아래 바 위까지 차 있어야 한다.
// 원인(사실, CI 진단 기록): 숨었다 다시 보인 [업무 자료] 칸의 높이를 다음 그림 틀(requestAnimationFrame)에서야 채워,
// 그 틀 첫머리에 들어온 손가락은 아직 짧은 칸 밖(빈 곳 = 칸 바깥 main)에 떨어져 좌우 밀기를 놓쳤다.
// 손가락 입력은 그림 틀 맨 앞(rAF 전)에 처리되므로, 화면 바꿈과 같은 일 안에서 칸 높이가 최종이어야 한다(AGENTS 4절 '열 때 한 번에 최종 모양').
test('파일·업무 자료 폰 412: 화면을 바꾼 그 일 안에서 아래 빈 곳이 이미 손짓 칸(다음 그림을 기다리지 않음)', async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 860 });
  await openHome(page, { menuLayout: null, query: '?view=files' });
  await expect.poll(() => page.evaluate(() => window.KPTURouter?.current)).toBe('files');
  // 두 화면 프로그램을 먼저 받아 둔다(아래 바꿈은 받은 화면 사이의 바꿈만 잰다).
  await page.evaluate(() => window.KPTUDeferredFeatures.openView('library'));
  await expect.poll(() => page.evaluate(() => window.KPTURouter?.current)).toBe('library');
  await page.evaluate(() => window.KPTUDeferredFeatures.openView('files'));
  await expect.poll(() => page.evaluate(() => window.KPTURouter?.current)).toBe('files');
  for (const [to, host] of [['library', '#libraryView'], ['files', '#filesView'], ['library', '#libraryView'], ['files', '#filesView']]) {
    const at = await page.evaluate(([to, host]) => {
      window.KPTURouter.go(to, { source: 'delegated' });
      const el = document.elementFromPoint(Math.round(innerWidth / 2), Math.round(innerHeight / 2));
      return { current: window.KPTURouter.current, inside: !!el?.closest(host), el: el?.id || el?.tagName };
    }, [to, host]);
    expect(at.current).toBe(to);
    expect(at, `${to}: 화면 가운데가 ${host} 안`).toMatchObject({ inside: true });
    await page.waitForTimeout(150);
  }
});
