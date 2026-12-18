// HOME-급한것(요청 #4510, 고른 안 docs/design/approved/home-urgent.md): 홈 맨 위 '급한 것' 한 줄 계산(app/home-urgent-model.mjs).
// 가짜 자료만(가상지부·가상회사).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {daysLate, lateText, urgentLine, readUrgentPromises, URGENT_PROMISE_CAP, URGENT_PROMISE_ROWS} from '../app/home-urgent-model.mjs';
import {overdueRecordsPath} from '../app/ledger-browse-model.mjs';

const TODAY = '2026-12-16';
const task = (id, title, due) => ({id, text: title, task: {id, title, due: `${due}T00:00:00.000Z`, status: 'needsAction'}, open: {type: 'task', id}});
const TASKS = {loading: false, todo: [task('t3', '홍보물 시안 검토', TODAY)], overdue: [task('t1', '교섭 자료 2차 수정', '2026-12-13'), task('t2', '가상지부 회비 정리', '2026-12-15')]};

const row = (id, title, who, day) => ({id, title, counterparty: who, followUpOn: day});
const PROMISES = {status: 'ok', count: 2, items: [row('p1', '가상회사 견적 회신', '가상회사 담당', '2026-12-13'), row('p2', '시안 전달', '', '2026-12-15')]};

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

test('한 줄 = 지남 · 오늘 마감 · 약속 지남(다음 일정 글자 없음), 펼칠 항목은 지남 → 오늘 마감 → 약속 한 줄씩', () => {
  const line = urgentLine({tasks: TASKS, promises: PROMISES, today: TODAY});
  assert.equal(line.ready, true);
  assert.equal(line.empty, false);
  assert.equal(line.text, '지남 2 · 오늘 마감 1 · 약속 지남 2');
  assert.doesNotMatch(JSON.stringify(line), /다음 \d|남은 일정/);
  assert.deepEqual(line.parts.map(p => [p.key, p.count, p.late]), [['over', 2, true], ['due', 1, false], ['promise', 2, true]]);
  assert.deepEqual(line.items.map(i => [i.key, i.text]), [
    ['over', '교섭 자료 2차 수정'], ['over', '가상지부 회비 정리'], ['due', '홍보물 시안 검토'],
    ['promise', '12-13(3일 지남) · 가상회사 견적 회신 · 가상회사 담당'], ['promise', '12-15(1일 지남) · 시안 전달']]);
  assert.deepEqual(line.items[0].open, {type: 'task', id: 't1'}, '항목을 누르면 그 할 일로');
  assert.equal(line.items[3].open, null, '약속은 보기만');
});

test('약속 줄은 5줄까지, 나머지는 그 밖 n건', () => {
  const items = Array.from({length: 7}, (_, i) => row(`p${i}`, `약속 ${i}`, '상대', '2026-12-10'));
  const line = urgentLine({tasks: {loading: false, todo: [], overdue: []}, promises: {status: 'ok', count: 7, items}, today: TODAY});
  assert.equal(line.items.filter(i => i.key === 'promise').length, URGENT_PROMISE_ROWS);
  assert.equal(line.items.at(-1).text, '그 밖 2건');
  assert.equal(urgentLine({tasks: {loading: false, todo: [], overdue: []}, promises: {status: 'ok', count: 5, items: items.slice(0, 5)}, today: TODAY}).items.some(i => i.key === 'promise-more'), false);
});

test('급한 것이 하나도 없으면 empty(화면은 줄을 그리지 않음)', () => {
  const none = urgentLine({tasks: {loading: false, todo: [], overdue: []}, promises: {status: 'ok', count: 0, items: []}, today: TODAY});
  assert.equal(none.empty, true);
  assert.deepEqual(none.parts, []);
  assert.deepEqual(none.items, []);
  assert.equal(none.text, '');
});

test('RC5-01 처음 그리기: 둘 중 하나라도 받는 중이면 ready:false(다 받은 뒤 한 번에)', () => {
  const base = {tasks: TASKS, promises: PROMISES, today: TODAY};
  assert.deepEqual(urgentLine({...base, tasks: {loading: true}}), {ready: false});
  assert.deepEqual(urgentLine({...base, promises: {status: 'loading'}}), {ready: false});
  assert.deepEqual(urgentLine({}), {ready: false});
});

test('못 받음: 약속을 못 받으면 그 칸만 뺀다', () => {
  const noPromise = urgentLine({tasks: TASKS, promises: {status: 'failed'}, today: TODAY});
  assert.equal(noPromise.text, '지남 2 · 오늘 마감 1');
  assert.equal(noPromise.items.some(i => i.key.startsWith('promise')), false);
});

test('약속 숫자는 상한까지만 세고 넘으면 99+', () => {
  const items = Array.from({length: 5}, (_, i) => row(`p${i}`, `약속 ${i}`, '', '2026-12-10'));
  const line = urgentLine({tasks: {loading: false, todo: [], overdue: []}, promises: {status: 'ok', count: URGENT_PROMISE_CAP, items}, today: TODAY});
  assert.equal(line.parts[0].text, '99+');
  assert.equal(line.items.at(-1).text, '그 밖 95건');
});

test('D① 약속 읽기: 원장 안 지킨 약속과 같은 경로(제목·상대·확인일 포함), 주인 작업공간 하나', async () => {
  const path = overdueRecordsPath('ws-1', TODAY, URGENT_PROMISE_CAP);
  assert.match(path, /select=[^&]*title[^&]*counterparty[^&]*follow_up_on/);
  assert.match(path, /workspace_id=eq\.ws-1&kind=eq\.commitment&commitment_status=eq\.waiting&validity=in\.\(current,needs_check\)&follow_up_on=lt\.2026-12-16/);
  const asked = [];
  const rt = {api: async (p, opts) => { asked.push([p, opts]); return [{id: 'a', title: '약속 가', counterparty: '상대 가', follow_up_on: '2026-12-10'}, {id: 'b', title: '약속 나', follow_up_on: '2026-12-11'}]; }};
  const got = await readUrgentPromises({rt, workspaceId: 'ws-1', today: TODAY});
  assert.equal(got.status, 'ok');
  assert.equal(got.count, 2);
  assert.deepEqual(got.items[0], {id: 'a', title: '약속 가', counterparty: '상대 가', followUpOn: '2026-12-10'});
  assert.equal(asked[0][0], path);
  assert.deepEqual(await readUrgentPromises({rt: {api: async () => { throw new Error('401'); }}, workspaceId: 'ws-1', today: TODAY}), {status: 'failed'});
  assert.deepEqual(await readUrgentPromises({rt: {api: async () => ({})}, workspaceId: 'ws-1', today: TODAY}), {status: 'failed'});
  assert.deepEqual(await readUrgentPromises({rt, workspaceId: '', today: TODAY}), {status: 'failed'});
});

test('모델은 순수: DOM·기기 저장을 쓰지 않는다', () => {
  const src = readFileSync(new URL('../app/home-urgent-model.mjs', import.meta.url), 'utf8').replace(/\/\/.*$/gm, '');
  assert.doesNotMatch(src, /document\.|window\.|Storage\b/);
});
