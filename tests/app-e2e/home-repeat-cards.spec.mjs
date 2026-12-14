import { test, expect } from '@playwright/test';
import { openHome } from './helpers/home-entry.mjs';
import { repeatServer, repeatTrack as T, repeatEntry as E, gotoRepeatDetail } from './helpers/repeat-server.mjs';
// 요청 #4314(HABITCARD): 습관 시트 = 습관마다 카드(이번 주·지난주·30일 숫자 + 최근 14일 막대 + 볼 숫자 고르기), 카드를 누르면 세부(달력·지난 날짜 기록).
// 숫자 목표가 있는 습관은 목표 대비 얼마나 넘었는지·부족한지(%). 계산 자체는 tests/repeat-stats-model.test.mjs. 가짜 서버·가짜 이름만.
// 시계 2026-10-06(화) 10:00 KST: 이번 주 10-05~, 지난주 09-28~10-04, 30일 09-07~10-06.
const line = page => page.locator('#journalRoot [data-journal-repeat]');
const sheetBox = page => page.locator('#repeatSheet[open], #repeatPanel');
const writes = s => s.calls.filter(c => c.method !== 'GET');
const meal = (id, day, kcal, p) => E(id, 'm', day, 'meal', { slot: 'lunch', items: [{ name: '가상 밥', amount: '1인분', kcal, carb_g: 200, protein_g: p, fat_g: 60 }] });
const TRACKS = [
  T('m', '식사', { shape: 'meal', cadence: 'log', fields: { goal: { kcal: 2000, protein_g: 100 } } }),
  T('r', '달리기', { shape: 'distance', cadence: 'weekly_n', per_week: 3, sort: 1 }),
  T('w', '웨이트', { shape: 'sets', cadence: 'weekly_n', per_week: 3, sort: 2 }),
  T('d', '음주', { shape: 'drink', cadence: 'log', sort: 3 }),
  T('b', '물 마시기', { fields: { number_unit: '잔' }, sort: 4 }),
  T('c', '책 읽기', { cadence: 'weekly_n', per_week: 3, sort: 5 }),
];
const ENTRIES = [
  meal('m1', '2026-10-06', 1800, 50), meal('m2', '2026-10-05', 2200, 110), meal('m3', '2026-09-30', 1000, 50),
  E('r1', 'r', '2026-10-05', 'distance', { sport: 'run', meters: 5000, seconds: 1500 }), E('r2', 'r', '2026-10-02', 'distance', { sport: 'run', meters: 10000, seconds: 3000 }),
  E('w1', 'w', '2026-10-05', 'sets', { exercise: '가상 스쿼트', sets: [{ kg: 60, reps: 10 }, { kg: 80, reps: 5 }] }),
  E('d1', 'd', '2026-10-04', 'drink', { items: [{ type: 'beer', unit: 'glass', n: 2 }] }),
];
const CHECKS = [{ track_id: 'b', day: '2026-10-06', num: 4 }, { track_id: 'b', day: '2026-10-05', num: 6 }, { track_id: 'c', day: '2026-10-05' },
  ...ENTRIES.filter(e => e.track_id !== 'm').map(e => ({ track_id: e.track_id, day: e.day })), ...ENTRIES.filter(e => e.track_id === 'm').map(e => ({ track_id: 'm', day: e.day }))];

async function boot(page, width, height, opts = {}) {
  await page.setViewportSize({ width, height });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const srv = repeatServer(page, { tracks: TRACKS, entries: ENTRIES, checks: CHECKS, ...opts });
  const home = await openHome(page, { repeatLine: true, beforeLoad: srv.install });
  await expect(line(page).locator('[data-repeat-chip]')).toHaveCount((opts.tracks || TRACKS).length);
  return { ...srv, home, errors };
}
const openSheet = async page => { await line(page).locator('[data-repeat-open]').click(); const s = sheetBox(page); await expect(s).toHaveCount(1); await page.waitForTimeout(250); return s; };
const card = (sheet, id) => sheet.locator(`[data-repeat-card-item="${id}"]`);
const period = (sheet, id, p) => card(sheet, id).locator(`[data-repeat-period="${p}"]`);
const metric = (sheet, id, m) => card(sheet, id).locator(`[data-repeat-metric="${m}"]`);
const noOverflow = page => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
const stack = page => page.evaluate(() => Object.keys(history.state || {}).filter(k => /^kptu(BottomSheet|RepeatDetail|RepeatField)$/.test(k)));

