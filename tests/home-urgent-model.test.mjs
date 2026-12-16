// HOME-급한것(요청 #4510, 고른 안 docs/design/approved/home-urgent.md): 홈 맨 위 '급한 것' 한 줄 계산(app/home-urgent-model.mjs).
// 가짜 자료만(가상지부·가상회사).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {daysLate, lateText, nextEvent, nextText, urgentLine, readUrgentPromises, URGENT_PROMISE_CAP} from '../app/home-urgent-model.mjs';
import {overduePromiseIdsPath, overdueRecordsPath} from '../app/ledger-browse-model.mjs';

const TODAY = '2026-12-16';
const NOW = Date.parse('2026-12-16T14:12:00+09:00');
const task = (id, title, due) => ({id, text: title, task: {id, title, due: `${due}T00:00:00.000Z`, status: 'needsAction'}, open: {type: 'task', id}});
const ev = (id, title, start, end, extra = {}) => ({id, title, start: `2026-12-16T${start}:00+09:00`, end: `2026-12-16T${end}:00+09:00`, ...extra});
const TASKS = {loading: false, todo: [task('t3', '홍보물 시안 검토', TODAY)], overdue: [task('t1', '교섭 자료 2차 수정', '2026-12-13'), task('t2', '가상지부 회비 정리', '2026-12-15')]};
const EVENTS = {loading: false, items: [ev('e1', '주간 회의', '09:30', '10:30'), ev('e2', '가상지부 현장 방문', '15:00', '16:30'), ev('e3', '다음 주 일정 맞춤', '18:00', '18:30')]};

test('B①: 지남 날수는 서울 날짜끼리 뺀다(지나지 않았거나 날짜가 아니면 0)', () => {
  assert.equal(daysLate('2026-12-13', TODAY), 3);
  assert.equal(daysLate('2026-12-15', TODAY), 1);
  assert.equal(daysLate(TODAY, TODAY), 0);
  assert.equal(daysLate('2026-12-20', TODAY), 0);
  assert.equal(daysLate('', TODAY), 0);
  assert.equal(daysLate('2026-11-30', '2026-12-01'), 1, '달이 바뀌어도');
  assert.equal(lateText(3), '3일 지남');
  assert.equal(lateText(0), '');
});

test('다음 일정: 끝이 지금 뒤인 첫 일정, 시작했으면 (지금), 종일은 뺌', () => {
  assert.equal(nextEvent(EVENTS.items, NOW).title, '가상지부 현장 방문');
  assert.equal(nextText(nextEvent(EVENTS.items, NOW)), '다음 15:00 가상지부 현장 방문');
  const during = nextEvent(EVENTS.items, Date.parse('2026-12-16T15:20:00+09:00'));
  assert.equal(during.now, true);
  assert.equal(nextText(during), '다음 15:00 가상지부 현장 방문 (지금)');
  assert.equal(nextEvent([{id: 'a', title: '연말 휴무', allDay: true, start: TODAY, end: '2026-12-17'}], NOW), null);
  assert.equal(nextEvent(EVENTS.items, Date.parse('2026-12-16T19:00:00+09:00')), null);
  assert.equal(nextText(null), '남은 일정 없음');
  assert.deepEqual(nextEvent([ev('e9', '', '16:00', '17:00', {calendarId: 'cal-x'})], NOW).open, {type: 'event', id: 'e9', calendarId: 'cal-x'});
});

test('A①·D①: 한 줄 = 지남 · 오늘 마감 · 약속 지남 · 다음 일정, 펼칠 항목은 지남(오래된 것 먼저) → 오늘 마감 → 약속 → 일정', () => {
  const line = urgentLine({tasks: TASKS, events: EVENTS, promises: {status: 'ok', count: 1}, today: TODAY, now: NOW});
  assert.equal(line.ready, true);
  assert.equal(line.calm, false);
  assert.equal(line.text, '지남 2 · 오늘 마감 1 · 약속 지남 1 · 다음 15:00 가상지부 현장 방문');
  assert.deepEqual(line.parts.map(p => [p.key, p.count, p.late]), [['over', 2, true], ['due', 1, false], ['promise', 1, true]]);
  assert.deepEqual(line.items.map(i => [i.key, i.text, i.dayText]), [
    ['over', '교섭 자료 2차 수정', '3일 지남'], ['over', '가상지부 회비 정리', '1일 지남'], ['due', '홍보물 시안 검토', '오늘'],
    ['promise', '기한 지난 약속 1건', ''], ['event', '가상지부 현장 방문', '']]);
  assert.deepEqual(line.items[0].open, {type: 'task', id: 't1'}, '항목을 누르면 그 할 일로');
  assert.equal(line.items[0].task.id, 't1', '끝냄·내일로 미루기는 그 할 일 원본으로');
});

