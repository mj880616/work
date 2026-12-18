// TGSEND2 PR4 ②(요청 #4636, 설계 docs/design/tg-send-2.md 3.5절): '텔레그램 보내기' 장의 [주소록].
// - 줄·⋯·우클릭이 같은 메뉴, 그 자리에서 고치기(읽은 판 그대로일 때만 저장), 뒤로가기 = 고치는 칸 닫기, 삭제 = 휴지통 + 되돌리기·복구.
// - 저장은 이름·별칭·직책·휴지통 칸만 보낸다(텔레그램 아이디·24시간 시각은 보내지 않음). 네트워크 없음(지어낸 서버·이름).
import { appOrigin } from './helpers/test-origin.mjs';
import { test, expect } from '@playwright/test';
import { openSignedIn } from './helpers/session-login.mjs';

const SB = 'https://xmlkxfjeagycwttklxjw.supabase.co/**';
const user = {id: 'tgk-user', email: 'tgk@example.org'}, workspace = {id: 'tgk-workspace', name: 'QA', slug: 'qa'};
const ORG = '10000000-0000-4000-8000-0000000000a1', ONE = '90000000-0000-4000-8000-000000000001', TWO = '90000000-0000-4000-8000-000000000002';

async function boot(page) {
  let seq = 0;
  const stamp = () => `2026-12-18T01:00:0${++seq}.000001+00:00`;
  const person = (id, name, over = {}) => ({id, name, aliases: [], roles: [], tg_name: name, trusted_at: '2026-12-01T00:00:00Z', updated_at: stamp(), deleted_at: null, ...over});
  const state = {patches: [], errors: [], rows: [person(ONE, '가상 위원장', {roles: [{org_id: ORG, title: '위원장'}]}), person(TWO, '가상 새 사람', {trusted_at: new Date(Date.now() + 86400000).toISOString()})]};
  page.on('pageerror', e => state.errors.push(e.message));
  await page.route(SB, async route => {
    const req = route.request(), url = new URL(req.url()), path = url.pathname, method = req.method();
    let data = [];
    if (path === '/auth/v1/token') data = {access_token: 'qa', refresh_token: 'qa-refresh', expires_in: 86400, expires_at: Math.floor(Date.now() / 1000) + 86400, user};
    else if (path === '/auth/v1/user') data = user;
    else if (path === '/rest/v1/rpc/app_my_features') data = ['tg_send'];
    else if (path === '/rest/v1/rpc/app_tg_send_login_check') data = {allowed: true};
    else if (path === '/rest/v1/rpc/app_tg_send_drafts_open') data = {allowed: true, always_app: false, drafts: []};
    else if (path === '/functions/v1/tg-send') data = {ok: true, status: 'connected', display_name: '가상 계정', connected_at: '2026-12-15T03:00:00Z', ready: true};
    else if (path === '/rest/v1/app_suborganizations') data = [{id: ORG, name: '가상지부', active: true}];
    else if (path === '/rest/v1/app_tg_contacts' && method === 'PATCH') {
      const id = url.searchParams.get('id').slice(3), version = url.searchParams.get('updated_at').slice(3), body = JSON.parse(req.postData());
      state.patches.push({id, body});
      const row = state.rows.find(r => r.id === id && r.updated_at === version);
      if (row) { Object.assign(row, body, {updated_at: stamp()}); data = [row]; }
    }
    else if (path === '/rest/v1/app_tg_contacts') data = state.rows;
    else if (path === '/rest/v1/app_workspace_members') data = [{workspace_id: workspace.id, user_id: user.id, role: 'owner'}];
    else if (path === '/rest/v1/app_workspaces') data = [workspace];
    else if (path === '/rest/v1/app_profiles') data = [{user_id: user.id, display_name: 'QA'}];
    else if (path.startsWith('/functions/')) data = {connected: false, enabled: false, tasks: [], events: [], calendars: [], ok: false};
    return route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(data)});
  });
  await openSignedIn(page, appOrigin + '/app/?view=profile&pane=tgsend', user.email);
  const fold = page.locator('[data-tgk-fold]');
  await expect(fold.locator('> summary .sl-sum')).toHaveText('2명', {timeout: 15000});
  await fold.locator('> summary').click();
  return state;
}
const row = (page, id) => page.locator(`[data-tgk="${id}"]`);
const form = page => page.locator('[data-tgk-form]');

