import { test, expect } from '@playwright/test';
import { openHome } from './helpers/home-entry.mjs';
import { laidOutBox } from './helpers/laid-out.mjs';
import { repeatServer, repeatTrack as T, repeatEntry as E, REPEAT_TODAY as TODAY, gotoRepeatDetail } from './helpers/repeat-server.mjs';
// HAB-운동(요청 4184, 설계 docs/design/repeat-tracks.md 5-3·5-4·15-2 C·D절, 시안 ⑤⑥): 꾸준히 줄 아래 웨이트·달리기 빠른 입력과 시트 추이.
// 가짜 서버(tests/app-e2e/helpers/repeat-server.mjs)·가짜 종목 이름만. 시계 2026-10-06(화) 10:00 KST.
const line = page => page.locator('#journalRoot [data-journal-repeat]');
const chip = (page, name) => line(page).locator('[data-repeat-chip]', { hasText: name });
const panel = page => line(page).locator('.hrp-ex');
const writes = (s, path) => s.calls.filter(c => c.method !== 'GET' && (!path || c.path.endsWith(path)));
const TRACKS = [T('w', '웨이트', { shape: 'sets', cadence: 'weekly_n', per_week: 3 }), T('r', '달리기', { shape: 'distance', cadence: 'weekly_n', per_week: 3, sort: 1 })];
const PAST = [
  E('p1', 'w', '2026-10-01', 'sets', { exercise: '스쿼트', sets: [{ kg: 60, reps: 8 }, { kg: 60, reps: 8 }, { kg: 60, reps: 8 }] }),
  E('p2', 'w', '2026-09-28', 'sets', { exercise: '스쿼트', sets: [{ kg: 55, reps: 8 }, { kg: 55, reps: 8 }] }),
  E('p3', 'w', '2026-10-01', 'sets', { exercise: '턱걸이', sets: [{ kg: 0, reps: 10 }] }),
  E('p4', 'r', '2026-10-05', 'distance', { sport: 'run', meters: 4000, seconds: 1390 }),
];
async function boot(page, width, height, opts = {}) {
  await page.setViewportSize({ width, height });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const srv = repeatServer(page, { tracks: TRACKS, entries: PAST, ...opts });
  const home = await openHome(page, { repeatLine: true, beforeLoad: srv.install });
  await expect(line(page).locator('[data-repeat-chip]')).toHaveCount(2);
  return { ...srv, home, errors };
}

