import { test, expect } from '@playwright/test';
import { openHome } from './helpers/home-entry.mjs';
import { repeatServer, repeatTrack as T, REPEAT_TODAY as TODAY, gotoRepeatDetail } from './helpers/repeat-server.mjs';
// STEPNUM(요청 #4707): 숫자 칸이 있는 체크(걸음 수 등)는 '했음' 단추 없이 숫자가 곧 그날 기록이다.
// 날짜·칩을 누르면 바로 숫자 칸, 저장하면 기록됨, 비우면 풀림(되돌리기). 단순 체크는 그대로. 가짜 서버·가짜 이름만. 시계 2026-10-06(화).
const PAST = '2026-10-02';
const line = page => page.locator('#journalRoot [data-journal-repeat]');
const chip = (page, name) => line(page).locator('[data-repeat-chip]', { hasText: name });
const sheetBox = page => page.locator('#repeatSheet[open], #repeatPanel');
const on = (f, id, day) => f.state.checks.filter(c => c.track_id === id && c.day === day);
const writes = f => f.state.calls.filter(c => c.method !== 'GET');
const cell = (sheet, day) => sheet.locator(`[data-repeat-track="s"][data-repeat-day="${day}"]`);
const TRACKS = [
  T('s', '걷기', { fields: { number_unit: '보', goal: { num: 10000 } } }),
  T('c', '책 읽기', { sort: 1 }),
  T('m', '명상', { fields: { minutes: true }, sort: 2 }),
];
async function boot(page, width, height, opts = {}) {
  await page.setViewportSize({ width, height });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const srv = repeatServer(page, { tracks: TRACKS, ...opts });
  await openHome(page, { repeatLine: true, beforeLoad: srv.install });
  await expect(line(page).locator('[data-repeat-chip]')).toHaveCount((opts.tracks || TRACKS).length);
  return { ...srv, errors };
}
async function openSteps(page) {
  await line(page).locator('[data-repeat-open]').click();
  const sheet = sheetBox(page);
  await gotoRepeatDetail(sheet, 's');
  return { sheet, pick: sheet.locator('[data-repeat-pick-panel="s"]'), num: sheet.locator('[data-repeat-pick-panel="s"] [data-repeat-input="num"]') };
}