for (const [width, height] of [[412, 915], [884, 915], [1280, 900]]) {
  test(`${width}: 습관마다 카드 — 이번 주·지난주·30일 숫자, 14일 막대, 볼 숫자 칩, 달력은 없음, 쓰기 요청 없음`, async ({ page }) => {
    const f = await boot(page, width, height);
    const sheet = await openSheet(page);
    await expect(sheet.locator('[data-repeat-card-item]')).toHaveCount(6);
    await expect(sheet.locator('[data-repeat-item]')).toHaveCount(0);
    await expect(sheet.locator('.hrp-cal')).toHaveCount(0); // 달력은 카드에 늘 펼치지 않는다
    for (const id of ['m', 'r', 'w', 'd', 'b', 'c']) {
      await expect(card(sheet, id).locator('.hrp-num')).toHaveCount(3);
      await expect(card(sheet, id).locator('.hrp-bar')).toHaveCount(14);
      await expect(card(sheet, id).locator('.hrp-bar.is-today')).toHaveCount(1);
    }
    // 식사: 하루 평균 열량 + 목표 대비(+0%·−50%·−17%) + 목표 점선
    await expect(period(sheet, 'm', 'this').locator('.hrp-num-v')).toHaveText('2,000kcal');
    await expect(period(sheet, 'm', 'this').locator('[data-repeat-gap]')).toHaveText('목표 ±0%');
    await expect(period(sheet, 'm', 'last').locator('.hrp-num-v')).toHaveText('1,000kcal');
    await expect(period(sheet, 'm', 'last').locator('[data-repeat-gap]')).toHaveText('목표 −50%');
    await expect(period(sheet, 'm', 'd30').locator('.hrp-num-v')).toHaveText('1,667kcal');
    await expect(period(sheet, 'm', 'd30').locator('[data-repeat-gap]')).toHaveText('목표 −17%');
    await expect(card(sheet, 'm').locator('.hrp-goal')).toHaveCount(1);
    await expect(card(sheet, 'm').locator('.hrp-goal-note')).toContainText('2,000kcal');
    // 달리기: 거리 합 / 웨이트: 볼륨 합 / 음주: 잔 수 합 / 체크(숫자 칸): 합
    await expect(period(sheet, 'r', 'this').locator('.hrp-num-v')).toHaveText('5km');
    await expect(period(sheet, 'r', 'last').locator('.hrp-num-v')).toHaveText('10km');
    await expect(period(sheet, 'r', 'd30').locator('.hrp-num-v')).toHaveText('15km');
    await expect(period(sheet, 'r', 'this').locator('[data-repeat-gap]')).toHaveCount(0); // 목표 없는 습관은 대비 없음
    await expect(period(sheet, 'w', 'this').locator('.hrp-num-v')).toHaveText('1,000kg');
    await expect(period(sheet, 'd', 'last').locator('.hrp-num-v')).toHaveText('2잔');
    await expect(period(sheet, 'd', 'this').locator('.hrp-num-v')).toHaveText('–'); // 기록 없는 기간은 0이 아니라 –
    await expect(metric(sheet, 'b', 'days')).toHaveAttribute('aria-pressed', 'true');
    await expect(period(sheet, 'b', 'this').locator('.hrp-num-v')).toHaveText('2일');
    // 볼 숫자 칩: 모양마다 지표 수, 칩이 하나뿐인 단순 체크는 칩 줄 없음
    await expect(card(sheet, 'm').locator('[data-repeat-metric]')).toHaveCount(4);
    await expect(card(sheet, 'r').locator('[data-repeat-metric]')).toHaveCount(3);
    await expect(card(sheet, 'w').locator('[data-repeat-metric]')).toHaveCount(4);
    await expect(card(sheet, 'd').locator('[data-repeat-metric]')).toHaveCount(2);
    await expect(card(sheet, 'b').locator('[data-repeat-metric]')).toHaveCount(2);
    await expect(card(sheet, 'c').locator('[data-repeat-metric]')).toHaveCount(0);
    // 폭 안에 들어가고 카드 밖으로 넘치지 않는다
    expect(await noOverflow(page)).toBe(true);
    const box = await sheet.boundingBox();
    for (const id of ['m', 'r', 'w', 'd', 'b', 'c']) { const b = await card(sheet, id).boundingBox(); expect(b.x).toBeGreaterThanOrEqual(box.x - 1); expect(b.x + b.width).toBeLessThanOrEqual(box.x + box.width + 1); }
    expect(writes(f.state)).toEqual([]);
    expect(f.errors).toEqual([]);
  });
}

