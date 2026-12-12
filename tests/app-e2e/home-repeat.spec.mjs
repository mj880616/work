import { test, expect } from '@playwright/test';
import { openHome } from './helpers/home-entry.mjs';
// HAB-홈(요청 4184, 설계 docs/design/repeat-tracks.md 5-3·6·15절, 시안 docs/design/mockups/repeat-tracks.html ①②④):
// 홈 [하루] 맨 위 '꾸준히' 한 줄 + 시트. 가짜 서버(표 app_repeat_tracks·app_repeat_checks)와 가짜 이름만 쓴다.
// 시계 2026-10-06(화) 10:00 KST(openHome 기본).
const SB = 'https://xmlkxfjeagycwttklxjw.supabase.co';
const TODAY = '2026-10-06';
const T = (id, name, extra = {}) => ({ id, name, shape: 'check', cadence: 'daily', per_week: null, weekdays: null, fields: {}, remind_at: null, in_review: false, sort: 0, archived_at: null, created_at: '2026-10-01T00:00:00Z', updated_at: '2026-10-01T00:00:00Z', ...extra });

function repeatServer(page, { tracks = [], checks = [], hold = null, missing = false } = {}) {
  const state = { tracks: tracks.map(t => ({ ...t })), checks: checks.map(c => ({ num: null, minutes: null, memo: null, ...c })), calls: [] };
  const install = () => page.route(SB + '/rest/v1/app_repeat_**', async route => {
    const req = route.request(), u = new URL(req.url()), p = u.pathname, m = req.method();
    const body = req.postDataJSON?.() ?? null;
    state.calls.push({ path: p, method: m, query: u.search, body });
    const ok = (data, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) });
    if (missing) return route.fulfill({ status: 404, contentType: 'application/json', body: '{"code":"PGRST205","message":"Could not find the table"}' });
    if (hold) await hold;
    const eq = k => (u.searchParams.getAll(k).find(v => v.startsWith('eq.')) || '').slice(3);
    if (p.endsWith('/app_repeat_tracks')) {
      if (m === 'GET') return ok(state.tracks);
      if (m === 'POST') { const row = T('t' + (state.tracks.length + 1), body.name, { ...body }); delete row.workspace_id; state.tracks.push(row); return ok([row], 201); }
      if (m === 'PATCH') { const row = state.tracks.find(t => t.id === eq('id')); Object.assign(row, body); return ok([row]); }
    }
    if (p.endsWith('/app_repeat_checks')) {
      if (m === 'GET') return ok(state.checks);
      if (m === 'POST') { const row = { track_id: body.track_id, day: body.day, num: body.num ?? null, minutes: body.minutes ?? null, memo: body.memo ?? null }; state.checks.push(row); return ok([row], 201); }
      if (m === 'DELETE') { state.checks = state.checks.filter(c => !(c.track_id === eq('track_id') && c.day === eq('day'))); return ok(null, 204); }
      if (m === 'PATCH') { const row = state.checks.find(c => c.track_id === eq('track_id') && c.day === eq('day')); Object.assign(row, body); return ok([row]); }
    }
    return ok([]);
  });
  return { state, install };
}
const writes = s => s.calls.filter(c => c.method !== 'GET');
const line = page => page.locator('#journalRoot [data-journal-repeat]');
const chip = (page, name) => line(page).locator('[data-repeat-chip]', { hasText: name });
const sheetBox = page => page.locator('#repeatSheet[open], #repeatPanel');

async function boot(page, width, height, opts = {}) {
  await page.setViewportSize({ width, height });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const srv = repeatServer(page, opts);
  // 기기 저장 감시: 이 화면이 브라우저 저장소에 '꾸준히' 값을 쓰면 기록(RC7-02 서버 저장만).
  await page.addInitScript(() => { window.__repeatDeviceWrites = []; const set = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (/repeat/i.test(String(k))) window.__repeatDeviceWrites.push(String(k)); return set.call(this, k, v); }; });
  const home = await openHome(page, { repeatLine: true, beforeLoad: srv.install });
  await expect(page.locator('#journalRoot [data-journal-date]')).toHaveCount(7);
  return { ...srv, home, errors };
}