test('C①: 급한 것이 없으면 같은 자리 한 줄 "급한 것 없음 · 다음 …"', () => {
  const calm = urgentLine({tasks: {loading: false, todo: [], overdue: []}, events: EVENTS, promises: {status: 'ok', count: 0}, today: TODAY, now: NOW});
  assert.equal(calm.calm, true);
  assert.equal(calm.text, '급한 것 없음 · 다음 15:00 가상지부 현장 방문');
  assert.deepEqual(calm.parts, []);
  const empty = urgentLine({tasks: {loading: false, todo: [], overdue: []}, events: {loading: false, items: []}, promises: {status: 'ok', count: 0}, today: TODAY, now: NOW});
  assert.equal(empty.text, '급한 것 없음 · 남은 일정 없음');
  assert.deepEqual(empty.items, []);
});

test('RC5-01 처음 그리기: 셋 중 하나라도 받는 중이면 ready:false(숫자가 바뀌며 깜박이지 않게 다 받은 뒤 한 번에)', () => {
  const base = {tasks: TASKS, events: EVENTS, promises: {status: 'ok', count: 1}, today: TODAY, now: NOW};
  assert.deepEqual(urgentLine({...base, tasks: {loading: true}}), {ready: false});
  assert.deepEqual(urgentLine({...base, events: {loading: true, items: []}}), {ready: false});
  assert.deepEqual(urgentLine({...base, promises: {status: 'loading'}}), {ready: false});
  assert.deepEqual(urgentLine({}), {ready: false});
});

test('못 받음: 약속 숫자를 못 받으면 그 칸만 빼고, 일정을 못 받으면 다음 일정 없음', () => {
  const noPromise = urgentLine({tasks: TASKS, events: EVENTS, promises: {status: 'failed'}, today: TODAY, now: NOW});
  assert.equal(noPromise.text, '지남 2 · 오늘 마감 1 · 다음 15:00 가상지부 현장 방문');
  assert.equal(noPromise.items.some(i => i.key === 'promise'), false);
  const noEvents = urgentLine({tasks: TASKS, events: {loading: false, failed: ['events'], items: []}, promises: {status: 'ok', count: 0}, today: TODAY, now: NOW});
  assert.equal(noEvents.text, '지남 2 · 오늘 마감 1 · 남은 일정 없음');
});

test('약속 숫자는 상한까지만 세고 넘으면 99+', () => {
  const line = urgentLine({tasks: {loading: false, todo: [], overdue: []}, events: EVENTS, promises: {status: 'ok', count: URGENT_PROMISE_CAP}, today: TODAY, now: NOW});
  assert.equal(line.parts[0].text, '99+');
  assert.equal(line.items[0].text, '기한 지난 약속 99+건');
});

test('D① 원장 숫자 읽기: 원장 안 지킨 약속과 같은 조건, id만(제목·내용은 받지 않음), 주인 작업공간 하나', async () => {
  const path = overduePromiseIdsPath('ws-1', TODAY, URGENT_PROMISE_CAP);
  assert.match(path, /select=id&limit=100$/);
  const cond = p => p.replace(/&select=.*$/, '');
  assert.equal(cond(path), cond(overdueRecordsPath('ws-1', TODAY)), '조건은 원장 안 지킨 약속과 같다');
  assert.match(path, /workspace_id=eq\.ws-1&kind=eq\.commitment&commitment_status=eq\.waiting&validity=in\.\(current,needs_check\)&follow_up_on=lt\.2026-12-16/);
  const asked = [];
  const rt = {api: async (p, opts) => { asked.push([p, opts]); return [{id: 'a'}, {id: 'b'}]; }};
  assert.deepEqual(await readUrgentPromises({rt, workspaceId: 'ws-1', today: TODAY}), {status: 'ok', count: 2});
  assert.equal(asked[0][0], path);
  assert.deepEqual(await readUrgentPromises({rt: {api: async () => { throw new Error('401'); }}, workspaceId: 'ws-1', today: TODAY}), {status: 'failed'});
  assert.deepEqual(await readUrgentPromises({rt: {api: async () => ({})}, workspaceId: 'ws-1', today: TODAY}), {status: 'failed'});
  assert.deepEqual(await readUrgentPromises({rt, workspaceId: '', today: TODAY}), {status: 'failed'});
});

test('모델은 순수: DOM·localStorage를 쓰지 않는다', () => {
  const src = readFileSync(new URL('../app/home-urgent-model.mjs', import.meta.url), 'utf8').replace(/\/\/.*$/gm, '');
  assert.doesNotMatch(src, /document\.|window\.|localStorage|sessionStorage/);
});