for (const [width, height] of [[412, 915], [1280, 900]]) {
  test(`${width}: 웨이트 — 칩 한 번 = 했음 + 칸, 종목 칩 = 지난번 세트 그대로 한 줄, [+세트] = 윗줄 복사, 볼륨 글자`, async ({ page }) => {
    const f = await boot(page, width, height);
    await chip(page, '웨이트').click();
    await expect(chip(page, '웨이트')).toHaveAttribute('aria-pressed', 'true');
    await expect(panel(page)).toBeVisible();
    // 최근 종목 칩(최근 순): 스쿼트·턱걸이.
    await expect(panel(page).locator('[data-ex-pick]')).toHaveText(['스쿼트', '턱걸이']);
    await panel(page).locator('[data-ex-pick="스쿼트"]').click();
    await expect.poll(() => writes(f.state, 'app_repeat_entries').length).toBe(1);
    expect(writes(f.state, 'app_repeat_entries')[0]).toMatchObject({ method: 'POST', body: { track_id: 'w', day: TODAY, kind: 'sets', data: { exercise: '스쿼트', sets: [{ kg: 60, reps: 8 }, { kg: 60, reps: 8 }, { kg: 60, reps: 8 }] } } });
    await expect(panel(page).locator('[data-ex-set]')).toHaveCount(3);
    await expect(panel(page).locator('[data-ex-vol]')).toHaveText('볼륨 1,440kg');
    await expect(panel(page).locator('[data-ex-sum]')).toHaveText('60kg × 8회 × 3세트');
    // 같은 종목 칩을 다시 눌러도 줄이 둘 생기지 않는다.
    await panel(page).locator('[data-ex-pick="스쿼트"]').click();
    await page.waitForTimeout(300);
    expect(writes(f.state, 'app_repeat_entries').length).toBe(1);
    // [+세트] 한 번 = 윗줄 복사 + 저장 1번.
    await panel(page).locator('[data-ex-add-set]').click();
    await expect(panel(page).locator('[data-ex-set]')).toHaveCount(4);
    await expect.poll(() => f.state.entries.find(e => e.day === TODAY)?.data.sets.length).toBe(4);
    await expect(panel(page).locator('[data-ex-sum]')).toHaveText('60kg × 8회 × 4세트');
    // ‒＋ 빠르게 여러 번 = 마지막 값 하나만 저장(묶어 보냄).
    const before = writes(f.state, 'app_repeat_entries').length;
    const plus = panel(page).locator('[data-ex-set="0"] [data-ex-step="kg"][data-ex-d="2.5"]');
    await plus.click(); await plus.click(); await plus.click();
    await expect(panel(page).locator('[data-ex-set="0"] [data-ex-kg]')).toHaveValue('67.5');
    await expect.poll(() => f.state.entries.find(e => e.day === TODAY)?.data.sets[0].kg).toBe(67.5);
    expect(writes(f.state, 'app_repeat_entries').length).toBe(before + 1);
    await expect(chip(page, '웨이트')).not.toContainText('1종목'); // 칩에는 값 글자 없음(요청 4312) — 값은 연 칸에서
    // RC6-01: 같은 줄 단추(‒＋·✕)는 폭이 같다 — 좁은 폭에서 ✕만 줄어들지 않는다(검증 발견).
    const btnW = await panel(page).locator('[data-ex-set="0"]').evaluate(row => [...row.querySelectorAll('button')].map(b => Math.round(b.getBoundingClientRect().width)));
    expect(new Set(btnW).size, `세트 줄 단추 폭 ${btnW.join(',')}`).toBe(1);
    // 가로 넘침 없음.
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(f.errors).toEqual([]);
  });
}

test('412: 웨이트 — 새 종목은 [+종목] 이름 칸, 줄 [삭제]는 휴지통 + [되돌리기], 했음 칩 다시 누르면 칸만 닫힘', async ({ page }) => {
  const f = await boot(page, 412, 915);
  await chip(page, '웨이트').click();
  await panel(page).locator('[data-ex-adding]').click();
  const name = panel(page).locator('[data-ex-new]');
  await expect(name).toBeFocused();
  await name.fill('벤치프레스');
  await name.press('Enter');
  await expect.poll(() => f.state.entries.filter(e => e.day === TODAY).map(e => e.data.exercise)).toEqual(['벤치프레스']);
  expect(f.state.entries.find(e => e.day === TODAY).data.sets).toEqual([{ kg: 20, reps: 10 }]);
  await expect(panel(page).locator('[data-ex-pick][aria-pressed="true"]')).toHaveText('벤치프레스');
  // 삭제 = 휴지통(deleted_at), 지우기 요청 없음, [되돌리기]로 돌아옴.
  // 저장 응답이 와서 화면 줄이 임시(tmp-) 항목에서 실제 항목으로 바뀐 뒤에만 누른다(임시 항목의 삭제 누름은 앱이 무시한다).
  await expect(panel(page).locator('[data-ex-trash]:not([data-ex-trash^="tmp-"])')).toHaveCount(1);
  await panel(page).locator('[data-ex-trash]').click();
  await expect.poll(() => f.state.entries.find(e => e.data.exercise === '벤치프레스')?.deleted_at).toBeTruthy();
  expect(f.state.calls.filter(c => c.method === 'DELETE' && c.path.endsWith('app_repeat_entries'))).toEqual([]);
  await expect(panel(page).locator('[data-ex-set]')).toHaveCount(0);
  await page.getByRole('button', { name: '되돌리기' }).click();
  await expect.poll(() => f.state.entries.find(e => e.data.exercise === '벤치프레스')?.deleted_at).toBeNull();
  await expect(panel(page).locator('[data-ex-pick][aria-pressed="true"]')).toHaveText('벤치프레스');
  // 그날 기록이 있으면 했음 칩을 다시 눌러도 풀지 않고 칸만 닫힌다.
  await chip(page, '웨이트').click();
  await expect(panel(page)).toHaveCount(0);
  await expect(chip(page, '웨이트')).toHaveAttribute('aria-pressed', 'true');
  expect(f.state.calls.filter(c => c.method === 'DELETE')).toEqual([]);
  expect(f.errors).toEqual([]);
});