const TRACKS = [T('a', '걷기', { fields: { minutes: true } }), T('b', '물 마시기', { fields: { number_unit: '잔' }, sort: 1 }), T('c', '책 읽기', { cadence: 'weekly_n', per_week: 3, sort: 2 }), T('d', '연락', { cadence: 'log', sort: 3 })];

for (const [width, height] of [[412, 915], [1280, 900]]) {
  test(`${width}: 칩 한 번 = 했음·풀기(서버 저장 1번), 머리 숫자, 기록만은 셈 밖, 다시 열어도 그대로`, async ({ page }) => {
    const f = await boot(page, width, height, { tracks: TRACKS, checks: [{ track_id: 'a', day: '2026-10-05', minutes: 25 }] });
    await expect(line(page).locator('[data-repeat-chip]')).toHaveCount(4);
    await expect(line(page).locator('[data-repeat-count]')).toHaveText('0/3');
    await chip(page, '책 읽기').click();
    await expect(chip(page, '책 읽기')).toHaveAttribute('aria-pressed', 'true');
    await expect(line(page).locator('[data-repeat-count]')).toHaveText('1/3');
    await expect.poll(() => writes(f.state).length).toBe(1);
    expect(writes(f.state)[0]).toMatchObject({ method: 'POST', body: { track_id: 'c', day: TODAY, workspace_id: 'w' } });
    // 기록만(연락)은 눌러도 n/m에 안 들어간다.
    await chip(page, '연락').click();
    await expect(chip(page, '연락')).toHaveAttribute('aria-pressed', 'true');
    await expect(line(page).locator('[data-repeat-count]')).toHaveText('1/3');
    // 다시 누르면 풀림(지우기 1번).
    await chip(page, '책 읽기').click();
    await expect(chip(page, '책 읽기')).toHaveAttribute('aria-pressed', 'false');
    await expect.poll(() => writes(f.state).length).toBe(3);
    expect(writes(f.state)[2]).toMatchObject({ method: 'DELETE' });
    await page.reload();
    await expect(chip(page, '연락')).toHaveAttribute('aria-pressed', 'true');
    await expect(chip(page, '책 읽기')).toHaveAttribute('aria-pressed', 'false');
    // 가로 넘침 없음, 줄은 한 줄 높이(콤팩트).
    const m = await page.evaluate(() => { const l = document.querySelector('#journalRoot [data-repeat-line]').getBoundingClientRect(); return { docW: document.documentElement.scrollWidth, vw: innerWidth, h: l.height }; });
    expect(m.docW).toBeLessThanOrEqual(m.vw);
    expect(m.h).toBeLessThanOrEqual(36);
    expect(await page.evaluate(() => window.__repeatDeviceWrites)).toEqual([]); // 기기 저장 0(서버 저장만)
    expect(f.errors).toEqual([]);
  });
}

test('412: 기록 칸 있는 것 — 했음과 함께 줄 아래 칸이 열리고 지난번 값이 채워짐, 칸을 떠나면 저장', async ({ page }) => {
  const f = await boot(page, 412, 915, { tracks: TRACKS, checks: [{ track_id: 'a', day: '2026-10-05', minutes: 25 }] });
  await chip(page, '걷기').click();
  const field = line(page).locator('[data-repeat-field="a"]');
  await expect(field).toBeVisible();
  const input = field.locator('[data-repeat-input="minutes"]');
  await expect(input).toHaveValue('25');
  await input.fill('30');
  await input.press('Enter');
  await expect.poll(() => f.state.checks.find(c => c.track_id === 'a' && c.day === TODAY)?.minutes).toBe(30);
  await expect(chip(page, '걷기')).toContainText('30분');
  // 칸이 하단바에 가리지 않는다.
  const box = await field.boundingBox(), tabs = await page.locator('.mobile-tabs').boundingBox();
  expect(box.y + box.height).toBeLessThanOrEqual(tabs.y + 1);
  // 뒤로가기 = 칸만 닫힘(값은 저장됨, 홈·주소 그대로).
  const url = page.url();
  await page.evaluate(() => history.back());
  await expect(field).toHaveCount(0);
  await expect(chip(page, '걷기')).toHaveAttribute('aria-pressed', 'true');
  expect(page.url()).toBe(url);
  expect(f.errors).toEqual([]);
});

