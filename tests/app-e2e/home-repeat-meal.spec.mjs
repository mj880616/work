import { test, expect } from '@playwright/test';
import { openHome } from './helpers/home-entry.mjs';
import { repeatServer, repeatTrack as T, repeatEntry as E, REPEAT_TODAY as TODAY } from './helpers/repeat-server.mjs';
// HAB-식사음주(요청 4184, 설계 docs/design/repeat-tracks.md 5-3·5-4·12·13·15-2 E·F절, 사용자 결정 12/12 18:31 "앱에 사진 올리면 알아서"):
// 꾸준히 줄 아래 식사(사진 → 서버 AI 추정 → '추정' 꼬리표 줄, 음식 찾기, 하루 합계)·음주(+1·되돌리기·주간 합).
// 가짜 서버(helpers/repeat-server.mjs)·가짜 AI 답·가짜 음식 이름만. 시계 2026-10-06(화) 10:00 KST = 아침.
const line = page => page.locator('#journalRoot [data-journal-repeat]');
const chip = (page, name) => line(page).locator('[data-repeat-chip]', { hasText: name });
const meal = page => line(page).locator('.hrp-meal');
const drink = page => line(page).locator('.hrp-drink');
const writes = (s, path) => s.calls.filter(c => c.method !== 'GET' && (!path || c.path.endsWith(path)));
const TRACKS = [T('m', '식사', { shape: 'meal', cadence: 'log' }), T('d', '음주', { shape: 'drink', cadence: 'log', sort: 1 })];
const PAST = [
  E('p1', 'm', '2026-10-05', 'meal', { slot: 'dinner', items: [{ name: '가상 국수', amount: '1인분', kcal: 480, carb_g: 88, protein_g: 16, fat_g: 4 }] }),
  E('p2', 'd', '2026-10-05', 'drink', { items: [{ type: 'beer', unit: 'glass', n: 2 }] }),
];
const FOODS = [{ code: 'D001', name: '가상 볶음밥', base_g: 100, serving_g: 300, kcal: 180, carb_g: 28, protein_g: 5, fat_g: 5 }];
const AI_ITEMS = [
  { name: '가상 볶음밥', amount: '1인분', kcal: 540, carb_g: 84, protein_g: 15, fat_g: 15, ref: 'D001' },
  { name: '가상 국', amount: '1그릇', kcal: 60, carb_g: 5, protein_g: 4, fat_g: 2 },
];
// 1×1 PNG(가짜 사진).
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==', 'base64');
const photo = { name: 'meal.png', mimeType: 'image/png', buffer: PNG };

async function boot(page, width, height, opts = {}) {
  await page.setViewportSize({ width, height });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const srv = repeatServer(page, { tracks: TRACKS, entries: PAST, foods: FOODS, ai: async () => ({ body: { ok: true, kind: 'meal_photo', food: true, items: AI_ITEMS } }), ...opts });
  const home = await openHome(page, { repeatLine: true, beforeLoad: srv.install });
  await expect(line(page).locator('[data-repeat-chip]')).toHaveCount(2);
  return { ...srv, home, errors };
}
const noOverflow = page => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth <= 1);