test('412: 볼 숫자 고르기 — 숫자·막대가 바뀌고 쓰기 요청 없음, 초점은 같은 칩에 남음, 시트를 닫았다 열면 처음 숫자', async ({ page }) => {
  const f = await boot(page, 412, 915);
  const sheet = await openSheet(page);
  const bars = id => card(sheet, id).locator('.hrp-bar').evaluateAll(els => els.map(e => e.style.height));
  const kcalBars = await bars('m');
  await metric(sheet, 'm', 'protein_g').click();
  await expect(metric(sheet, 'm', 'protein_g')).toHaveAttribute('aria-pressed', 'true');
  await expect(metric(sheet, 'm', 'kcal')).toHaveAttribute('aria-pressed', 'false');
  await expect(metric(sheet, 'm', 'protein_g')).toBeFocused();
  await expect(period(sheet, 'm', 'this').locator('.hrp-num-v')).toHaveText('80g');
  await expect(period(sheet, 'm', 'this').locator('[data-repeat-gap]')).toHaveText('목표 −20%'); // 단백질 하루 목표 100g, 하루 평균 80g
  await expect(card(sheet, 'm').locator('.hrp-goal-note')).toContainText('100g');
  expect(await bars('m')).not.toEqual(kcalBars);
  await metric(sheet, 'm', 'carb_g').click(); // 탄수화물은 목표가 없다 — 숫자만, 목표 점선·대비 없음
  await expect(period(sheet, 'm', 'this').locator('.hrp-num-v')).toHaveText('200g');
  await expect(card(sheet, 'm').locator('[data-repeat-gap]')).toHaveCount(0);
  await expect(card(sheet, 'm').locator('.hrp-goal')).toHaveCount(0);
  // 달리기: 거리 → 시간 → 횟수
  await metric(sheet, 'r', 'seconds').click();
  await expect(period(sheet, 'r', 'this').locator('.hrp-num-v')).toHaveText('25분');
  await expect(period(sheet, 'r', 'last').locator('.hrp-num-v')).toHaveText('50분');
  await metric(sheet, 'r', 'count').click();
  await expect(period(sheet, 'r', 'd30').locator('.hrp-num-v')).toHaveText('2번');
  // 웨이트: 볼륨 → 최고 무게 → 세트
  await metric(sheet, 'w', 'maxKg').click();
  await expect(period(sheet, 'w', 'this').locator('.hrp-num-v')).toHaveText('80kg');
  await metric(sheet, 'w', 'sets').click();
  await expect(period(sheet, 'w', 'this').locator('.hrp-num-v')).toHaveText('2세트');
  // 체크(숫자 칸): 한 날 → 숫자 합
  await metric(sheet, 'b', 'num').click();
  await expect(period(sheet, 'b', 'this').locator('.hrp-num-v')).toHaveText('10잔');
  expect(writes(f.state)).toEqual([]); // 고르기는 서버에 아무것도 쓰지 않는다(화면 메모리뿐)
  await page.evaluate(() => history.back());
  await expect(sheetBox(page)).toHaveCount(0);
  await line(page).locator('[data-repeat-open]').click();
  await expect(metric(sheetBox(page), 'm', 'kcal')).toHaveAttribute('aria-pressed', 'true');
  expect(f.errors).toEqual([]);
});

