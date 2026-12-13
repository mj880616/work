import { test, expect } from '@playwright/test';
import { openHome } from './helpers/home-entry.mjs';
import { repeatServer, repeatTrack as T, repeatEntry as E, gotoRepeatDetail } from './helpers/repeat-server.mjs';
// HAB-모양바꾸기(요청 #4270, 설계 docs/design/repeat-tracks.md 2-2·3·13절 3판):
// ① [수정]에서 모양 바꾸기 — 기록 줄 없으면 바로, 있으면 확인 한 번 → 그 줄 휴지통 + 바뀜(취소면 그대로), 알림 [되돌리기].
// ② 음주 = 기록만 — [수정]에 주기 고르기 없음, 시트·줄에 목표·연속 숫자 없음(옛 서버 값이 '주 2회'여도).
// 가짜 서버(helpers/repeat-server.mjs, 서버 함수 흉내 포함)·가짜 이름만. 시계 2026-10-06(화) 10:00 KST.
const line = page => page.locator('#journalRoot [data-journal-repeat]');
const sheetBox = page => page.locator('#repeatSheet[open], #repeatPanel');
const item = (page, id) => sheetBox(page).locator(`[data-repeat-item="${id}"]`);
const rpc = s => s.calls.filter(c => c.path.endsWith('/rpc/app_repeat_track_reshape'));
const trackPatches = s => s.calls.filter(c => c.method === 'PATCH' && c.path.endsWith('/app_repeat_tracks'));
const noOverflow = page => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth <= 1);
const ask = page => page.locator('.kptu-ask');
const SETS = { exercise: '가상 종목', sets: [{ kg: 20, reps: 10 }] };

async function boot(page, width, height, opts) {
  await page.setViewportSize({ width, height });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const srv = repeatServer(page, opts);
  const home = await openHome(page, { repeatLine: true, beforeLoad: srv.install });
  await expect(line(page).locator('[data-repeat-chip]').first()).toBeVisible();
  await line(page).locator('[data-repeat-open]').click();
  await expect(sheetBox(page)).toBeVisible();
  return { ...srv, home, errors };
}