test('412: 달리기 — 거리·시간 두 칸이 맞으면 저장, 페이스는 계산 글자, 칩에 그날 거리, 뒤로가기 = 칸만 닫힘', async ({ page }) => {
  const f = await boot(page, 412, 915);
  await chip(page, '달리기').click();
  const row = panel(page).locator('[data-ex-run-draft]');
  await expect(row.locator('[data-ex-sport="run"]')).toHaveAttribute('aria-pressed', 'true');
  await row.locator('[data-ex-dist]').fill('5.02');
  await row.locator('[data-ex-dist]').press('Enter');
  expect(writes(f.state, 'app_repeat_entries').length).toBe(0); // 시간이 없으면 아직 저장 안 함
  await row.locator('[data-ex-time]').fill('28:04');
  await row.locator('[data-ex-time]').press('Enter');
  await expect.poll(() => writes(f.state, 'app_repeat_entries').at(-1)?.body).toMatchObject({ kind: 'distance', data: { sport: 'run', meters: 5020, seconds: 1684 } });
  await expect(panel(page).locator('[data-ex-run] [data-ex-pace]')).toHaveText(`5'35"/km`);
  await expect(chip(page, '달리기')).not.toContainText('5.02km'); // 칩에는 값 글자 없음(요청 4312) — 값은 연 칸에서
  // 칸이 하단바에 가리지 않는다.
  // 저장 답이 오면 칸을 다시 그린다 — 재는 순간 옛 칸이 떨어져 나가 null이 되지 않게, 붙어 있는 칸을 잰다(CIFIX).
  const box = await laidOutBox(panel(page)), tabs = await laidOutBox(page.locator('.mobile-tabs'));
  expect(box.y + box.height).toBeLessThanOrEqual(tabs.y + 1);
  const url = page.url();
  await page.evaluate(() => history.back());
  await expect(panel(page)).toHaveCount(0);
  expect(page.url()).toBe(url);
  expect(f.errors).toEqual([]);
});

test('412: 시트 — 웨이트 종목별 추이(최고 무게·최고 볼륨)·이번 주 합, 달리기 이번 주 거리·평균 페이스', async ({ page }) => {
  const f = await boot(page, 412, 915);
  await line(page).locator('[data-repeat-open]').click();
  const sheet = page.locator('#repeatSheet[open]');
  await gotoRepeatDetail(sheet, 'w');
  await expect(sheet.locator('[data-repeat-item="w"] [data-ex-trend="스쿼트"]')).toContainText('최고 60kg · 최고 볼륨 1,440kg');
  await expect(sheet.locator('[data-repeat-item="w"] [data-ex-trend="스쿼트"] .hrp-spark i')).toHaveCount(2);
  await expect(sheet.locator('[data-repeat-item="w"] [data-ex-week]')).toHaveText('이번 주 아직 없음'); // 지난 기록은 지난주(10-01)라 이번 주(10-05~) 합은 없음 — 합 계산은 단위 시험
  await gotoRepeatDetail(sheet, 'r');
  await expect(sheet.locator('[data-repeat-item="r"] [data-ex-week]')).toHaveText(`달리기 1회 · 4.00km · 23:10 · 평균 5'48"/km · 가장 긴 4.00km`);
  expect(f.errors).toEqual([]);
});
