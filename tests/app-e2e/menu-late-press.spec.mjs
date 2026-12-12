// FIX-main시험 #3332: 폰 [메뉴] 창의 [노트] 줄 누르기는 창을 닫는 뒤로가기가 끝난 뒤에 화면을 바꾼다(topbar-actions.js).
// 그 뒤로가기가 늦게 오는 사이 사람이 노트 하나를 열었으면, 늦게 도착한 [노트] 누르기가 막 연 노트를 닫으면 안 된다(나중 누르기가 이긴다).
// main 시험에서 '새로 불러온 노트 화면 → [메뉴] › [노트] → 노트 줄 누르기' 뒤 노트 글이 사라졌다(select-bar-highlight-screens.spec.mjs).
// 여기서는 뒤로가기를 받은 뒤의 [노트] 다시 누르기(popstate 한 번 받기)를 일부러 늦춰 그 차례를 늘 만든다. 글·이름은 모두 예시, 서버는 흉내.
import { test, expect } from '@playwright/test';
import { openHome } from './helpers/home-entry.mjs';
import { chooseBasketKind } from './helpers/basket-kind.mjs';

// NAV-잊지말기홈맨아래: [메뉴] 창에 [노트] 줄이 있는 저장 순서(운영자 저장값의 잊지 말기 자리에는 이제 [노트]가 하단바로 올라가므로 이 시험은 노트를 위 메뉴에 둔 순서로 연다).
const NOTE_IN_SHEET = { bar: ['home', 'calendar', 'team'], rest: ['note', 'files', 'photos', 'read', 'bottom'] };
const SB = 'https://xmlkxfjeagycwttklxjw.supabase.co';
const NOTE = 'd7090000-0000-4000-8000-000000000001';

async function noteServer(page) {
  const note = { id: NOTE, workspace_id: 'w', kind: 'note', title: '예시 노트 하나', raw_text: '첫 문단은 배경이에요.\n\n둘째 문단은 짚을 점이에요.', occurred_at: '2026-11-20T00:00:00Z', created_at: '2026-11-20T00:00:00Z', updated_at: '2026-11-20T00:00:00Z', archived_at: null, ai_export_allowed: true, attachments: [], metadata: {} };
  await page.route(u => u.origin === SB && u.pathname.startsWith('/rest/v1/'), r => {
    const req = r.request(), u = new URL(req.url()), table = u.pathname.slice('/rest/v1/'.length), q = u.searchParams, id = (q.get('id') || '').replace(/^eq\./, '');
    if (table === 'app_notes' && req.method() === 'GET') return r.fulfill({ json: [note].filter(x => (!q.get('kind') || 'eq.' + x.kind === q.get('kind')) && (!id || x.id === id)).map(x => structuredClone(x)) });
    if (table === 'app_note_folders' || table === 'app_note_comments' || table === 'app_record_links' || table === 'app_news_highlights') return req.method() === 'GET' ? r.fulfill({ json: [] }) : r.fulfill({ status: 201, json: [] });
    if (table.startsWith('app_now_') || table.startsWith('app_news_') || table.startsWith('app_outside_') || table === 'app_reading_items') return req.method() === 'GET' ? r.fulfill({ json: [] }) : r.fulfill({ status: 201, json: [] });
    return r.fallback();
  });
}

test('폰 390: [메뉴] › [내 프로필]의 뒤로가기가 늦게 와도, 그 사이 연 노트는 닫히지 않는다', async ({ page }) => {
  test.setTimeout(90000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.setViewportSize({ width: 390, height: 900 });
  await openHome(page, { menuLayout: NOTE_IN_SHEET });
  await noteServer(page);
  await page.evaluate(() => window.KPTURouter.go('basket'));
  await chooseBasketKind(page, 'note');
  await expect(page.locator(`#basketView [data-note-row="${NOTE}"]`).first()).toBeVisible();

  // 노트 쪽에서 새로 불러온다(주소가 노트 쪽을 되살림).
  await page.reload();
  await expect(page.locator('#appView')).toBeVisible();
  const row = page.locator(`#basketView [data-note-row="${NOTE}"]`).first();
  await expect(row).toBeVisible();
  await expect(page.locator('#basketView')).toHaveAttribute('data-kind', 'note');

  // 창을 닫는 뒤로가기를 받은 뒤 할 일(한 번만 받는 popstate)을 늦춘다 — 바쁜 폰에서 그 일이 늦게 도는 것과 같다. 화면 주소 처리는 그대로.
  await page.evaluate(() => {
    const add = window.addEventListener.bind(window);
    window.addEventListener = (type, fn, opts) => (type === 'popstate' && opts && opts.once ? add(type, e => setTimeout(() => fn(e), 1200), opts) : add(type, fn, opts));
  });
  const menuTab = page.locator('#mobileMenuTab:visible').first();
  await menuTab.click();
  // MENU-폰막대(요청 4123번): [메뉴] 창에는 메뉴 줄이 없어(모두 하단바) 창의 줄 [내 프로필]로 본다 — 같은 '창 닫고 나서 누르기' 길(topbar-actions.js).
  const sheetRow = page.locator('#mobileMenu:not([hidden]) [data-profile-open]');
  await sheetRow.click();
  await expect(page.locator('#mobileMenu')).toBeHidden();
  // 늦은 할 일이 돌기 전에 노트 하나를 연다.
  await row.click();
  const read = page.locator('#basketView [data-basket-read-text]');
  await expect(read).toContainText('둘째 문단');
  // 늦은 할 일이 돈 뒤에도 연 노트 그대로.
  await page.waitForTimeout(2000);
  await expect(read).toContainText('둘째 문단');
  await expect(page.locator('#profileView')).toHaveCount(0);
  expect(errors).toEqual([]);
});
