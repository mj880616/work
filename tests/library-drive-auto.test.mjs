import test from 'node:test';
import assert from 'node:assert/strict';
import { createDriveAuto, addedLine, changedLine, GAP_MS, PATH, ROUNDS } from '../app/library-drive-auto.mjs';

// S70-73 LIB-드라이브자동등록: 자료실을 열 때 서버에 한 번 부탁, 새로 들어온 게 있을 때만 목록 다시 읽기·한 줄.
// timers: 미룬 부름(하나). fire(): 그 시각까지 시계를 돌려 부른다.
function harness(answers, { awake = () => true } = {}) {
  const calls = [], added = [], timers = [];
  let t = 1000;
  const api = async (path, opts) => { calls.push({ path, body: opts.body }); const a = answers.shift(); if (a instanceof Error) throw a; return a; };
  const auto = createDriveAuto({ api, onAdded: (n, m) => { added.push(m ? [n, m] : n); }, now: () => t, isAwake: awake,
    later: (fn, ms) => { const x = { fn, ms }; timers.push(x); return x; }, cancel: x => { const i = timers.indexOf(x); if (i >= 0) timers.splice(i, 1); } });
  const settle = () => new Promise(r => setImmediate(r));
  return { auto, calls, added, timers, tick: ms => { t += ms; }, fire: async () => { const x = timers.shift(); t += x.ms; x.fn(); await settle(); } };
}

test('새 자료가 있으면 onAdded(n), 없으면 조용히', async () => {
  const h = harness([{ ok: true, added: 3 }, { ok: true, added: 0 }]);
  assert.equal(await h.auto.start('k'), 3);
  assert.deepEqual(h.calls, [{ path: PATH, body: { action: 'drive-auto' } }]);
  assert.deepEqual(h.added, [3]);
  h.tick(GAP_MS + 1);
  assert.equal(await h.auto.start('k'), 0);
  assert.deepEqual(h.added, [3]);
});

test('같은 로그인에서 GAP_MS 안에는 다시 부르지 않음, 다른 로그인은 부름', async () => {
  const h = harness([{ ok: true, added: 0 }, { ok: true, added: 0 }]);
  await h.auto.start('k');
  assert.equal(h.auto.start('k'), null);
  await h.auto.start('k2');
  assert.equal(h.calls.length, 2);
});

test('실패는 조용히, 권한·업무 자료 폴더 없음이면 이 로그인 동안 다시 부르지 않음', async () => {
  const h = harness([new Error('net'), { ok: true, added: 0, code: 'scope_missing' }]);
  assert.equal(await h.auto.start('a'), 0);
  assert.equal(await h.auto.start('b'), 0);
  h.tick(GAP_MS * 10);
  assert.equal(h.auto.start('b'), null);
  assert.equal(h.calls.length, 2);
});

test('화면을 떠났으면 목록을 다시 읽지 않음', async () => {
  const h = harness([{ ok: true, added: 2 }]);
  assert.equal(await h.auto.start('k', () => false), 2);
  assert.deepEqual(h.added, []);
});

test('한 줄 글', () => {
  assert.equal(addedLine(2), '드라이브 자료실 폴더에서 새 자료 2개가 들어왔어요');
});

test('S70-73c 드라이브 따라 옮긴 자료만 있어도 목록 다시 읽기·한 줄(돌려주는 값은 새로 들어온 수)', async () => {
  const h = harness([{ ok: true, added: 0, followed: 2 }, { ok: true, added: 1, followed: 3 }]);
  assert.equal(await h.auto.start('k'), 0);
  h.tick(GAP_MS + 1);
  assert.equal(await h.auto.start('k'), 1);
  assert.deepEqual(h.added, [[0, 2], [1, 3]]);
  assert.equal(changedLine(0, 2), '드라이브에서 옮긴 자료 2개를 업무 자료에서도 같은 폴더로 옮겼어요');
  assert.equal(changedLine(1, 0), addedLine(1));
  assert.equal(changedLine(1, 3), addedLine(1) + ' · 드라이브에서 옮긴 자료 3개를 업무 자료에서도 같은 폴더로 옮겼어요');
});