for (const [width, height] of [[412, 915], [884, 1104], [1280, 900]]) {
  test(`${width}: 식사 — 칩 = 칸, 끼니 미리 고름, 사진 = 바로 '계산 중' 자리 → AI 줄 '추정' 꼬리표, 수정하면 꼬리표 사라짐, 하루 합계`, async ({ page }) => {
    let release;
    const gate = new Promise(r => { release = r; });
    const f = await boot(page, width, height, { ai: async () => { await gate; return { body: { ok: true, kind: 'meal_photo', food: true, items: AI_ITEMS } }; } });
    await chip(page, '식사').click();
    await expect(meal(page)).toBeVisible();
    await expect(chip(page, '식사')).not.toHaveAttribute('aria-pressed', 'true'); // 칸만 열림, 했음은 기록 줄이 생길 때
    await expect(meal(page).locator('[data-meal-slot="breakfast"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(meal(page).locator('[data-meal-total]')).toHaveText('오늘 0kcal · 탄 0 · 단 0 · 지 0g');
    const before = await meal(page).boundingBox();
    await meal(page).locator('[data-meal-file]').setInputFiles(photo);
    // 고르자마자 자리(사진 작은 칸 + '계산 중')가 생기고, 답이 오면 같은 자리에 줄이 채워진다.
    await expect(meal(page).locator('[data-meal-wait]')).toBeVisible();
    await expect(meal(page).locator('[data-meal-photo]')).toBeDisabled();
    expect(writes(f.state, 'app_repeat_entries')).toEqual([]);
    const waitBox = await meal(page).locator('[data-meal-wait]').boundingBox();
    expect(waitBox.height).toBeGreaterThan(20);
    release();
    await expect(meal(page).locator('[data-meal-wait]')).toHaveCount(0);
    await expect(meal(page).locator('[data-meal-item]')).toHaveCount(2);
    await expect(meal(page).locator('[data-meal-est]')).toHaveText('추정');
    // 서버로 간 것: 사진 한 장(줄인 JPEG)만.
    expect(f.state.aiCalls).toHaveLength(1);
    expect(Object.keys(f.state.aiCalls[0]).sort()).toEqual(['image', 'kind']);
    expect(f.state.aiCalls[0].image).toMatch(/^data:image\/jpeg;base64,/);
    await expect.poll(() => writes(f.state, 'app_repeat_entries').length).toBe(1);
    expect(writes(f.state, 'app_repeat_entries')[0]).toMatchObject({ method: 'POST', body: { track_id: 'm', day: TODAY, kind: 'meal', estimated: true, data: { slot: 'breakfast', items: AI_ITEMS } } });
    await expect(meal(page).locator('[data-meal-total]')).toHaveText('오늘 600kcal · 탄 89 · 단 19 · 지 17g');
    await expect(chip(page, '식사')).not.toContainText('600kcal'); // 칩에는 값 글자 없음(요청 4312) — 값은 연 칸에서
    await expect(chip(page, '식사')).toHaveAttribute('aria-pressed', 'true');
    // 사람이 칸을 고치면 '추정' 꼬리표가 사라지고(estimated=false) 합계가 바로 바뀐다.
    const kcal = meal(page).locator('[data-meal-item="1"] [data-meal-k="kcal"]');
    await kcal.fill('100');
    await kcal.press('Enter');
    await expect(meal(page).locator('[data-meal-est]')).toHaveCount(0);
    await expect.poll(() => writes(f.state, 'app_repeat_entries').at(-1)?.body).toMatchObject({ estimated: false, data: { items: [{ kcal: 540 }, { kcal: 100 }] } });
    await expect(meal(page).locator('[data-meal-total]')).toHaveText('오늘 640kcal · 탄 89 · 단 19 · 지 17g');
    // 양을 반으로: 숫자도 반으로(n인분끼리만).
    await meal(page).locator('[data-meal-item="0"] [data-meal-k="amount"]').selectOption('½인분');
    await expect(meal(page).locator('[data-meal-item="0"] [data-meal-k="kcal"]')).toHaveValue('270');
    await expect(meal(page).locator('[data-meal-total]')).toHaveText('오늘 370kcal · 탄 47 · 단 11.5 · 지 9.5g');
    // 칸이 폰 하단바에 가리지 않고, 가로 넘침이 없다.
    if (width < 1000) {
      const box = await meal(page).boundingBox(), tabs = await page.locator('.mobile-tabs').boundingBox();
      if (tabs) expect(box.y + box.height).toBeLessThanOrEqual(tabs.y + 1);
    }
    expect(before.height).toBeGreaterThan(0);
    expect(await noOverflow(page)).toBe(true);
    expect(f.errors).toEqual([]);
  });
}

test('412: 식사 — 이상한 AI 줄은 화면에서도 버림, AI 실패·한도·음식 없음은 일상어 한 줄이고 칸은 그대로(손으로 넣기 됨)', async ({ page }) => {
  const answers = [
    { body: { ok: true, kind: 'meal_photo', food: true, items: [{ name: '가상 김밥', amount: '1줄', kcal: 320, carb_g: 55, protein_g: 8, fat_g: 7 }, { name: '', kcal: 1, carb_g: 0, protein_g: 0, fat_g: 0 }, { name: '가상 떡', kcal: 9000, carb_g: 0, protein_g: 0, fat_g: 0 }] } },
    { status: 502, body: { ok: false, error: 'ai_invalid_response', message: 'AI 답을 읽지 못했어요.' } },
    { status: 429, body: { ok: false, error: 'daily_limit', message: '오늘 이 AI 기능을 쓸 수 있는 횟수를 다 썼어요.' } },
    { body: { ok: true, kind: 'meal_photo', food: false, items: [] } },
  ];
  const f = await boot(page, 412, 915, { ai: async () => answers.shift() });
  await chip(page, '식사').click();
  const file = meal(page).locator('[data-meal-file]');
  await file.setInputFiles(photo);
  await expect.poll(() => writes(f.state, 'app_repeat_entries').length).toBe(1);
  expect(writes(f.state, 'app_repeat_entries')[0].body.data.items).toEqual([{ name: '가상 김밥', amount: '1줄', kcal: 320, carb_g: 55, protein_g: 8, fat_g: 7 }]);
  for (const text of ['사진으로 계산하지 못했어요. 직접 넣어 주세요.', '오늘 이 AI 기능을 쓸 수 있는 횟수를 다 썼어요.', '사진에서 음식을 찾지 못했어요. 직접 넣어 주세요.']) {
    await meal(page).locator('[data-meal-file]').setInputFiles(photo);
    await expect(page.locator('.kptu-notice').filter({ hasText: text })).toBeVisible();
    await expect(meal(page).locator('[data-meal-wait]')).toHaveCount(0);
    await expect(meal(page).locator('[data-meal-photo]')).toBeEnabled();
  }
  expect(writes(f.state, 'app_repeat_entries')).toHaveLength(1);
  await expect(meal(page).locator('[data-meal-q]')).toBeVisible(); // 손으로 넣기는 그대로
  expect(f.errors).toEqual([]);
});

test('412: 식사 — 음식 찾기(참고 표) = 1인분 숫자 그대로 한 줄(추정 아님), 표에 없는 이름은 Enter로 직접 넣기, 최근 음식 칩, 끼니 바꾸기', async ({ page }) => {
  const f = await boot(page, 412, 915);
  await chip(page, '식사').click();
  await meal(page).locator('[data-meal-slot="lunch"]').click();
  const q = meal(page).locator('[data-meal-q]');
  await q.fill('볶음');
  await expect(meal(page).locator('[data-meal-ref]')).toHaveText(/가상 볶음밥/);
  await meal(page).locator('[data-meal-ref="0"]').click();
  await expect.poll(() => writes(f.state, 'app_repeat_entries').at(-1)?.body).toMatchObject({ kind: 'meal', data: { slot: 'lunch', items: [{ name: '가상 볶음밥', amount: '1인분', kcal: 540, carb_g: 84, protein_g: 15, fat_g: 15, ref: 'D001' }] } });
  expect(writes(f.state, 'app_repeat_entries').at(-1).body.estimated).toBeUndefined();
  await expect(meal(page).locator('[data-meal-est]')).toHaveCount(0);
  // 표에 없는 이름: Enter = 직접 넣기(숫자 0, 사람이 채움). 같은 끼니 같은 줄에 더해진다.
  await meal(page).locator('[data-meal-q]').fill('가상 샐러드');
  await meal(page).locator('[data-meal-q]').press('Enter');
  await expect(meal(page).locator('[data-meal-item]')).toHaveCount(2);
  await expect.poll(() => f.state.entries.filter(e => e.day === TODAY && e.kind === 'meal').map(e => e.data.items.map(i => i.name))).toEqual([['가상 볶음밥', '가상 샐러드']]);
  // 최근 음식 칩(지난 기록) = 그때 숫자 그대로.
  await meal(page).locator('[data-meal-slot="snack"]').click();
  await meal(page).locator('[data-meal-recent]', { hasText: '가상 국수' }).click();
  await expect.poll(() => f.state.entries.filter(e => e.day === TODAY && e.data.slot === 'snack').map(e => e.data.items[0].kcal)).toEqual([480]);
  // 줄 [삭제] = 휴지통(지우기 요청 없음) + [되돌리기].
  await meal(page).locator('[data-meal-trash]').click();
  await expect.poll(() => f.state.entries.find(e => e.data.slot === 'snack')?.deleted_at).toBeTruthy();
  expect(f.state.calls.filter(c => c.method === 'DELETE' && c.path.endsWith('app_repeat_entries'))).toEqual([]);
  await page.getByRole('button', { name: '되돌리기' }).click();
  await expect.poll(() => f.state.entries.find(e => e.data.slot === 'snack')?.deleted_at).toBeNull();
  expect(f.errors).toEqual([]);
});

test('412: 음주 — 칩 한 번 = 종류·단위 칸 열기·닫기(▾ 단추·✕ 없음, aria-expanded), 칸 안 종류 칩 = 1잔 더하기, 연타는 누른 수만큼, [되돌리기]는 1잔만, 주간 합(목표·경고 없음)', async ({ page }) => {
  const f = await boot(page, 412, 915);
  await expect(line(page).locator('[data-repeat-drink-more]')).toHaveCount(0); // 요청 4310 ④: 음주 칩 옆 ▾ 없음
  await expect(chip(page, '음주')).toHaveAttribute('aria-expanded', 'false');
  await chip(page, '음주').click();
  await expect(drink(page)).toBeVisible();
  await expect(chip(page, '음주')).toHaveAttribute('aria-expanded', 'true');
  expect(writes(f.state, 'app_repeat_entries')).toEqual([]); // 칩만 눌러서는 1잔이 더해지지 않는다
  await expect(line(page).locator('[data-repeat-field-close],.hrp-field-x')).toHaveCount(0); // 요청 4310 ⑥: 칸 닫기 ✕ 없음
  // 칸 안 종류 칩 = 1잔. 연타는 누른 수만큼.
  const beer = drink(page).locator('[data-drink-type="beer"]');
  await beer.click();
  await expect.poll(() => f.state.entries.filter(e => e.day === TODAY && e.kind === 'drink').map(e => e.data.items)).toEqual([[{ type: 'beer', unit: 'glass', n: 1 }]]);
  await expect(chip(page, '음주')).not.toContainText('맥주 1잔'); // 칩에는 값 글자 없음(요청 4312) — 값은 연 칸에서
  await expect(page.locator('.kptu-notice').filter({ hasText: '맥주 1잔 더함' })).toBeVisible();
  await beer.click(); await beer.click();
  await expect(chip(page, '음주')).not.toContainText('맥주 3잔'); // 칩에는 값 글자 없음(요청 4312) — 값은 연 칸에서
  await expect.poll(() => f.state.entries.find(e => e.day === TODAY && e.kind === 'drink')?.data.items[0].n).toBe(3);
  expect(f.state.entries.filter(e => e.day === TODAY && e.kind === 'drink')).toHaveLength(1); // 하루 한 줄에 합침
  await page.locator('.kptu-notice').getByRole('button', { name: '되돌리기' }).last().click();
  await expect(chip(page, '음주')).not.toContainText('맥주 2잔'); // 칩에는 값 글자 없음(요청 4312) — 값은 연 칸에서
  await expect.poll(() => f.state.entries.find(e => e.day === TODAY && e.kind === 'drink')?.data.items[0].n).toBe(2);
  // 소주 칩 = 소주 1병(소주 기본 단위) 더하기.
  await drink(page).locator('[data-drink-type="soju"]').click();
  await expect.poll(() => f.state.entries.find(e => e.day === TODAY && e.kind === 'drink')?.data.items).toEqual([{ type: 'beer', unit: 'glass', n: 2 }, { type: 'soju', unit: 'bottle', n: 1 }]);
  await expect(drink(page).locator('[data-drink-week]')).toHaveText('이번 주 맥주 4잔 · 소주 1병 · 2일');
  await expect(drink(page)).not.toContainText(/목표|경고|연속/);
  // 줄 ‒ = 1 빼기.
  await drink(page).locator('[data-drink-row]').filter({ hasText: '소주' }).locator('[data-drink-step="-1"]').click();
  await expect.poll(() => f.state.entries.find(e => e.day === TODAY && e.kind === 'drink')?.data.items).toEqual([{ type: 'beer', unit: 'glass', n: 2 }]);
  // 칩을 다시 누르면 칸이 닫힌다(기록은 그대로).
  await chip(page, '음주').click();
  await expect(drink(page)).toHaveCount(0);
  await expect(chip(page, '음주')).toHaveAttribute('aria-expanded', 'false');
  await expect(chip(page, '음주')).not.toContainText('맥주 2잔'); // 칩에는 값 글자 없음(요청 4312) — 값은 연 칸에서
  expect(await noOverflow(page)).toBe(true);
  expect(f.errors).toEqual([]);
});

test('412: 음주 — 칸에서 첫 1잔을 [되돌리기]하면 줄과 했음이 함께 빠진다', async ({ page }) => {
  const f = await boot(page, 412, 915);
  await chip(page, '음주').click();
  await drink(page).locator('[data-drink-type="beer"]').click();
  await expect.poll(() => f.state.checks.some(c => c.track_id === 'd' && c.day === TODAY)).toBe(true);
  await page.locator('.kptu-notice').getByRole('button', { name: '되돌리기' }).click();
  await expect.poll(() => f.state.entries.find(e => e.day === TODAY && e.kind === 'drink')?.deleted_at).toBeTruthy();
  await expect.poll(() => f.state.checks.some(c => c.track_id === 'd' && c.day === TODAY)).toBe(false);
  await expect(chip(page, '음주')).not.toContainText('잔');
  expect(f.errors).toEqual([]);
});

test('412: 음주 — 지난 기록이 없어도 칩 한 번 = 종류 칸, 종류 칩 = 1잔', async ({ page }) => {
  const f = await boot(page, 412, 915, { entries: [] });
  await chip(page, '음주').click();
  await expect(drink(page)).toBeVisible();
  expect(writes(f.state, 'app_repeat_entries')).toEqual([]);
  await drink(page).locator('[data-drink-type="wine"]').click();
  await expect.poll(() => f.state.entries.find(e => e.day === TODAY)?.data.items).toEqual([{ type: 'wine', unit: 'glass', n: 1 }]);
  expect(f.errors).toEqual([]);
});
