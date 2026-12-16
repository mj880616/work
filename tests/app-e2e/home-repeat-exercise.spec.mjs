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

// HABITAPPLY(확정 시안, 12/15): 세부의 웨이트 종목별 추이·달리기 이번 주 합 줄은 시안 세부(판단 줄 + 그림 + 달력)로 바뀌어 시트에 없다 — 시트 그림은 home-repeat-cards·habit-view-match가 본다.