for (const [width, height] of [[412, 915], [1280, 900]]) {
  test(`${width}: 기록 줄 없는 챙길 것 — [수정]에서 모양을 바로 바꿈(확인 없음), 주기 기본값이 따라오고 '했음'은 그대로`, async ({ page }) => {
    const f = await boot(page, width, height, { tracks: [T('g', '가상 운동', { fields: { minutes: true } })], checks: [{ track_id: 'g', day: '2026-10-05', minutes: 20 }] });
    await gotoRepeatDetail(sheetBox(page), 'g');
    await item(page, 'g').locator('[data-repeat-edit=\"g\"]').click();
    const form = sheetBox(page).locator('[data-repeat-form]');
    await expect(form.locator('[data-repeat-shape]')).toHaveCount(5);
    await expect(form.locator('[data-repeat-shape="check"]')).toHaveAttribute('aria-pressed', 'true');
    await form.locator('[data-repeat-shape="sets"]').click();
    await expect(form.locator('[data-repeat-cadence="weekly_n"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(form.locator('[data-repeat-fieldkey]')).toHaveCount(0); // 세트에는 체크 기록 칸이 없다
    expect(await noOverflow(page)).toBe(true);
    await form.locator('[data-repeat-form-save]').click();
    await expect(sheetBox(page).locator('[data-repeat-form]')).toHaveCount(0);
    await expect(ask(page)).toHaveCount(0);
    expect(rpc(f.state)).toHaveLength(1);
    expect(rpc(f.state)[0].body).toMatchObject({ p_track_id: 'g', p_shape: 'sets', p_cadence: 'weekly_n', p_per_week: 3, p_fields: {}, p_trash: null });
    expect(trackPatches(f.state)).toEqual([]); // 모양은 표 고치기가 아니라 서버 함수 하나로만
    expect(f.state.tracks[0]).toMatchObject({ shape: 'sets', cadence: 'weekly_n', per_week: 3 });
    expect(f.state.checks).toHaveLength(1);
    await expect(item(page, 'g').locator('.hrp-mini').first()).toHaveText('주 3회 · 무게·횟수');
    expect(f.errors).toEqual([]);
  });

  test(`${width}: 기록 줄 있는 챙길 것 — 확인 한 번, 취소면 그대로 / 확인하면 그 줄 휴지통 + 바뀜, [되돌리기]로 둘 다 돌아옴`, async ({ page }) => {
    const f = await boot(page, width, height, {
      tracks: [T('w', '가상 웨이트', { shape: 'sets', cadence: 'weekly_n', per_week: 3 })],
      entries: [E('x1', 'w', '2026-10-05', 'sets', SETS), E('x2', 'w', '2026-10-06', 'sets', SETS)],
      checks: [{ track_id: 'w', day: '2026-10-05' }, { track_id: 'w', day: '2026-10-06' }],
    });
    const form = sheetBox(page).locator('[data-repeat-form]');
    await gotoRepeatDetail(sheetBox(page), 'w');
    await item(page, 'w').locator('[data-repeat-edit=\"w\"]').click();
    await form.locator('[data-repeat-shape="check"]').click();
    await expect(form.locator('[data-repeat-cadence="daily"]')).toHaveAttribute('aria-pressed', 'true');
    await form.locator('[data-repeat-form-save]').click();
    await expect(ask(page)).toBeVisible();
    await expect(ask(page)).toContainText('기록 2줄');
    await expect(ask(page)).toContainText('휴지통');
    // 취소: 아무것도 안 바뀜(서버는 묻기만 했음), 고치기 칸은 열린 그대로.
    await ask(page).getByRole('button', { name: '취소' }).click();
    await expect(ask(page)).toHaveCount(0);
    expect(f.state.tracks[0].shape).toBe('sets');
    expect(f.state.entries.filter(e => !e.deleted_at)).toHaveLength(2);
    expect(rpc(f.state).map(c => c.body.p_trash)).toEqual([null]);
    await expect(form).toBeVisible();
    // 다시 저장 → 확인 → 휴지통 + 바뀜.
    await form.locator('[data-repeat-form-save]').click();
    await ask(page).getByRole('button', { name: '휴지통으로 보내고 바꾸기' }).click();
    await expect(sheetBox(page).locator('[data-repeat-form]')).toHaveCount(0);
    expect(rpc(f.state).map(c => c.body.p_trash)).toEqual([null, null, 2]);
    expect(f.state.tracks[0]).toMatchObject({ shape: 'check', cadence: 'daily' });
    expect(f.state.entries.filter(e => !e.deleted_at)).toHaveLength(0);
    expect(f.state.checks).toHaveLength(2); // '했음'은 그대로
    await expect(item(page, 'w').locator('.hrp-mini').first()).toHaveText('매일');
    const notice = page.locator('.kptu-notice').filter({ hasText: '기록 방식을 했다·안 했다만(으)로 바꿨어요' });
    await expect(notice).toContainText('기록 2줄은 휴지통으로 보냈어요');
    await notice.getByRole('button', { name: '되돌리기' }).click();
    await expect.poll(() => f.state.tracks[0].shape).toBe('sets');
    expect(f.state.tracks[0]).toMatchObject({ cadence: 'weekly_n', per_week: 3 });
    expect(f.state.entries.filter(e => !e.deleted_at)).toHaveLength(2);
    await expect(item(page, 'w').locator('.hrp-mini').first()).toHaveText('주 3회 · 무게·횟수');
    expect(trackPatches(f.state)).toEqual([]);
    expect(await noOverflow(page)).toBe(true);
    expect(f.errors).toEqual([]);
  });

  test(`${width}: 음주 = 기록만 — 옛 '주 2회' 음주도 목표·연속 숫자 없이 합계만, [수정]에 주기 고르기 없음`, async ({ page }) => {
    // 옛 화면이 만든 '주 2회' 음주: 지난주·이번 주 모두 2번 = 고치기 전에는 '이번 주 2/2 · 연속 2주 채움'이 그려졌다.
    const days = ['2026-09-28', '2026-09-29', '2026-10-05', '2026-10-06'];
    const f = await boot(page, width, height, {
      tracks: [T('d', '음주', { shape: 'drink', cadence: 'weekly_n', per_week: 2 }), T('c', '가상 체크', { sort: 1 })],
      checks: days.map(day => ({ track_id: 'd', day })),
      entries: days.map((day, i) => E('d' + i, 'd', day, 'drink', { items: [{ type: 'beer', unit: 'glass', n: 1 }] })),
    });
    const card = sheetBox(page).locator('[data-repeat-card-item="d"]'); // HABITCARD: 시트 첫 화면 = 카드 목록(머리 줄은 카드 머리)
    const head = card.locator('.hrp-card-head');
    await expect(head.locator('.hrp-mini')).toHaveText('정하지 않음 · 마신 술');
    await expect(head.locator('.hrp-stat')).toHaveText('이번 주 2일 · 최근 30일 4일');
    await expect(head).not.toContainText(/주 2회|\d+\/\d+|연속|채움|목표/);
    await expect(card.locator('.hrp-nums')).not.toContainText(/주 2회|\d+\/\d+|연속|채움|목표/);
    // 줄 머리 n/m에 음주는 세지 않는다(기록만) — 가상 체크 하나만 해야 할 것.
    await expect(line(page).locator('[data-repeat-count]')).toHaveCount(0);
    await gotoRepeatDetail(sheetBox(page), 'd');
    await item(page, 'd').locator('[data-repeat-edit=\"d\"]').click();
    const form = sheetBox(page).locator('[data-repeat-form]');
    await expect(form.locator('[data-repeat-cadence]')).toHaveCount(0);
    await expect(form.locator('[data-repeat-per]')).toHaveCount(0);
    await expect(form.locator('[data-repeat-wd]')).toHaveCount(0);
    await expect(form.locator('[data-repeat-cadence-fixed]')).toContainText('정하지 않음');
    // 이름만 고쳐 저장해도 서버로 가는 주기는 '기록만'(옛 주 n회 값을 다시 보내지 않음).
    await form.locator('[data-repeat-name]').fill('가상 음주');
    await form.locator('[data-repeat-form-save]').click();
    await expect.poll(() => trackPatches(f.state).length).toBe(1);
    expect(trackPatches(f.state)[0].body).toMatchObject({ name: '가상 음주', cadence: 'log', per_week: null, weekdays: null });
    // 다른 모양을 음주로 바꿀 때도 주기 고르기가 사라지고 '기록만'으로 간다.
    await gotoRepeatDetail(sheetBox(page), 'c');
    await item(page, 'c').locator('[data-repeat-edit=\"c\"]').click();
    await form.locator('[data-repeat-shape="drink"]').click();
    await expect(form.locator('[data-repeat-cadence]')).toHaveCount(0);
    await form.locator('[data-repeat-form-save]').click();
    await expect.poll(() => rpc(f.state).length).toBe(1);
    expect(rpc(f.state)[0].body).toMatchObject({ p_shape: 'drink', p_cadence: 'log', p_per_week: null, p_weekdays: null });
    expect(await noOverflow(page)).toBe(true);
    expect(f.errors).toEqual([]);
  });
}
