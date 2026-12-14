import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

// FW111-4a FORGETWORK ④-a(요청 #4411): 잊지 말기 '다가오는 것' 묶음 계산 — 업무 달력만 · 반복 회의·하루 종일 제외 · 하루 전 아침부터 · 준비됨/끔 표 · 곧 기한 할 일 · 홈 숫자 한 곳.
const model = await import('../app/forget-upcoming-model.mjs');
const count = await import('../app/inbox-count.js');
const prefs = await import('../app/view-prefs.js');
const read = f => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
// 지어낸 일정: 한국 시간 2026-12-15 10:00(= UTC 01:00)
const ev = (id, over = {}) => ({id, title: `가상 회의 ${id}`, start: '2026-12-15T10:00:00+09:00', end: '2026-12-15T11:00:00+09:00', allDay: false, recurring: false, calendarName: '업무', ...over});
const at = (day, hh, mm = 0) => new Date(`${day}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00+09:00`);
const NOW = at('2026-12-14', 9); // 하루 전 아침 9시

test('업무 달력의 내일 일정은 하루 전 아침(오전 6시)부터 보인다', () => {
  const events = [ev('a')];
  assert.deepEqual(model.prepEvents(events, {now: at('2026-12-14', 5, 59), calName: '업무'}), [], '아침 전에는 아직');
  assert.equal(model.prepEvents(events, {now: at('2026-12-14', 6), calName: '업무'}).length, 1);
  assert.equal(model.prepEvents(events, {now: NOW, calName: '업무'}).length, 1);
  assert.deepEqual(model.prepEvents(events, {now: at('2026-12-13', 23), calName: '업무'}), [], '이틀 전은 아님');
});
test('당일은 시작 전까지만, 지난 일정은 빠진다', () => {
  const events = [ev('a')];
  assert.equal(model.prepEvents(events, {now: at('2026-12-15', 8), calName: '업무'}).length, 1);
  assert.equal(model.prepEvents(events, {now: at('2026-12-15', 10, 1), calName: '업무'}).length, 0);
});
test('업무 달력만: 다른 달력·취소된 일정은 뺀다(이름은 대소문자·띄어쓰기 무시, 이름이 없으면 모든 달력)', () => {
  const events = [ev('a'), ev('b', {calendarName: '개인'}), ev('c', {status: 'cancelled'})];
  assert.deepEqual(model.prepEvents(events, {now: NOW, calName: ' 업무 '}).map(x => x.id), ['a']);
  assert.deepEqual(model.prepEvents(events, {now: NOW, calName: ''}).map(x => x.id), ['a', 'b']);
});
test('반복 회의와 하루 종일 일정은 뺀다', () => {
  const events = [ev('a'), ev('r', {recurring: true}), ev('d', {allDay: true, start: '2026-12-15', end: '2026-12-16'}), ev('d2', {start: '2026-12-15', end: '2026-12-16'})];
  assert.deepEqual(model.prepEvents(events, {now: NOW, calName: '업무'}).map(x => x.id), ['a']);
});
test('준비됨·알림 끄기 표에 있으면 빠지고, 같은 일정의 다른 날짜는 영향 없다', () => {
  const events = [ev('a')];
  assert.equal(model.prepEvents(events, {now: NOW, calName: '업무', marks: ['d:a:2026-12-15']}).length, 0);
  assert.equal(model.prepEvents(events, {now: NOW, calName: '업무', marks: ['o:a:2026-12-15']}).length, 0);
  assert.equal(model.prepEvents(events, {now: NOW, calName: '업무', marks: ['d:a:2026-12-22']}).length, 1);
});
test('곧 기한 할 일: 기한이 내일이고 3일 이상 전에 손댄 것만(방금 만든 것·끝낸 것·다른 날 기한은 뺀다)', () => {
  const task = (id, over = {}) => ({id, title: `가상 할 일 ${id}`, status: 'needsAction', due: '2026-12-15T00:00:00.000Z', updated: '2026-12-02T03:00:00.000Z', ...over});
  const got = model.dueSoonTasks([task('t1'), task('t2', {updated: '2026-12-13T03:00:00.000Z'}), task('t3', {status: 'completed'}), task('t4', {due: '2026-12-16T00:00:00.000Z'}), task('t5', {due: null})], {now: NOW});
  assert.deepEqual(got.map(x => x.id), ['t1']);
});
test('한 묶음은 시각 순, 줄 글은 내일/오늘 시각 제목', () => {
  const tasks = [{id: 't1', title: '가상 정리', status: 'needsAction', due: '2026-12-15T00:00:00.000Z', updated: '2026-12-01T00:00:00.000Z'}];
  const items = model.upcomingItems({events: [ev('b', {start: '2026-12-15T14:00:00+09:00'}), ev('a')], tasks, now: NOW, calName: '업무'});
  assert.deepEqual(items.map(x => `${x.kind}:${x.id}`), ['task:t1', 'event:a', 'event:b'], '할 일(0시)·10시·14시');
  assert.match(model.upcomingLine(items[1], NOW).body, /^내일 10:00 가상 회의 a$/);
  assert.equal(model.upcomingLine(items[0], NOW).body, '할 일 · 가상 정리');
});
test('홈 숫자는 같은 함수 한 곳(forgetOpenCount)에 다가오는 것을 더한다', () => {
  assert.equal(count.forgetOpenCount({updates: 2, upcoming: 3}), 5);
  assert.equal(count.forgetOpenCount({updates: 2, upcoming: null}), 2);
  assert.equal(count.forgetOpenCount({updates: null, upcoming: 3}), null);
  assert.match(read('app/home-summary.js'), /readUpcomingCount/);
  assert.match(read('app/forget-list.js'), /upcoming: upcoming\.loaded/);
});
test('서버 저장 칸: upcoming_done은 일정 id·날짜 표만, 제목·기기 저장 없음', () => {
  assert.ok(prefs.KEYS.includes('upcoming_done'));
  assert.equal(prefs.validValue('upcoming_done', ['d:abc123:2026-12-15', 'o:abc_1:2026-12-15']), true);
  assert.equal(prefs.validValue('upcoming_done', ['d:가상 회의:2026-12-15']), false);
  assert.equal(prefs.validValue('upcoming_done', []), false);
  assert.equal(prefs.validValue('upcoming_done', ['x:abc:2026-12-15']), false);
  assert.equal(prefs.validValue('upcoming_done', Array.from({length: 41}, (_, i) => `d:e${i}:2026-12-15`)), false);
  const src = read('app/forget-upcoming.js') + read('app/forget-upcoming-model.mjs');
  for (const word of ['local' + 'Storage', 'session' + 'Storage', 'indexed' + 'DB']) assert.ok(!src.includes(word), `기기 저장 낱말 없음: ${word}`);
  assert.ok(!/openai|anthropic|ai-assist/i.test(src), 'AI 호출 없음');
});
