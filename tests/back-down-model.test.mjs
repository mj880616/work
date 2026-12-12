// APP-뒤에서받기 ①(요청 4226): [파일] 클라우드 → 이 폰 받기를 폰 앱 뒤에서 받기에 맡기는 계산·다리.
// 화면은 '무엇을 어디로'만 넘기고(바이트·토큰 없음), 앱이 알려 준 묶음 상태로 전송 줄을 그린다. 시험 자료는 모두 지어낸 값이다.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {downItems, downChunks, downStrip, downDoneText, downReasonText, DOWN_MAX} from '../app/back-down-model.mjs';
import {createAppUpload} from '../app/app-upload.js';

const read = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; wv) Chrome/141.0 Mobile Safari/537.36 KPTUAndroid/0.5.50';
const BATCH = 'abcdefghijklmnop_-012345';
const row = (i, over = {}) => ({source: 'od', item_id: `OD!${i}`, name: `가짜${i}.pdf`, size_bytes: 10 + i, ...over});
const job = (over = {}) => ({id: BATCH, mode: 'copy', total: 4, done: 1, failed: 0, left: 3, state: 'run', reason: '', first: '', kept: 0, got: 50, size: 200, dirs: ['Download'], ...over});

test('downItems: 클라우드 줄 → 앱에 넘길 칸(이름·크기·폴더). 모양이 틀린 줄이 하나라도 있으면 null(지금 길)', () => {
  assert.deepEqual(downItems([row(1), row(2, {source: 'gd', item_id: 'g_2'})], () => 'Download'), [
    {source: 'od', id: 'OD!1', size: 11, dir: 'Download', name: '가짜1.pdf'},
    {source: 'gd', id: 'g_2', size: 12, dir: 'Download', name: '가짜2.pdf'},
  ]);
  assert.deepEqual(downItems([row(0, {size_bytes: 0})], () => '')[0].size, 0);
  for (const bad of [row(1, {source: 'ph'}), row(1, {size_bytes: null}), row(1, {size_bytes: 1.5}), row(1, {name: ''}), row(1, {item_id: 3})]) {
    assert.equal(downItems([row(0), bad], () => 'Download'), null);
  }
  assert.equal(downItems([row(1)], () => undefined), null);
  assert.equal(downItems([], () => ''), null);
});

test('downChunks: 500개씩 나눈다. 폴더째 옮기기(whole)는 나누지 않고 넘치면 null', () => {
  const items = Array.from({length: DOWN_MAX + 3}, (_, i) => ({i}));
  assert.deepEqual(downChunks(items).map(c => c.length), [DOWN_MAX, 3]);
  assert.equal(downChunks(items, {whole: true}), null);
  assert.deepEqual(downChunks(items.slice(0, 4), {whole: true}).map(c => c.length), [4]);
  assert.deepEqual(downChunks([]), []);
});

test('downStrip: 받는 중인 묶음만 더해 한 줄 · 막대는 받은 바이트', () => {
  assert.equal(downStrip([]), null);
  assert.equal(downStrip([job({state: 'done'}), job({state: 'stopped'})]), null);
  const s = downStrip([job(), job({id: 'x', total: 8, done: 2, failed: 1, got: 150, size: 200})]);
  assert.equal(s.text, '파일 5/12 폰으로 복사 중');
  assert.equal(downStrip([job({mode: 'move'})]).text, '파일 2/4 폰으로 옮기는 중');
  assert.equal(s.percent, 50);
  assert.match(s.note, /앱을 나가도/);
  assert.equal(downStrip([job({done: 4, left: 0, got: 999, size: 200})]).percent, 100);
});

test('downDoneText: 끝·일부 실패·옮기기 원본 보존·멈춤 — 실제 까닭', () => {
  assert.deepEqual(downDoneText(job({state: 'done', done: 4, left: 0})), {text: '폰으로 파일 4개를 받았어요', note: '', error: false});
  assert.equal(downDoneText(job({state: 'done', mode: 'move', done: 4, left: 0})).text, '폰으로 파일 4개를 옮겼어요');
  const part = downDoneText(job({state: 'done', mode: 'move', done: 3, failed: 1, left: 0, first: 'space', kept: 3}));
  assert.equal(part.text, '폰으로 파일 4개 중 1개를 받지 못했어요');
  assert.equal(part.note, '폰 저장 공간이 모자라요 · 원본 3개는 그대로 두었어요');
  assert.equal(part.error, true);
  const stop = downDoneText(job({state: 'stopped', reason: 'network', left: 2}));
  assert.equal(stop.text, '폰으로 받기가 멈췄어요(2개 남음)');
  assert.match(stop.note, /^인터넷이 끊겨 있어요 · 앱을 다시 열면/);
  assert.doesNotMatch(downReasonText('server'), /인터넷/);
});

