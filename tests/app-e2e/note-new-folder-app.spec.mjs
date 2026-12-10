import { test, expect } from '@playwright/test';
import { pickInSheet } from './helpers/folder-sheet.mjs';
import { openHome } from './helpers/home-entry.mjs';
import { chooseBasketKind } from './helpers/basket-kind.mjs';

// S66-06 NOTE-폴더고른뒤크게(사용자 11/18, 폰 폴드 접은 화면·폰 앱) → NQ1(2026-12-09, 노트 입력 줄 없앰): 새 노트는 보기 탭 줄
// [+ 새 노트] → 큰 쓰기 창이고, 폴더는 창 [폴더 ▾]에서 고른다. 폴더를 고른 뒤에도 창은 열린 그대로·그 폴더 이름이어야 하고,
// 닫은 뒤 노트 목록은 보던 보기([목록]) 그대로다. 폰 앱 흉내(앱 UA + 가짜 다리)·늦은 뒤로(고르기 창이 닫으며 부르는 history.back()의
// popstate가 400ms 늦게 오는 WebView 가설)에서도 같은 기대. 가짜 자료만 쓴다.
test.use({ hasTouch: true });
const SB = 'https://xmlkxfjeagycwttklxjw.supabase.co';
const U = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
// S66-08: 폰 앱(KPTUAndroid) 흉내 = 앱 UA + 가짜 다리(앱 전용 모듈이 붙는다). 늦은 뒤로 = 고르기 창이 닫으며 부르는 history.back()의
// popstate가 늦게(400ms 뒤) 오는 WebView 가설. 두 경우 모두 지금 코드에서 재현되지 않음을 지키는 시험으로 둔다.
async function fixture(page, width, { app = false, lateBack = false } = {}) {
  await page.setViewportSize({ width, height: 900 });
  if (app) await page.addInitScript(() => {
    Object.defineProperty(navigator, 'userAgent', { get: () => 'Mozilla/5.0 (Linux; Android 14) KPTUAndroid/1' });
    window.KPTUAppShell = { postMessage() {}, addEventListener() {} };
  });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  await openHome(page);
  const row = (id, title, t) => ({ id, workspace_id: 'w', kind: 'note', title, raw_text: title + ' 본문', occurred_at: t, created_at: t, updated_at: t, archived_at: null, ai_export_allowed: true, attachments: [], metadata: {} });
  const rows = [row('n1', '가 노트', '2026-10-16T01:00:00Z'), row('n2', '나 노트', '2026-10-12T01:00:00Z')];
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_notes', r => r.request().method() === 'GET' ? r.fulfill({ json: structuredClone(rows) }) : r.fulfill({ status: 500, json: {} }));
  const folders = [{ id: U(1), workspace_id: 'w', parent_id: null, name: '00. 잊지 말기', sort_order: 1024, created_at: '2026-10-01T00:00:00Z' }, { id: U(2), workspace_id: 'w', parent_id: null, name: '회의', sort_order: 2048, created_at: '2026-10-01T00:00:00Z' }];
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_note_folders', r => r.request().method() === 'GET' ? r.fulfill({ json: structuredClone(folders) }) : r.fulfill({ status: 500, json: {} }));
  await page.route(SB + '/rest/v1/app_record_links?**', r => { const q = new URL(r.request().url()).searchParams; return q.has('note_id') ? r.fulfill({ json: [] }) : r.fallback(); });
  await page.evaluate(() => window.KPTURouter.go('basket'));
  await chooseBasketKind(page, 'note');
  await expect(page.locator('[data-nx-count]')).toHaveText(`노트 · ${rows.length}`);
  if (lateBack) await page.evaluate(() => { const real = history.back.bind(history); history.back = () => { setTimeout(real, 400); }; });
  return { errors };
}
const press = async (page, l, width) => { await expect(l).toBeVisible(); if (width < 761) await l.tap(); else await l.click(); };
async function toList(page, width) {
  await press(page, page.locator('[data-note-view="list"]'), width);
  await expect(page.locator('[data-note-view="list"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-nx-note="n1"]').first()).toBeVisible();
}
const win = page => page.locator('#edWindow');
async function pickInWindow(page, width) {
  await press(page, win(page).locator('[data-edw-folder]'), width);
  // S69-62: [파일] '옮길 곳' 창과 같은 창 — 줄 누르기 = 고르기, [이 폴더로 정하기]로 정한다.
  await pickInSheet(page, ['00. 잊지 말기']);
  await expect(win(page).locator('[data-edw-folder]')).toHaveAttribute('title', '노트 폴더: 00. 잊지 말기');
}

for (const [width, opts, label] of [[412, {}, '폰'], [1280, {}, 'PC'], [344, { app: true }, '폰 앱 흉내'], [412, { lateBack: true }, '늦은 뒤로'], [344, { app: true, lateBack: true }, '폰 앱 흉내 + 늦은 뒤로'], [412, { app: true, lateBack: true }, '폰 앱 흉내 + 늦은 뒤로']]) {
  test(`${label}: [목록]에서 [+ 새 노트] → 창 [폴더 ▾]로 폴더를 골라도 창은 그대로, 닫으면 [목록] 그대로 ${width}`, async ({ page }) => {
    const f = await fixture(page, width, opts);
    await toList(page, width);
    await page.locator('[data-nx-note="n1"]').first().evaluate(el => { el.dataset.nq1 = 'kept'; });
    await page.evaluate(() => { window.__nq1 = 0; addEventListener('kptu:view-changed', () => { window.__nq1++; }); });
    await press(page, page.locator('[data-note-list] [data-note-new]'), width);
    await expect(win(page)).toBeVisible();
    await expect(win(page).locator('[data-edw-folder]')).toHaveAttribute('title', '노트 폴더: 폴더 없음');
    await pickInWindow(page, width);
    await page.waitForTimeout(600); // 늦은 popstate(400ms)가 도착한 뒤를 본다(기다리는 대상이 있는 고정 시간)
    await expect(win(page)).toBeVisible();
    await expect(win(page).locator('[data-edw-folder]')).toHaveAttribute('title', '노트 폴더: 00. 잊지 말기');
    await win(page).locator('[data-edw-cancel]').click();
    await expect(win(page)).toHaveCount(0);
    await expect(page.locator('[data-note-view="list"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('[data-nx-note="n1"][data-nq1="kept"]')).toHaveCount(1);
    expect(await page.evaluate(() => window.__nq1)).toBe(0);
    expect(f.errors).toEqual([]);
  });
}