test('412: 카드 → 세부(달력) → 뒤로가기는 카드 목록, 한 번 더 → 시트 닫힘 / 세부의 ‹ 습관 단추 / 세부에서 지난 날짜 기록', async ({ page }) => {
  const f = await boot(page, 412, 915);
  const sheet = await openSheet(page);
  expect(await stack(page)).toEqual(['kptuBottomSheet']);
  await card(sheet, 'm').locator('.hrp-card-open').click();
  await expect(sheet.locator('[data-repeat-item="m"] .hrp-cal')).toBeVisible();
  await expect(sheet.locator('[data-repeat-card-item]')).toHaveCount(0);
  await expect(sheet.locator('.hrp-sh-name')).toHaveText('식사');
  await expect(sheet.locator('[data-repeat-new]')).toHaveCount(0); // [+ 습관]은 카드 목록에만
  await expect(sheet.locator('[data-repeat-trash]')).toHaveCount(0);
  expect(await stack(page)).toEqual(expect.arrayContaining(['kptuBottomSheet', 'kptuRepeatDetail']));
  // 지난 날짜 기록(#4310)은 세부 달력에서.
  await sheet.locator('[data-repeat-item="m"] [data-repeat-day="2026-10-05"]').click();
  await expect(sheet.locator('[data-repeat-item="m"] [data-repeat-pick-panel] [data-repeat-pick-day]')).toHaveText('10월 5일');
  // 뒤로가기 한 번 = 카드 목록(시트는 열린 채), 그 카드에 초점.
  await page.evaluate(() => history.back());
  await expect(sheet.locator('[data-repeat-card-item]')).toHaveCount(6);
  await expect(sheet.locator('[data-repeat-item]')).toHaveCount(0);
  await expect(sheetBox(page)).toHaveCount(1);
  expect(await stack(page)).toEqual(['kptuBottomSheet']);
  // 세부의 [‹ 습관] 단추도 같다(브라우저 기록 한 칸을 같이 걷음).
  await card(sheet, 'r').locator('.hrp-card-open').click();
  await expect(sheet.locator('[data-repeat-item="r"]')).toBeVisible();
  await sheet.locator('[data-repeat-detail-back]').click();
  await expect(sheet.locator('[data-repeat-card-item]')).toHaveCount(6);
  await expect(card(sheet, 'r').locator('.hrp-card-open')).toBeFocused();
  await expect.poll(() => stack(page)).toEqual(['kptuBottomSheet']);
  // 한 번 더 뒤로가기 = 시트 닫힘.
  await page.evaluate(() => history.back());
  await expect(sheetBox(page)).toHaveCount(0);
  expect(await stack(page)).toEqual([]);
  expect(writes(f.state)).toEqual([]);
  expect(f.errors).toEqual([]);
});

test('412: 세부에서 시트를 닫아도(Esc·바깥) 남는 기록 칸이 없다', async ({ page }) => {
  const f = await boot(page, 412, 915);
  const sheet = await openSheet(page);
  await gotoRepeatDetail(sheet, 'w');
  await page.keyboard.press('Escape');
  await expect(sheetBox(page)).toHaveCount(0);
  await expect.poll(() => stack(page)).toEqual([]);
  // 다시 열면 카드 목록부터.
  await line(page).locator('[data-repeat-open]').click();
  await expect(sheetBox(page).locator('[data-repeat-card-item]')).toHaveCount(6);
  expect(f.errors).toEqual([]);
});

test('1280: PC 떠 있는 창도 카드 목록 → 세부 → [‹ 습관], 창을 닫으면 기록 칸이 남지 않음', async ({ page }) => {
  const f = await boot(page, 1280, 900);
  const sheet = await openSheet(page);
  await expect(sheet.locator('[data-repeat-card-item]')).toHaveCount(6);
  await gotoRepeatDetail(sheet, 'r');
  await expect(sheet.locator('[data-repeat-item="r"] .hrp-cal')).toBeVisible();
  await sheet.locator('[data-repeat-detail-back]').click();
  await expect(sheet.locator('[data-repeat-card-item]')).toHaveCount(6);
  await gotoRepeatDetail(sheet, 'r');
  await page.keyboard.press('Escape');
  await expect(sheetBox(page)).toHaveCount(0);
  await expect.poll(() => stack(page)).toEqual([]);
  expect(f.errors).toEqual([]);
});

test('412: 기록이 없는 습관 카드는 숫자 자리에 – 만, 막대는 비어 있음, 넘침 없음', async ({ page }) => {
  const f = await boot(page, 412, 915, { tracks: [T('a', '가상 걷기', { shape: 'distance', cadence: 'weekly_n', per_week: 3 }), T('c', '책 읽기', { sort: 1 })], entries: [], checks: [] });
  const sheet = await openSheet(page);
  await expect(card(sheet, 'a').locator('.hrp-num-v')).toHaveText(['–', '–', '–']);
  await expect(card(sheet, 'a').locator('.hrp-bar:not(.is-empty)')).toHaveCount(0);
  await expect(card(sheet, 'c').locator('.hrp-num-v')).toHaveText(['–', '–', '–']);
  expect(await noOverflow(page)).toBe(true);
  expect(f.errors).toEqual([]);
});

test('412: 습관이 없으면 카드도 없고 [+ 습관]만 — 만들기 창은 카드 목록 위에서 열림', async ({ page }) => {
  const f = await boot(page, 412, 915, { tracks: [], entries: [], checks: [] });
  await expect(line(page).locator('[data-repeat-new]')).toHaveText('+ 습관');
  await line(page).locator('[data-repeat-new]').click();
  const sheet = sheetBox(page);
  await expect(sheet.locator('[data-repeat-form]')).toBeVisible();
  await expect(sheet.locator('[data-repeat-card-item]')).toHaveCount(0);
  expect(f.errors).toEqual([]);
});
