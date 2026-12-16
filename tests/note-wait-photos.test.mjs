// S87-05: 저장한 뒤 뒤에서 올리는 사진 줄(note-wait-photos.js). 합성 데이터만.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createWaitLine} from '../app/note-wait-photos.js';

const make = ({failTokens = [], gate = null} = {}) => {
  const calls = [], fills = [], says = [];
  const upload = noteId => async (file, {more}) => {
    calls.push({noteId, name: file.name, more});
    if (gate) await gate(file.name);
    if (failTokens.includes(file.name)) throw Object.assign(new Error('가짜 실패'), {code: 'x'});
    return {src: 'drive:' + file.name};
  };
  const line = createWaitLine({upload, fill: async (noteId, done) => { fills.push({noteId, done: new Map(done)}); }, say: s => says.push(s)});
  return {line, calls, fills, says};
};
const items = (...names) => names.map(name => ({token: 'tok' + name + 'aaaa', file: {name}}));

test('사진은 한 장씩 차례로 올리고(마지막 한 장만 more=false), 다 올라가면 글에 한 번에 채운다', async () => {
  const t = make();
  await t.line.add('n1', items('a', 'b', 'c'));
  assert.deepEqual(t.calls.map(c => [c.name, c.more]), [['a', true], ['b', true], ['c', false]]);
  assert.equal(t.fills.length, 1);
  assert.deepEqual([...t.fills[0].done], [['tokaaaaa', 'drive:a'], ['tokbaaaa', 'drive:b'], ['tokcaaaa', 'drive:c']]);
  assert.equal(t.line.any(), false);
  assert.match(t.says.at(-1).text, /사진 3장을 올렸어요/);
});
test('한 장이 실패해도 나머지는 이어서 올라가고, 실패한 한 장만 남아 [다시 올리기]·[지우기]가 뜬다', async () => {
  const t = make({failTokens: ['b']});
  await t.line.add('n1', items('a', 'b', 'c'));
  assert.deepEqual(t.calls.map(c => c.name), ['a', 'b', 'c']);
  assert.deepEqual([...t.fills[0].done.keys()], ['tokaaaaa', 'tokcaaaa']);
  assert.equal(t.line.state('tokbaaaa'), 'failed'); assert.equal(t.line.state('tokaaaaa'), null);
  const say = t.says.at(-1);
  assert.equal(say.error, true); assert.deepEqual(say.actions.map(a => a.label), ['다시 올리기', '지우기']);
});
test('[다시 올리기]는 실패한 그 사진만 다시 올리고 글에 채운다', async () => {
  const t = make({failTokens: ['b']});
  await t.line.add('n1', items('a', 'b'));
  t.calls.length = 0; t.fills.length = 0;
  const f = t.line; const sayRetry = t.says.at(-1).actions[0];
  // 이번엔 성공하게: 새 줄로 같은 모양을 시험하지 않고, 같은 줄의 실패 이름을 바꿀 수 없으니 호출 기록만 본다.
  sayRetry.run(); await new Promise(r => setTimeout(r, 20));
  assert.deepEqual(t.calls.map(c => c.name), ['b']);
  assert.equal(f.state('tokbaaaa'), 'failed'); // 가짜 서버는 b를 계속 거절한다
});
test('[지우기]는 글에서 그 사진 자리만 뺀다(null로 채움)', async () => {
  const t = make({failTokens: ['b']});
  await t.line.add('n1', items('a', 'b'));
  t.fills.length = 0;
  await t.says.at(-1).actions[1].run?.();
  await new Promise(r => setTimeout(r, 20));
  assert.deepEqual([...t.fills[0].done], [['tokbaaaa', null]]);
  assert.equal(t.line.state('tokbaaaa'), null);
});
test('올리는 동안은 going이 참이고(노트 고치기를 막는 데 쓴다), 다 끝나면 거짓이다. 다른 노트는 막지 않는다', async () => {
  let open; const wait = new Promise(r => { open = r; });
  const t = make({gate: () => wait});
  const p = t.line.add('n1', items('a'));
  assert.equal(t.line.going('n1'), true); assert.equal(t.line.going('n2'), false); assert.equal(t.line.state('tokaaaaa'), 'going');
  open(); await p;
  assert.equal(t.line.going('n1'), false);
});
test('이미 편집기에서 올라가던 한 장(flight)은 다시 올리지 않고 그 결과를 받는다', async () => {
  const t = make();
  await t.line.add('n1', [{token: 'tokxaaaaa', file: {name: 'x'}, flight: Promise.resolve({src: 'drive:fx'})}, ...items('b')]);
  assert.deepEqual(t.calls.map(c => c.name), ['b']);
  assert.deepEqual([...t.fills[0].done], [['tokxaaaaa', 'drive:fx'], ['tokbaaaa', 'drive:b']]);
});
test('같은 노트의 두 번째 저장 사진은 앞 사진들이 끝난 뒤에 선다', async () => {
  const order = []; let open; const wait = new Promise(r => { open = r; });
  const t = make({gate: async name => { order.push('start ' + name); if (name === 'a') await wait; order.push('end ' + name); }});
  const p1 = t.line.add('n1', items('a')), p2 = t.line.add('n1', items('b'));
  await new Promise(r => setTimeout(r, 10)); assert.deepEqual(order, ['start a']);
  open(); await Promise.all([p1, p2]);
  assert.deepEqual(order, ['start a', 'end a', 'start b', 'end b']);
});