// DRIVEIN126(요청 #4719): 열어 둔 채 드라이브에 넣은 파일·서버가 '막 만든 파일'로 건너뛴 파일이 저절로 들어온다.
test('막 만든 파일을 건너뛴 답(wait_ms)이면 그 파일이 들어올 수 있을 때 다시 부른다(폴더만 생기고 끝나지 않음)', async () => {
  const h = harness([{ ok: true, added: 0, folders_made: 1, wait_ms: 9 * 60000 }, { ok: true, added: 13 }]);
  await h.auto.start('k');
  assert.deepEqual(h.added, [0], '폴더만 생겨도 목록은 다시 읽음(한 줄은 없음)');
  assert.equal(changedLine(0, 0), '');
  assert.equal(h.timers.length, 1);
  assert.ok(h.timers[0].ms >= 9 * 60000, String(h.timers[0].ms));
  await h.fire();
  assert.equal(h.calls.length, 2);
  assert.deepEqual(h.added, [0, 13]);
  assert.equal(h.timers.length, 0, '남은 것이 없으면 더 부르지 않음(늘 도는 예약 아님)');
});

test('간격 안 부탁(다시 보임·폴더 열기)은 버리지 않고 간격이 끝날 때 한 번으로 미룸', async () => {
  const h = harness([{ ok: true, added: 0 }, { ok: true, added: 1 }]);
  await h.auto.start('k');
  h.tick(60000);
  assert.equal(h.auto.start('k'), null); assert.equal(h.auto.start('k'), null);
  assert.equal(h.timers.length, 1);
  assert.equal(h.timers[0].ms, GAP_MS - 60000);
  await h.fire();
  assert.equal(h.calls.length, 2); assert.deepEqual(h.added, [1]);
});

test('서버가 남겼으면(more) 이어 부르고 한 번만 알림, 끝없이 부르지 않음', async () => {
  const h = harness([{ ok: true, added: 200, more: true }, { ok: true, added: 0, more: true, partial: true }, { ok: true, added: 0, more: true, busy: true }, { ok: true, added: 5 }]);
  assert.equal(await h.auto.start('k'), 205);
  assert.equal(h.calls.length, 4); assert.deepEqual(h.added, [205]);
  const stuck = harness([{ ok: true, added: 0, more: true }]);
  await stuck.auto.start('k');
  assert.equal(stuck.calls.length, 1, '나아간 것도 못 훑은 것도 없으면 멈춤');
  const big = harness(Array.from({ length: 50 }, () => ({ ok: true, added: 0, more: true, partial: true })));
  await big.auto.start('k');
  assert.equal(big.calls.length, ROUNDS);
});

test('화면이 안 보이거나 자료실을 떠났으면 미룬 부름을 하지 않음', async () => {
  let awake = true, here = true;
  const h = harness([{ ok: true, added: 0, wait_ms: 1000 }, { ok: true, added: 0, wait_ms: 1000 }], { awake: () => awake });
  await h.auto.start('k', () => here);
  awake = false; await h.fire();
  assert.equal(h.calls.length, 1);
  awake = true; await h.auto.start('k', () => here);
  here = false; await h.fire();
  assert.equal(h.calls.length, 2);
});

test('답을 못 받은 부탁 뒤에는 다음 답 때 목록을 다시 읽음(서버에서는 들어왔을 수 있음)', async () => {
  const h = harness([new Error('timeout'), { ok: true, added: 0 }, { ok: true, added: 0 }]);
  await h.auto.start('k'); assert.deepEqual(h.added, []);
  h.tick(GAP_MS + 1); await h.auto.start('k'); assert.deepEqual(h.added, [0]);
  h.tick(GAP_MS + 1); await h.auto.start('k'); assert.deepEqual(h.added, [0], '한 번만');
});
