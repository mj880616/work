// WEEKLY-요약표사업관리마감: 사업 관리 요약표가 양식 묶음을 묻는 공용 읽기(app/weekly-area-groups.js).
// 묻는 순간 읽기 시작 · 읽는 동안 pending · 끝나면 한 번 알림 · 바탕 없음은 기다리지 않음 · 읽기 실패는 failed(더 기다리지 않음). 합성 값만.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createWeekGroupSource} from '../app/weekly-area-groups.js';

const draft = {startDraft: (team, o) => ({team, o}), areaGroups: (base, me, names) => new Map(names.map(n => [n, `묶음-${me}`]))};
const ready = {status: 'ready', team: {}, me: '가상 담당', date: 'd', draft, places: null};
const later = () => { let go; const p = new Promise(r => { go = r; }); return {p, go}; };

test('묻는 순간 읽기를 시작하고, 읽는 동안 pending, 끝나면 한 번만 알린다', async () => {
  const gate = later(), calls = [], told = [];
  const src = createWeekGroupSource({load: week => { calls.push(week); return gate.p; }, onChange: w => told.push(w)});
  assert.equal(src.pending('2026-11-30'), true);
  assert.equal(src.pending('2026-11-30'), true);
  assert.deepEqual(calls, ['2026-11-30']); // 여러 번 물어도 한 번만 읽음
  assert.equal(src.groups('2026-11-30', ['사업영역 가']), null); // 오기 전엔 묶음 없음
  gate.go(ready); await src.ensure('2026-11-30');
  assert.deepEqual(told, ['2026-11-30']);
  assert.equal(src.pending('2026-11-30'), false);
  assert.equal(src.failed('2026-11-30'), false);
  assert.deepEqual([...src.groups('2026-11-30', ['사업영역 가', '사업영역 나'])], [['사업영역 가', '묶음-가상 담당'], ['사업영역 나', '묶음-가상 담당']]);
  assert.equal(src.groups('2026-11-30', []), null);
});

test('바탕(양식)이 없는 주는 기다리지 않고 묶음 없음', async () => {
  const src = createWeekGroupSource({load: async () => ({status: 'none'})});
  assert.equal(src.pending('2026-11-30'), true);
  await src.ensure('2026-11-30');
  assert.equal(src.pending('2026-11-30'), false);
  assert.equal(src.failed('2026-11-30'), false);
  assert.equal(src.groups('2026-11-30', ['사업영역 가']), null);
});

test('읽기가 실패하면 failed — 더 기다리지 않고 한 번만 알린다(되풀이 읽기 없음)', async () => {
  let n = 0, told = 0;
  const src = createWeekGroupSource({load: async () => { n++; throw new Error('x'); }, onChange: () => { told++; }});
  assert.equal(src.pending('2026-11-30'), true);
  await src.ensure('2026-11-30');
  assert.equal(src.pending('2026-11-30'), false);
  assert.equal(src.failed('2026-11-30'), true);
  assert.equal(src.groups('2026-11-30', ['사업영역 가']), null);
  src.pending('2026-11-30'); src.failed('2026-11-30');
  assert.equal(n, 1); assert.equal(told, 1);
});

test('화면을 떠나면(forget) 옛 읽기는 알리지 않고, 다시 들어오면 새로 읽는다', async () => {
  const gate = later(); let n = 0, told = 0;
  const src = createWeekGroupSource({load: () => { n++; return n === 1 ? gate.p : Promise.resolve(ready); }, onChange: () => { told++; }});
  src.pending('2026-11-30');
  src.forget();
  gate.go(ready); await new Promise(r => setTimeout(r, 0));
  assert.equal(told, 0);
  assert.equal(src.pending('2026-11-30'), true);
  await src.ensure('2026-11-30');
  assert.equal(n, 2); assert.equal(told, 1);
});