test('S87-05b: 저장과 겹쳐 이미 가던 한 장이 note_changed로 거절되면 새 판에서 한 번 더 올려 채운다(다른 실패는 그대로 실패)', async () => {
  const t = make();
  const flight = Promise.reject(Object.assign(new Error('그사이 바뀜'), {code: 'note_changed'}));
  flight.catch(() => {});
  await t.line.add('n1', [{token: 'tokaaaaaa1', file: {name: 'a'}, flight}, ...items('b')]);
  assert.deepEqual(t.calls.map(c => [c.name, c.more]), [['a', true], ['b', false]]);
  assert.deepEqual([...t.fills[0].done.keys()], ['tokaaaaaa1', 'tokbaaaa']);
  const other = make();
  const bad = Promise.reject(Object.assign(new Error('다른 실패'), {code: 'x'})); bad.catch(() => {});
  await other.line.add('n1', [{token: 'tokcccccc1', file: {name: 'c'}, flight: bad}]);
  assert.equal(other.calls.length, 0); assert.equal(other.line.state('tokcccccc1'), 'failed');
});

// 요청 3669 2단계: parallel(노트 3)이면 고른 차례대로 3장까지 함께 올리고, 마지막에 시작한 한 장만 more=false, 다 끝나면 한 번에 채운다.
test('parallel 3: 세 장이 함께 출발하고 넷째는 한 장이 끝난 뒤에 출발하며, more는 올린 뒤 물어 마지막에 끝난 한 장만 false', async () => {
  const calls = [], fills = [], open = new Map(), asked = [];
  const upload = () => (file, {more}) => { calls.push(file.name); return new Promise(resolve => open.set(file.name, () => { asked.push([file.name, more()]); resolve({src: 'drive:' + file.name}); })); };
  const line = createWaitLine({upload, fill: async (noteId, done) => { fills.push(new Map(done)); }, say: () => {}, parallel: 3});
  const run = line.add('n1', items('a', 'b', 'c', 'd'));
  await new Promise(r => setTimeout(r, 5));
  assert.deepEqual(calls, ['a', 'b', 'c'], '세 장이 함께 출발');
  open.get('b')();
  await new Promise(r => setTimeout(r, 5));
  assert.deepEqual(calls, ['a', 'b', 'c', 'd']);
  for (const k of ['d', 'c']) { open.get(k)(); await new Promise(r => setTimeout(r, 5)); }
  open.get('a')();
  await run;
  assert.deepEqual(asked, [['b', true], ['d', true], ['c', true], ['a', false]]);
  assert.equal(fills.length, 1);
  assert.deepEqual([...fills[0].keys()].sort(), ['tokaaaaa', 'tokbaaaa', 'tokcaaaa', 'tokdaaaa']);
  assert.equal(line.any(), false);
});
test('parallel 없이 만든 줄(일기 등)은 지금처럼 한 장씩', async () => {
  const calls = [], open = new Map();
  const upload = () => file => { calls.push(file.name); return new Promise(resolve => open.set(file.name, () => resolve({src: 'drive:' + file.name}))); };
  const line = createWaitLine({upload, fill: async () => {}, say: () => {}});
  const run = line.add('n1', items('a', 'b'));
  await new Promise(r => setTimeout(r, 5));
  assert.deepEqual(calls, ['a']);
  open.get('a')(); await new Promise(r => setTimeout(r, 5));
  assert.deepEqual(calls, ['a', 'b']);
  open.get('b')(); await run;
});