for (const [width, height] of [[412, 915], [1280, 900]]) {
  test(`${width}: 걷기 날짜 누르면 바로 걸음 수 칸 — 적으면 달력·막대에 숫자, 지우면 풀림·되돌리기, 단순 체크는 그대로`, async ({ page }) => {
    const f = await boot(page, width, height);
    const { sheet, pick, num } = await openSteps(page);
    await cell(sheet, PAST).click();
    await expect(num).toBeVisible();
    await expect(num).toHaveValue('');
    await expect(pick.locator('[data-repeat-pick-do],[data-repeat-pick-undo]')).toHaveCount(0);
    await expect(pick).not.toContainText('했음');
    expect(writes(f)).toEqual([]); // 날짜를 누른 것만으로 기록되지 않는다
    await num.fill('7200');
    await pick.locator('[data-repeat-save]').click();
    await expect.poll(() => on(f, 's', PAST)).toMatchObject([{ num: 7200 }]);
    expect(writes(f).length).toBe(1);
    await expect(pick.locator('[data-repeat-saved]')).toHaveText('저장됨');
    await expect(cell(sheet, PAST).locator('b')).toHaveText('7,200');
    await expect(sheet.locator('.hv-bars').first().locator('.hv-bar:not(.hv-none)')).toHaveCount(1); // 7일 막대에 그날 막대 하나
    await expect(sheet.locator('.hv-detail-body')).toContainText('7,200보'); // 판단 줄 지난 7일 평균
    await expect(pick.locator('[data-repeat-pick-note]')).toHaveCount(1); // 기록이 생기면 [노트로]도

    // 숫자를 친 뒤 [저장] 없이 바로 다른 날짜를 눌러도 저장되고 그 누름도 먹는다.
    await num.fill('7300');
    await cell(sheet, '2026-10-03').click();
    await expect(pick.locator('[data-repeat-pick-day]')).toHaveText('10월 3일');
    await expect(num).toHaveValue('');
    await expect.poll(() => on(f, 's', PAST)[0]?.num).toBe(7300);

    // 비워서 저장 = 기록 풀림, [되돌리기] = 그 값 그대로.
    await cell(sheet, PAST).click();
    await expect(num).toHaveValue('7300');
    await num.fill('');
    await pick.locator('[data-repeat-save]').click();
    await expect.poll(() => on(f, 's', PAST)).toEqual([]);
    await expect(cell(sheet, PAST).locator('b')).toHaveCount(0);
    await expect(pick.locator('[data-repeat-pick-note]')).toHaveCount(0);
    await page.getByRole('button', { name: '되돌리기' }).click();
    await expect.poll(() => on(f, 's', PAST)).toMatchObject([{ num: 7300 }]);
    await expect(cell(sheet, PAST).locator('b')).toHaveText('7,300');
    await expect(num).toHaveValue('7300');

    // 단순 체크(책 읽기)는 날짜 한 번 = 칠하기 그대로.
    await gotoRepeatDetail(sheet, 'c');
    await sheet.locator(`[data-repeat-track="c"][data-hv-paint="${PAST}"]`).click();
    await expect.poll(() => on(f, 'c', PAST).length).toBe(1);
    await expect(sheet.locator('[data-repeat-pick-panel]')).toHaveCount(0);
    // 시간 칸만 있는 것(명상)도 바로 입력 칸(요청 #4732, 자세히는 home-repeat-entry-check.spec.mjs).
    await gotoRepeatDetail(sheet, 'm');
    await sheet.locator(`[data-repeat-track="m"][data-repeat-day="${PAST}"]`).click();
    await expect(sheet.locator('[data-repeat-pick-panel="m"] [data-repeat-input="minutes"]')).toBeVisible();
    expect(f.errors).toEqual([]);
  });

  test(`${width}: 홈 걷기 칩 = 걸음 수 칸 열기(누른 것만으로 했음 아님), 적으면 했음, 비우면 풀림, 단순 체크 칩은 그대로`, async ({ page }) => {
    const f = await boot(page, width, height);
    const field = line(page).locator('[data-repeat-field="s"]'), num = field.locator('[data-repeat-input="num"]');
    await chip(page, '걷기').click();
    await expect(num).toBeVisible();
    await expect(chip(page, '걷기')).toHaveAttribute('aria-pressed', 'false');
    await expect(chip(page, '걷기')).toHaveAttribute('aria-expanded', 'true');
    await chip(page, '걷기').click(); // 다시 누르면 닫힘
    await expect(field).toHaveCount(0);
    expect(writes(f)).toEqual([]);
    await chip(page, '걷기').click();
    await num.fill('5000'); await num.press('Enter');
    await expect.poll(() => on(f, 's', TODAY)).toMatchObject([{ num: 5000 }]);
    await expect(chip(page, '걷기')).toHaveAttribute('aria-pressed', 'true');
    await num.fill(''); await num.press('Enter');
    await expect.poll(() => on(f, 's', TODAY)).toEqual([]);
    await expect(chip(page, '걷기')).toHaveAttribute('aria-pressed', 'false');
    await chip(page, '책 읽기').click();
    await expect.poll(() => on(f, 'c', TODAY).length).toBe(1);
    await expect(chip(page, '책 읽기')).toHaveAttribute('aria-pressed', 'true');
    expect(f.errors).toEqual([]);
  });
}