// 지어낸 앱 다리: 'down'을 아는 앱(kinds), 위젯 로그인(on).
function fakeApp({on = true, kinds = ['meeting', 'down'], downs = [], fail = ''} = {}) {
  const sent = [], listeners = [];
  const say = data => setTimeout(() => listeners.forEach(fn => fn({data})), 0);
  const bridge = {
    postMessage(m) {
      m = String(m); sent.push(m);
      if (m === 'up:hello') return say(`up:state:${JSON.stringify({v: 2, on, login: true, kinds, jobs: [], downs})}`);
      if (m.startsWith('up:down:')) return say(fail ? `up:ack:{"ok":false,"step":"down","error":"${fail}"}` : `up:ack:{"ok":true,"step":"down","error":"","id":"${BATCH}"}`);
    },
    addEventListener(type, fn) { if (type === 'message') listeners.push(fn); },
  };
  return {sent, say, up: createAppUpload({navigator: {userAgent: ANDROID}, KPTUAppShell: bridge}, {helloMs: 50, stepMs: 200})};
}
const tick = (ms = 5) => new Promise(r => setTimeout(r, ms));

test('다리: 받기는 사람이 누른 것(confirm)·이름·크기·폴더만 넘기고, 앱이 알려 준 묶음을 그대로 돌려준다', async () => {
  const app = fakeApp({downs: [job()]});
  assert.equal(await app.up.ready(), true);
  assert.equal(app.up.canDown(), true);
  assert.deepEqual(app.up.downs().map(j => j.id), [BATCH]);
  const items = downItems([row(1)], () => 'Download');
  const r = await app.up.down({mode: 'move', whole: true, items});
  assert.deepEqual(r, {ok: true, id: BATCH});
  const msg = app.sent.find(m => m.startsWith('up:down:'));
  assert.deepEqual(JSON.parse(msg.slice('up:down:'.length)), {mode: 'move', whole: true, confirm: true, items});
  assert.doesNotMatch(msg, /token|Bearer|access/i);
  // 진행·끝 알림
  const seen = [];
  app.up.onDown(j => seen.push(j.state));
  app.say(`up:djob:${JSON.stringify(job({state: 'done', left: 0, done: 4}))}`);
  await tick();
  assert.deepEqual(seen, ['done']);
  assert.equal(app.up.downSeen(BATCH), true);
  assert.ok(app.sent.includes(`up:dseen:${BATCH}`));
  assert.equal(app.up.downs().length, 0);
  // 모양이 틀린 알림은 버린다.
  app.say('up:djob:{"id":"../x","state":"run"}');
  await tick();
  assert.equal(app.up.downs().length, 0);
});

test('다리: 옛 앱(kinds에 down 없음)·위젯 로그인 없음·앱 거절이면 맡기지 않는다 → 지금 길', async () => {
  const old = fakeApp({kinds: ['meeting']});
  await old.up.ready();
  assert.equal(old.up.canDown(), false);
  assert.deepEqual(await old.up.down({mode: 'copy', items: [{}]}), {ok: false, error: 'off'});
  const off = fakeApp({on: false});
  await off.up.ready();
  assert.deepEqual(await off.up.down({mode: 'copy', items: [{}]}), {ok: false, error: 'off'});
  const denied = fakeApp({fail: 'permission'});
  await denied.up.ready();
  assert.deepEqual(await denied.up.down({mode: 'copy', items: [{}]}), {ok: false, error: 'permission'});
  const ok = fakeApp();
  await ok.up.ready();
  assert.deepEqual(await ok.up.down({mode: 'delete', items: [{}]}), {ok: false, error: 'off'});
  assert.deepEqual(await ok.up.down({mode: 'copy', items: Array(DOWN_MAX + 1).fill({})}), {ok: false, error: 'too_many'});
  const pc = createAppUpload({navigator: {userAgent: 'Mozilla/5.0 Chrome/141.0'}}, {helloMs: 20});
  assert.equal(pc.canDown(), false);
});

test('[파일] 클라우드 → 폰은 먼저 폰 앱에 맡기고, 전송 줄 주인은 paintXfer 하나', () => {
  const src = read('app/files.js');
  assert.match(src, /if \(!inPhone && await downHand\(mode, go, \(\) => dest\.parent/);
  assert.match(src, /await downHand\(mode, send, r => map\.get\(r\._at\), \{whole: mode === 'move'/);
  assert.match(src, /dn = r \? null : downStrip\(appUp\.downs\(\)\)/);
  // 받기 상태를 화면이 따로 저장하지 않는다(앱이 알려 준 것 그대로).
  // (낱말을 나눠 쓴다: 저장소 감시 검사가 시험 글자 자체를 쓰임으로 세지 않게)
  assert.doesNotMatch(src, new RegExp(['local', 'session'].map(w => w + 'Stor' + 'age').join('|')));
});