test('412: 줄 자리 고정 — 목록이 늦게 와도 아래 [하루] 카드가 밀리지 않는다', async ({ page }) => {
  let release;
  const hold = new Promise(r => { release = r; });
  const f = await boot(page, 412, 915, { tracks: TRACKS, hold });
  const day = page.locator('#journalRoot [data-journal-day]');
  await expect(line(page)).toBeVisible();
  const before = (await day.boundingBox()).y, lineH = (await line(page).boundingBox()).height;
  release();
  await expect(line(page).locator('[data-repeat-chip]')).toHaveCount(4);
  expect(Math.abs((await day.boundingBox()).y - before)).toBeLessThanOrEqual(1);
  expect(Math.abs((await line(page).boundingBox()).height - lineH)).toBeLessThanOrEqual(1);
  expect(f.errors).toEqual([]);
});

test('412: [›]·꾹 누르기 = 아래 시트, 뒤로가기는 시트만 닫음, 시트는 하단바 위에서 끝남, 달력 날짜로 지난 날 넣기', async ({ page }) => {
  const f = await boot(page, 412, 915, { tracks: TRACKS, checks: [{ track_id: 'a', day: '2026-10-04' }, { track_id: 'a', day: '2026-10-05' }] });
  const url = page.url();
  await line(page).locator('[data-repeat-open]').click();
  const sheet = sheetBox(page);
  await expect(sheet).toHaveCount(1);
  await expect(sheet.locator('[data-repeat-item]')).toHaveCount(4);
  await expect(sheet.locator('[data-repeat-item="a"] .hrp-big')).toHaveText('연속 2일');
  await page.waitForTimeout(250); // 판이 다 올라온 뒤 잰다
  const sb = await sheet.boundingBox(), tabs = await page.locator('.mobile-tabs').boundingBox();
  expect(sb.y + sb.height).toBeLessThanOrEqual(tabs.y + 1);
  // 달력에서 지난 날(10월 1일) 넣기.
  await sheet.locator('[data-repeat-item="b"] [data-repeat-day="2026-10-01"]').click();
  await expect.poll(() => writes(f.state).at(-1)?.body).toMatchObject({ track_id: 'b', day: '2026-10-01' });
  await expect(sheet.locator('[data-repeat-item="b"] [data-repeat-day="2026-10-01"]')).toHaveAttribute('aria-pressed', 'true');
  // 미래 날은 누를 수 없다.
  await expect(sheet.locator('[data-repeat-item="b"] [data-repeat-day="2026-10-07"]')).toBeDisabled();
  // 뒤로가기 = 시트만 닫힘(홈 그대로).
  await page.evaluate(() => history.back());
  await expect(sheet).toHaveCount(0);
  await expect(line(page)).toBeVisible();
  expect(page.url()).toBe(url);
  // 칩 꾹 누르기 = 시트(칩은 눌리지 않음).
  const c = await chip(page, '물 마시기').boundingBox();
  const writesBefore = writes(f.state).length;
  await chip(page, '물 마시기').dispatchEvent('pointerdown', { pointerType: 'touch', clientX: c.x + 5, clientY: c.y + 5, button: 0, isPrimary: true });
  await page.waitForTimeout(700);
  await chip(page, '물 마시기').dispatchEvent('pointerup', { pointerType: 'touch', clientX: c.x + 5, clientY: c.y + 5, button: 0, isPrimary: true });
  await expect(sheetBox(page)).toHaveCount(1);
  expect(writes(f.state).length).toBe(writesBefore);
  await page.keyboard.press('Escape');
  await expect(sheetBox(page)).toHaveCount(0);
  expect(f.errors).toEqual([]);
});

