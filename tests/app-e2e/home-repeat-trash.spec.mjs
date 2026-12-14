import { test, expect } from '@playwright/test';
import { openHome } from './helpers/home-entry.mjs';
import { repeatServer, repeatTrack as T, repeatEntry as E, gotoRepeatDetail } from './helpers/repeat-server.mjs';
// HAB-지우기(요청 #4285, 설계 docs/design/repeat-tracks.md 14절): 꾸준히 [수정] 창 '그만 챙기기' 옆 [삭제].
// ① [삭제] = 묻지 않고 서버 함수 하나(app_repeat_track_trash) → 그 항목과 '했음'·기록 줄이 함께 숨음, 알림 [되돌리기]로 돌아옴.
// ② 시트 맨 아래 접힌 '휴지통 N'(공용 휴지통 부품): 되살리기·영구 삭제(확인 한 번, 딸린 줄까지). '그만 챙기기'는 그대로.
// ③ 서버에 아직 휴지통 종류가 없으면(DB 적용 전) [삭제]·휴지통 줄 모두 없음. 기기 저장 없음.
// 가짜 서버(helpers/repeat-server.mjs, 서버 함수·휴지통 흉내 포함)·가짜 이름만. 시계 2026-10-06(화) 10:00 KST.
const line = page => page.locator('#journalRoot [data-journal-repeat]');
const sheetBox = page => page.locator('#repeatSheet[open], #repeatPanel');
const item = (page, id) => sheetBox(page).locator(`[data-repeat-item="${id}"]`);
const card = (page, id) => sheetBox(page).locator(`[data-repeat-card-item="${id}"]`); // HABITCARD: 시트 첫 화면 = 카드 목록
const trashBox = page => sheetBox(page).locator('[data-repeat-trash]');
const calls = (s, fn) => s.calls.filter(c => c.path.endsWith('/rpc/' + fn));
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
  test(`${width}: [수정]의 [삭제] — 묻지 않고 휴지통으로(항목·했음·기록 줄 함께), 알림 [되돌리기]로 모두 돌아옴, [그만 챙기기]는 그대로`, async ({ page }) => {
    const f = await boot(page, width, height, {
      tracks: [T('a', '가상 걷기'), T('w', '가상 웨이트', { shape: 'sets', cadence: 'weekly_n', per_week: 3, sort: 1 })],
      checks: [{ track_id: 'a', day: '2026-10-05' }, { track_id: 'a', day: '2026-10-06' }, { track_id: 'w', day: '2026-10-05' }],
      entries: [E('x1', 'w', '2026-10-05', 'sets', SETS)],
    });
    await expect(trashBox(page).locator('summary')).toHaveText('휴지통 0');
    await gotoRepeatDetail(sheetBox(page), 'w');
    await item(page, 'w').locator('[data-repeat-edit=\"w\"]').click();
    const form = sheetBox(page).locator('[data-repeat-form]');
    const acts = form.locator('.hrp-form-acts');
    await expect(acts.getByRole('button', { name: '그만 챙기기' })).toBeVisible();
    await expect(acts.getByRole('button', { name: '삭제', exact: true })).toBeVisible();
    expect(await noOverflow(page)).toBe(true);
    await acts.getByRole('button', { name: '삭제', exact: true }).click();
    await expect(ask(page)).toHaveCount(0); // 되살릴 수 있으므로 묻지 않는다
    await expect(sheetBox(page).locator('[data-repeat-form]')).toHaveCount(0);
    await expect(item(page, 'w')).toHaveCount(0);
    await expect(sheetBox(page).locator('[data-repeat-card-item="w"]')).toHaveCount(0); // 세부는 카드 목록으로 돌아가고 그 카드도 없다
    await expect(line(page).locator('[data-repeat-chip="w"]')).toHaveCount(0);
    expect(calls(f.state, 'app_repeat_track_trash').map(c => c.body)).toEqual([{ p_track_id: 'w' }]);
    // 서버는 지우지 않고 표시만(딸린 줄은 그대로 남아 함께 숨음). 표 고치기·지우기 요청은 없다.
    expect(f.state.tracks.find(t => t.id === 'w').deleted_at).toBeTruthy();
    expect(f.state.entries).toHaveLength(1);
    expect(f.state.calls.filter(c => c.path.endsWith('/app_repeat_tracks') && c.method !== 'GET')).toEqual([]);
    await expect(trashBox(page).locator('summary')).toHaveText('휴지통 1');
    const notice = page.locator('.kptu-notice').filter({ hasText: '휴지통으로 옮겼어요' });
    await expect(notice).toContainText('가상 웨이트');
    await notice.getByRole('button', { name: '되돌리기' }).click();
    await expect(sheetBox(page).locator('[data-repeat-card-item="w"]')).toBeVisible();
    await expect(line(page).locator('[data-repeat-chip="w"]')).toBeVisible();
    expect(calls(f.state, 'app_trash_restore').map(c => c.body)).toEqual([{ p_kind: 'repeat_track', p_id: 'w' }]);
    expect(f.state.tracks.find(t => t.id === 'w').deleted_at).toBeNull();
    await expect(trashBox(page).locator('summary')).toHaveText('휴지통 0');
    // 남은 항목은 건드리지 않음.
    await expect(sheetBox(page).locator('[data-repeat-card-item="a"]')).toBeVisible();
    expect(f.errors).toEqual([]);
  });

  test(`${width}: 시트 맨 아래 '휴지통 N' — 펼쳐 되살리기, 영구 삭제는 확인 한 번(취소면 그대로) 뒤 항목·했음·기록 줄까지`, async ({ page }) => {
    const f = await boot(page, width, height, {
      tracks: [T('a', '가상 걷기')],
      trashed: [T('o', '지운 가상 체크', { deleted_at: '2026-10-05T01:00:00.000Z' }), T('s', '지운 가상 운동', { shape: 'sets', cadence: 'weekly_n', per_week: 2, deleted_at: '2026-10-04T01:00:00.000Z' })],
      checks: [{ track_id: 'a', day: '2026-10-06' }, { track_id: 'o', day: '2026-10-05' }, { track_id: 's', day: '2026-10-04' }, { track_id: 's', day: '2026-10-03' }],
      entries: [E('y1', 's', '2026-10-04', 'sets', SETS)],
    });
    // 휴지통 항목·그 줄은 목록·줄 어디에도 안 보인다.
    await expect(card(page, 'o')).toHaveCount(0);
    await expect(line(page).locator('[data-repeat-chip="o"]')).toHaveCount(0);
    const box = trashBox(page);
    await expect(box.locator('summary')).toHaveText('휴지통 2');
    await box.locator('summary').click();
    const rows = box.locator('[data-tr-row]');
    await expect(rows).toHaveCount(2);
    await expect(rows.first()).toContainText('지운 가상 체크'); // 최근에 지운 것이 위
    await expect(box.locator('[data-tr-auto]')).toHaveText('30일 지나면 저절로 삭제돼요');
    expect(await noOverflow(page)).toBe(true);
    // 되살리기.
    await box.getByRole('button', { name: '되살리기: 지운 가상 체크' }).click();
    await expect(card(page, 'o')).toBeVisible();
    await expect(rows).toHaveCount(1);
    await expect(box.locator('summary')).toHaveText('휴지통 1');
    expect(f.state.tracks.find(t => t.id === 'o').deleted_at).toBeNull();
    // 영구 삭제: 취소면 그대로.
    await box.getByRole('button', { name: '영구 삭제: 지운 가상 운동' }).click();
    await expect(ask(page)).toContainText('지운 가상 운동');
    await expect(ask(page)).toContainText('기록 2일');
    await ask(page).getByRole('button', { name: '취소' }).click();
    expect(calls(f.state, 'app_trash_purge')).toEqual([]);
    await box.getByRole('button', { name: '영구 삭제: 지운 가상 운동' }).click();
    await ask(page).getByRole('button', { name: '영구 삭제' }).click();
    await expect(box.locator('summary')).toHaveText('휴지통 0');
    expect(calls(f.state, 'app_trash_purge').map(c => c.body)).toEqual([{ p_kind: 'repeat_track', p_id: 's' }]);
    expect(f.state.tracks.map(t => t.id).sort()).toEqual(['a', 'o']);
    expect(f.state.checks.filter(c => c.track_id === 's')).toEqual([]);
    expect(f.state.entries).toEqual([]);
    await expect(box.locator('[data-nxt-empty]')).toHaveText('휴지통 비어 있음');
    expect(f.errors).toEqual([]);
  });
}

