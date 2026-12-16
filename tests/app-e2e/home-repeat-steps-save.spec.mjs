import { test, expect } from '@playwright/test';
import { openHome } from './helpers/home-entry.mjs';
import { repeatServer, repeatTrack as T, REPEAT_TODAY as TODAY, gotoRepeatDetail } from './helpers/repeat-server.mjs';
// WALKSAVE(요청 #4506): 걸음 수 칸 저장 바로잡기. 가짜 서버·가짜 이름만 쓴다. 시계 2026-10-06(화) 10:00 KST(openHome 기본).
// - 칸은 그 날짜의 값만 보인다(어제 값을 오늘 칸에 미리 채우지 않음 — 저장 안 된 어제 값이 오늘 값처럼 보이던 원인).
// - 했음인 칩을 다시 누르면 칸이 열린다(전에는 '풀기'로 가 그날 걸음 수까지 지워졌다).
// - [저장] 단추 + '저장됨' 표시(식사 칸 [저장]과 같은 규칙: 누르면 바로 서버 저장, 성공하면 '저장했어요.').
const YESTERDAY = '2026-10-05';
const line = page => page.locator('#journalRoot [data-journal-repeat]');
const chip = (page, name) => line(page).locator('[data-repeat-chip]', { hasText: name });
const sheetBox = page => page.locator('#repeatSheet[open], #repeatPanel');
const stepsOn = (s, day) => s.checks.find(c => c.track_id === 's' && c.day === day);
const TRACKS = [
  T('s', '걷기', { fields: { number_unit: '보', goal: { num: 10000 } } }),
  T('m', '명상', { fields: { minutes: true }, sort: 1 }),
];

async function boot(page, width, height, opts = {}) {
  await page.setViewportSize({ width, height });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const srv = repeatServer(page, opts);
  const home = await openHome(page, { repeatLine: true, beforeLoad: srv.install });
  await expect(page.locator('#journalRoot [data-journal-date]')).toHaveCount(7);
  return { ...srv, home, errors };
}

for (const [width, height] of [[412, 915], [1280, 900]]) {
  test(`${width}: 걸음 수 — 오늘 칸은 빈칸, [저장]·저장됨, 새로 불러와도 오늘 값, 칩 다시 누름이 기록을 지우지 않음, 어제 칸과 섞이지 않음`, async ({ page }) => {
    const f = await boot(page, width, height, { tracks: TRACKS, checks: [{ track_id: 's', day: YESTERDAY, num: 8000 }, { track_id: 'm', day: YESTERDAY, minutes: 20 }] });
    await chip(page, '걷기').click();
    const field = line(page).locator('[data-repeat-field="s"]');
    const num = field.locator('[data-repeat-input="num"]');
    await expect(num).toHaveValue(''); // 어제 8000이 따라오지 않는다
    await expect(field).not.toContainText('10월'); // 오늘 칸에는 날짜 글자 없음
    await num.fill('6500');
    await field.locator('[data-repeat-save]').click();
    await expect.poll(() => stepsOn(f.state, TODAY)?.num).toBe(6500);
    await expect(field.locator('[data-repeat-saved]')).toHaveText('저장됨');
    await expect(page.getByText('저장했어요.')).toBeVisible();
    expect(stepsOn(f.state, YESTERDAY).num).toBe(8000);

    // 새로 불러와도 오늘 값. 했음인 칩을 다시 누르면 칸이 열린다(지우지 않음).
    await page.reload();
    await expect(chip(page, '걷기')).toHaveAttribute('aria-pressed', 'true');
    await chip(page, '걷기').click();
    await expect(num).toHaveValue('6500');
    expect(f.state.calls.filter(c => c.method === 'DELETE')).toEqual([]);
    expect(stepsOn(f.state, TODAY)?.num).toBe(6500);

    // 고친 값을 [저장] 없이 칩으로 닫아도 그 값이 저장된다(칸을 떠나는 길 어느 것이든).
    await num.fill('7000');
    await chip(page, '걷기').click();
    await expect(field).toHaveCount(0);
    await expect.poll(() => stepsOn(f.state, TODAY)?.num).toBe(7000);
    await expect(chip(page, '걷기')).toHaveAttribute('aria-pressed', 'true');

    // 어제로 바꿔 넣어도 오늘과 섞이지 않는다. 지난 날 칸에는 그 날짜가 보인다.
    await page.locator('#journalRoot [data-journal-date="2026-10-05"]').click();
    await chip(page, '걷기').click();
    await expect(num).toHaveValue('8000');
    await expect(field).toContainText('10월 5일');
    await num.fill('9100');
    await field.locator('[data-repeat-save]').click();
    await expect.poll(() => stepsOn(f.state, YESTERDAY)?.num).toBe(9100);
    expect(stepsOn(f.state, TODAY).num).toBe(7000);
    await page.locator(`#journalRoot [data-journal-date="${TODAY}"]`).click();
    await expect(num).toHaveValue('7000'); // 열린 칸은 날을 바꾸면 그 날의 값으로 다시 그려진다
    await expect(field).not.toContainText('10월');

    // 같은 부품을 쓰는 다른 숫자 칸(명상 분)도 같다: 오늘 칸에 어제 20분이 따라오지 않는다.
    await chip(page, '명상').click();
    await expect(line(page).locator('[data-repeat-field="m"] [data-repeat-input="minutes"]')).toHaveValue('');
    expect(f.errors).toEqual([]);
  });
}

test('412: 습관 화면 걷기 세부 — 날짜 칸도 같은 [저장]·저장됨, 고른 날짜만 바뀜', async ({ page }) => {
  const f = await boot(page, 412, 915, { tracks: TRACKS, checks: [{ track_id: 's', day: YESTERDAY, num: 8000 }, { track_id: 's', day: TODAY, num: 3000 }] });
  await line(page).locator('[data-repeat-open]').click();
  const sheet = sheetBox(page);
  await gotoRepeatDetail(sheet, 's');
  await sheet.locator('[data-repeat-track="s"][data-repeat-day="2026-10-05"]').click();
  const pick = sheet.locator('[data-repeat-pick-panel="s"]');
  const num = pick.locator('[data-repeat-input="num"]');
  await expect(num).toHaveValue('8000');
  await num.fill('8800');
  await pick.locator('[data-repeat-save]').click();
  await expect.poll(() => stepsOn(f.state, YESTERDAY)?.num).toBe(8800);
  await expect(pick.locator('[data-repeat-saved]')).toHaveText('저장됨');
  expect(stepsOn(f.state, TODAY).num).toBe(3000);
  expect(f.errors).toEqual([]);
});