test('412: 하나도 없으면 [+ 꾸준히] 하나만 — 만들기(이름·모양·주기) 뒤 칩이 생긴다', async ({ page }) => {
  const f = await boot(page, 412, 915, { tracks: [] });
  await expect(line(page).locator('[data-repeat-new]')).toHaveText('+ 꾸준히');
  await expect(line(page).locator('[data-repeat-chip]')).toHaveCount(0);
  await line(page).locator('[data-repeat-new]').click();
  const sheet = sheetBox(page);
  await expect(sheet.locator('[data-repeat-form]')).toBeVisible();
  await expect(sheet.locator('[data-repeat-shape]')).toHaveCount(5);
  await sheet.locator('[data-repeat-name]').fill('턱걸이');
  await sheet.locator('[data-repeat-shape="sets"]').click();
  await expect(sheet.locator('[data-repeat-cadence="weekly_n"]')).toHaveAttribute('aria-pressed', 'true');
  await sheet.locator('[data-repeat-per="2"]').click();
  await expect(sheet.locator('[data-repeat-name]')).toHaveValue('턱걸이');
  await sheet.locator('[data-repeat-form-save]').click();
  await expect(sheet.locator('[data-repeat-form]')).toHaveCount(0);
  await expect.poll(() => f.state.tracks.length).toBe(1);
  expect(f.state.tracks[0]).toMatchObject({ name: '턱걸이', shape: 'sets', cadence: 'weekly_n', per_week: 2 });
  await page.keyboard.press('Escape');
  await expect(chip(page, '턱걸이')).toHaveCount(1);
  // 모양 칩 5개가 폰 412에서 한 줄 넘치지 않는다(가로 넘침 없음).
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(f.errors).toEqual([]);
});

test('412: 수정 → 그만 챙기기는 줄에서 빠지고 기록은 남음, [칸 끄기]는 줄을 홈에서 뺌(서버 화면 기억)', async ({ page }) => {
  const f = await boot(page, 412, 915, { tracks: TRACKS });
  await line(page).locator('[data-repeat-open]').click();
  const sheet = sheetBox(page);
  await sheet.locator('[data-repeat-edit="d"]').click();
  await sheet.locator('[data-repeat-archive="d"]').click();
  await expect.poll(() => f.state.tracks.find(t => t.id === 'd').archived_at).not.toBeNull();
  await expect(sheet.locator('.hrp-old summary')).toHaveText('그만 챙긴 것 1');
  await expect(line(page).locator('[data-repeat-chip]')).toHaveCount(3);
  await sheet.locator('[data-repeat-off]').click();
  await expect(sheetBox(page)).toHaveCount(0);
  await expect(line(page)).toBeHidden();
  await expect.poll(() => f.home.prefs.value?.home_off).toEqual(['repeat']);
  expect(f.errors).toEqual([]);
});

test('1280: [›]·우클릭 = 옆 떠 있는 창, Esc로 닫힘, 바깥 누르면 닫힘', async ({ page }) => {
  const f = await boot(page, 1280, 900, { tracks: TRACKS });
  await line(page).locator('[data-repeat-open]').click();
  await expect(page.locator('#repeatPanel')).toBeVisible();
  const pb = await page.locator('#repeatPanel').boundingBox();
  expect(pb.x + pb.width).toBeLessThanOrEqual(1280);
  expect(pb.y + pb.height).toBeLessThanOrEqual(900);
  await page.keyboard.press('Escape');
  await expect(page.locator('#repeatPanel')).toHaveCount(0);
  await chip(page, '걷기').click({ button: 'right' });
  await expect(page.locator('#repeatPanel')).toBeVisible();
  expect(writes(f.state).length).toBe(0);
  await page.mouse.click(1270, 890);
  await expect(page.locator('#repeatPanel')).toHaveCount(0);
  expect(f.errors).toEqual([]);
});

test('표가 아직 없는 서버(DB 적용 전)면 칸째 없다', async ({ page }) => {
  const f = await boot(page, 412, 915, { missing: true });
  await expect.poll(() => f.state.calls.length).toBeGreaterThan(0);
  await expect(line(page)).toBeHidden();
  expect(f.errors).toEqual([]);
});
