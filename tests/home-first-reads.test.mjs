// SPEED117(요청 #4488): 홈 오늘 [하루]의 구글 읽기 주소는 home-first-reads.mjs 한 곳. 앱 시작이 미리 보내는 주소와
// 업무일지(journal-data.js)가 실제로 묻는 주소가 같아야 미리 보낸 결과를 받아 쓴다(다르면 읽기가 두 번 간다).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { homeFirstReadPaths, startsOnHomeToday } from '../app/home-first-reads.mjs';
import { readWeekScheduleEvents, readDoneTasksWindow, viewWeekStart, todayKey } from '../app/journal-data.js';

test('the start addresses that open home today, and only those', () => {
  for (const s of ['', '?view=home', '?view=journal', '?write=note']) assert.equal(startsOnHomeToday(s), true, s);
  for (const s of ['?view=calendar', '?view=home&day=2026-12-01', '?view=home&mode=week', '?project=p1', '?view=basket&pane=note', '?view=weekly']) assert.equal(startsOnHomeToday(s), false, s);
  assert.deepEqual(homeFirstReadPaths('?view=calendar'), []);
});

test('the early paths are exactly the ones home today asks for first', async () => {
  const asked = [];
  const rt = {context: {read: () => ({user: {id: 'u'}, workspace: {id: 'w'}})}, api: async path => {
    asked.push(path);
    if (path.includes('action=status')) return {connected: true, calendars: []};
    if (path.includes('google-calendar')) return {events: []};
    return {tasks: [], completed_days: 8};
  }};
  await readWeekScheduleEvents(viewWeekStart(todayKey()), rt);
  await readDoneTasksWindow(rt);
  assert.deepEqual([...asked].sort(), [...homeFirstReadPaths('')].sort());
});

test('the week is Sunday to Saturday in Korea time, read as one range', () => {
  // 2026-12-15 (화) 오전 한국 시각 → 그 주 일요일 12-13 0시 ~ 12-20 0시.
  const [events, status, tasks] = homeFirstReadPaths('', new Date('2026-12-15T01:00:00+09:00'));
  const u = new URL(events, 'https://x.invalid');
  assert.equal(u.searchParams.get('timeMin'), '2026-12-12T15:00:00.000Z');
  assert.equal(u.searchParams.get('timeMax'), '2026-12-19T15:00:00.000Z');
  assert.equal(status, '/functions/v1/google-calendar?action=status');
  assert.equal(tasks, '/functions/v1/google-tasks?action=tasks&completed_days=8');
});