test('폰 412: 줄을 눌러 그 자리에서 이름·별칭·직책 고치기, 지난 직책으로, 넘치지 않음', async ({page}) => {
  await page.setViewportSize({width: 412, height: 900});
  const state = await boot(page);
  await expect(row(page, ONE)).toContainText('가상지부 위원장');
  await expect(row(page, TWO)).toContainText('부터 대화에서');
  await row(page, ONE).locator('.sl-label').click();
  await expect(form(page)).toBeVisible();
  await form(page).locator('[data-tgk-aliases]').fill('위원장님, 가상 선배');
  await form(page).locator('[data-tgk-past]').click();
  await form(page).locator('[data-tgk-add]').click();
  await form(page).locator('[data-tgk-title]').fill('고문');
  expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
  await form(page).locator('button[type=submit]').click();
  await expect(form(page)).toHaveCount(0);
  await expect(row(page, ONE)).toContainText('고문 · 전 가상지부 위원장 · 별칭 위원장님, 가상 선배');
  expect(state.patches).toHaveLength(1);
  expect(Object.keys(state.patches[0].body).sort()).toEqual(['aliases', 'name', 'roles']);
  expect(state.errors).toEqual([]);
});

test('다른 곳에서 먼저 바뀐 줄은 덮지 않고 알림, 뒤로가기는 고치는 칸만 닫음 (412px)', async ({page}) => {
  await page.setViewportSize({width: 412, height: 900});
  const state = await boot(page);
  await row(page, ONE).locator('.sl-label').click();
  state.rows[0].updated_at = '2026-12-18T05:00:00.000001+00:00';
  await form(page).locator('[data-tgk-name]').fill('다른 이름');
  await form(page).locator('button[type=submit]').click();
  await expect(form(page).locator('[data-tgk-error]')).toContainText('다른 곳에서 먼저 바뀌었어요');
  expect(state.rows[0].name).toBe('가상 위원장');
  await page.goBack();
  await expect(form(page)).toHaveCount(0);
  await expect(page.locator('#profileView [data-ps-page="tgsend"]')).toBeVisible();
});

test('PC 1280 우클릭과 폰 ⋯는 같은 차례 메뉴, 삭제는 휴지통으로 가고 되돌리기·복구', async ({page}) => {
  await page.setViewportSize({width: 1280, height: 900});
  const state = await boot(page);
  const items = page.locator('#rowMenu [data-row-item]');
  await row(page, ONE).click({button: 'right'});
  await expect(items).toHaveText(['수정', '삭제']);
  await items.nth(1).click();
  await expect(row(page, ONE)).toHaveCount(0);
  await page.locator('#kptuNotice button', {hasText: '되돌리기'}).click();
  await expect(page.locator('[data-tgk] .sl-label')).toHaveText(['가상 위원장', '가상 새 사람']); // 원래 자리로
  await page.setViewportSize({width: 412, height: 900});
  await row(page, ONE).locator('[data-tgk-more]').click();
  await expect(items).toHaveText(['수정', '삭제']);
  await items.nth(1).click();
  await page.locator('[data-tgk-trash] > summary').click();
  await page.locator(`[data-tgk-back="${ONE}"]`).click();
  await expect(row(page, ONE)).toBeVisible();
  await expect(page.locator('[data-tgk-trash]')).toHaveCount(0);
  await expect.poll(() => state.patches.map(p => p.body.deleted_at === null)).toEqual([false, true, false, true]);
  expect(state.errors).toEqual([]);
});