test('서버에 꾸준히 휴지통이 아직 없으면(DB 적용 전) [삭제]·휴지통 줄 없음 — [그만 챙기기]는 그대로', async ({ page }) => {
  const f = await boot(page, 412, 915, { tracks: [T('a', '가상 걷기')], trash: false });
  await expect.poll(() => f.state.trashReads).toBeGreaterThan(0);
  await gotoRepeatDetail(sheetBox(page), 'a');
  await item(page, 'a').locator('[data-repeat-edit=\"a\"]').click();
  const acts = sheetBox(page).locator('[data-repeat-form] .hrp-form-acts');
  await expect(acts.getByRole('button', { name: '그만 챙기기' })).toBeVisible();
  await expect(acts.getByRole('button', { name: '삭제', exact: true })).toHaveCount(0);
  await expect(trashBox(page)).toHaveCount(0);
  expect(calls(f.state, 'app_repeat_track_trash')).toEqual([]);
  expect(f.errors).toEqual([]);
});

test('[삭제] 서버 실패 — 화면에서 먼저 뺐던 항목·했음이 제자리로 돌아오고 실패 알림, 휴지통에는 없음', async ({ page }) => {
  const f = await boot(page, 412, 915, { tracks: [T('a', '가상 걷기'), T('b', '가상 물', { sort: 1 })], checks: [{ track_id: 'a', day: '2026-10-06' }], trashFail: true });
  await expect(line(page).locator('[data-repeat-chip="a"]')).toHaveAttribute('aria-pressed', 'true');
  await gotoRepeatDetail(sheetBox(page), 'a');
  await item(page, 'a').locator('[data-repeat-edit=\"a\"]').click();
  await sheetBox(page).locator('[data-repeat-form] .hrp-form-acts').getByRole('button', { name: '삭제', exact: true }).click();
  await expect(page.locator('.kptu-notice').filter({ hasText: '습관을 삭제하지 못했어요' })).toBeVisible();
  await expect(card(page, 'a')).toBeVisible(); // 빼는 동안 세부는 카드 목록으로 돌아가고, 실패하면 그 카드가 제자리로 돌아온다
  await expect(line(page).locator('[data-repeat-chip="a"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(sheetBox(page).locator('[data-repeat-card-item]').first()).toHaveAttribute('data-repeat-card-item', 'a'); // 순서도 제자리
  expect(f.state.tracks.find(t => t.id === 'a').deleted_at).toBeNull();
  await expect(trashBox(page).locator('summary')).toHaveText('휴지통 0');
  expect(f.errors).toEqual([]);
});