test('412: 숫자 없이 했음만 있던 옛 날 — 빈 칸으로 보이고 숫자를 넣으면 고쳐지며, 빈 채 [저장]하면 풀림', async ({ page }) => {
  const f = await boot(page, 412, 915, { checks: [{ track_id: 's', day: PAST }, { track_id: 's', day: '2026-10-03' }] });
  const { sheet, pick, num } = await openSteps(page);
  await cell(sheet, PAST).click();
  await expect(num).toHaveValue('');
  await num.fill('4000'); await num.press('Enter');
  await expect.poll(() => on(f, 's', PAST)).toMatchObject([{ num: 4000 }]);
  await cell(sheet, '2026-10-03').click();
  await expect(pick.locator('[data-repeat-pick-day]')).toHaveText('10월 3일');
  await pick.locator('[data-repeat-save]').click();
  await expect.poll(() => on(f, 's', '2026-10-03')).toEqual([]);
  expect(f.errors).toEqual([]);
});

test('412: 범위 밖 숫자는 저장도 지우기도 하지 않음, 저장 실패면 기록 안 됨으로 돌아가고 [다시 시도]', async ({ page }) => {
  const f = await boot(page, 412, 915, { checks: [{ track_id: 's', day: PAST, num: 3000 }] });
  const { sheet, pick, num } = await openSteps(page);
  await cell(sheet, PAST).click();
  await num.fill('9999999'); await num.press('Enter');
  await expect(page.getByText('0~1,000,000 사이 숫자로 넣어 주세요.')).toBeVisible();
  expect(writes(f)).toEqual([]);
  expect(on(f, 's', PAST)[0].num).toBe(3000);
  let fail = true;
  await page.route('**/rest/v1/app_repeat_checks**', route => (fail && route.request().method() === 'POST' ? route.fulfill({ status: 500, contentType: 'application/json', body: '{"message":"fail"}' }) : route.fallback()));
  await cell(sheet, '2026-10-01').click();
  await expect(pick.locator('[data-repeat-pick-day]')).toHaveText('10월 1일');
  await num.fill('6100'); await num.press('Enter');
  const retry = page.getByRole('button', { name: '다시 시도' });
  await expect(retry).toBeVisible();
  await expect(cell(sheet, '2026-10-01').locator('b')).toHaveCount(0);
  fail = false;
  await retry.click();
  await expect.poll(() => on(f, 's', '2026-10-01')).toMatchObject([{ num: 6100 }]);
  await expect(cell(sheet, '2026-10-01').locator('b')).toHaveText('6,100');
  expect(f.errors).toEqual([]);
});

test('412: 넣기 응답이 늦어도 이어 친 값·비우기가 순서대로 간다(한 줄만 남음)', async ({ page }) => {
  const f = await boot(page, 412, 915);
  let release; const gate = new Promise(r => { release = r; });
  await page.route('**/rest/v1/app_repeat_checks**', async route => { if (route.request().method() === 'POST') await gate; return route.fallback(); });
  await chip(page, '걷기').click();
  const num = line(page).locator('[data-repeat-field="s"] [data-repeat-input="num"]');
  await num.fill('100'); await num.press('Enter');
  await num.fill('200'); await num.press('Enter');
  expect(on(f, 's', TODAY)).toEqual([]);
  release();
  await expect.poll(() => on(f, 's', TODAY)).toMatchObject([{ num: 200 }]);
  await num.fill('300'); await num.press('Enter');
  await num.fill(''); await num.press('Enter');
  await expect.poll(() => writes(f).at(-1)?.method).toBe('DELETE');
  expect(on(f, 's', TODAY)).toEqual([]);
  expect(f.errors).toEqual([]);
});

test('1280: 숫자를 친 채 창 바깥을 눌러 닫아도 저장된다', async ({ page }) => {
  const f = await boot(page, 1280, 900);
  const { sheet, num } = await openSteps(page);
  await cell(sheet, PAST).click();
  await num.fill('4321');
  await page.mouse.click(5, 895);
  await expect(sheet).toHaveCount(0);
  await expect.poll(() => on(f, 's', PAST)).toMatchObject([{ num: 4321 }]);
  expect(f.errors).toEqual([]);
});
