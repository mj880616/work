// APP-뒤에서올리기 ②(요청 4226 ②): [파일] 이 폰 → 클라우드 올리기를 폰 앱 뒤에서 올리기에 맡기는 계산·다리.
// 화면은 '무엇을 어디로'만 넘기고(바이트·토큰·이어 올리기 주소 없음), 앱이 알려 준 묶음 상태로 전송 줄을 그린다. 시험 자료는 모두 지어낸 값이다.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {putItems, putStrip, putDoneText, putReasonText, PUT_MAX, PUT_BIG, PUT_BIG_MAX} from '../app/back-put-model.mjs';
import {createAppUpload} from '../app/app-upload.js';

const read = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; wv) Chrome/141.0 Mobile Safari/537.36 KPTUAndroid/0.5.57';
const BATCH = 'abcdefghijklmnop_-012345';
const SID = 'aaaaaaaa-bbbb-4ccc-8ddd-000000000001';
const row = (i, over = {}) => ({source: 'ph', item_id: `DCIM/Camera/가짜${i}.jpg`, name: `가짜${i}.jpg`, size_bytes: 10 + i, ...over});
const job = (over = {}) => ({id: BATCH, mode: 'copy', total: 4, done: 1, failed: 0, left: 3, state: 'run', reason: '', first: '', sent: 50, size: 200,
  sids: [SID], moved: [], dirs: ['DCIM/Camera'], ...over});

test('putItems: 폰 파일 줄 → 앱에 넘길 칸(경로·크기·받을 클라우드 폴더). 모양이 틀린 줄이 하나라도 있으면 null(지금 길)', () => {
  assert.deepEqual(putItems([row(1), row(2)], {source: 'od', parent: 'OD!F'}), [
    {path: 'DCIM/Camera/가짜1.jpg', size: 11, source: 'od', to: 'OD!F'},
    {path: 'DCIM/Camera/가짜2.jpg', size: 12, source: 'od', to: 'OD!F'},
  ]);
  // 맨 위 폴더는 to 없음, 200MB 넘는 것은 big(사람이 이미 [그래도 업로드]를 고른 뒤에만 부른다).
  assert.deepEqual(putItems([row(0, {size_bytes: PUT_BIG + 1})], {source: 'gd', parent: null}), [{path: 'DCIM/Camera/가짜0.jpg', size: PUT_BIG + 1, source: 'gd', big: true}]);
  for (const bad of [row(1, {is_folder: true}), row(1, {size_bytes: null}), row(1, {size_bytes: 1.5}), row(1, {size_bytes: PUT_BIG_MAX + 1}), row(1, {item_id: ''})]) {
    assert.equal(putItems([row(0), bad], {source: 'od'}), null);
  }
  assert.equal(putItems([row(1)], {source: 'ph'}), null);
  // 폴더째: 파일마다 화면이 먼저 만든 클라우드 하위 폴더로. 받을 폴더를 모르면 null.
  const at = {'DCIM/Camera/가짜1.jpg': 'SUB!1', 'DCIM/Camera/가짜2.jpg': 'SUB!2'};
  assert.deepEqual(putItems([row(1), row(2)], {source: 'od', parent: 'TOP'}, r => at[r.item_id]).map(x => x.to), ['SUB!1', 'SUB!2']);
  assert.equal(putItems([row(1), row(3)], {source: 'od'}, r => at[r.item_id]), null);
  assert.equal(putItems([], {source: 'od'}), null);
  assert.equal(putItems(Array.from({length: PUT_MAX + 1}, (_, i) => row(i)), {source: 'od'}), null);
});

test('putStrip: 올리는 중인 묶음만 더해 한 줄 · 막대는 보낸 바이트', () => {
  assert.equal(putStrip([]), null);
  assert.equal(putStrip([job({state: 'done'}), job({state: 'stopped'})]), null);
  const s = putStrip([job(), job({id: 'x', total: 8, done: 2, failed: 1, sent: 150, size: 200})]);
  assert.equal(s.text, '파일 5/12 클라우드로 올리는 중');
  assert.equal(putStrip([job({mode: 'move'})]).text, '파일 2/4 클라우드로 옮기는 중');
  assert.equal(s.percent, 50);
  assert.match(s.note, /앱을 나가도/);
});

test('putDoneText: 끝·일부 실패·옮기기 원본 못 보냄·멈춤 — 실제 까닭', () => {
  assert.deepEqual(putDoneText(job({state: 'done', done: 4, left: 0})), {text: '클라우드로 파일 4개를 올렸어요', note: '', error: false});
  assert.equal(putDoneText(job({state: 'done', mode: 'move', done: 4, left: 0})).text, '클라우드로 파일 4개를 옮겼어요');
  const part = putDoneText(job({state: 'done', mode: 'move', done: 3, failed: 1, left: 0, first: 'changed'}), {kept: 2});
  assert.equal(part.text, '클라우드로 파일 4개 중 1개를 올리지 못했어요');
  assert.equal(part.note, '그사이 폰 파일이 바뀌었어요 · 폰 원본 2개는 그대로 두었어요');
  assert.equal(part.error, true);
  const stop = putDoneText(job({state: 'stopped', reason: 'network', left: 2}));
  assert.equal(stop.text, '클라우드로 업로드가 멈췄어요(2개 남음)');
  assert.match(stop.note, /^인터넷이 끊겨 있어요 · 앱을 다시 열면/);
  assert.doesNotMatch(putReasonText('server'), /인터넷/);
  // 폴더째 옮기기는 하나라도 못 올리면 원본 모두 그대로.
  const whole = putDoneText(job({state: 'done', mode: 'move', whole: true, done: 3, failed: 1, left: 0, first: 'missing'}));
  assert.equal(whole.text, '클라우드로 파일 4개 중 1개를 올리지 못했어요');
  assert.equal(whole.note, '폰에서 파일을 찾지 못했어요 · 폰 원본은 모두 그대로 두었어요');
});

// 지어낸 앱 다리: 'put'을 아는 앱(kinds), 위젯 로그인(on).
function fakeApp({on = true, kinds = ['meeting', 'down', 'put'], puts = [], fail = ''} = {}) {
  const sent = [], listeners = [];
  const say = data => setTimeout(() => listeners.forEach(fn => fn({data})), 0);
  const bridge = {
    postMessage(m) {
      m = String(m); sent.push(m);
      if (m === 'up:hello') return say(`up:state:${JSON.stringify({v: 2, on, login: true, kinds, jobs: [], downs: [], puts})}`);
      if (m.startsWith('up:put:')) return say(fail ? `up:ack:{"ok":false,"step":"put","error":"${fail}"}` : `up:ack:{"ok":true,"step":"put","error":"","id":"${BATCH}"}`);
    },
    addEventListener(type, fn) { if (type === 'message') listeners.push(fn); },
  };
  return {sent, say, up: createAppUpload({navigator: {userAgent: ANDROID}, KPTUAppShell: bridge}, {helloMs: 50, stepMs: 200})};
}
const tick = (ms = 5) => new Promise(r => setTimeout(r, ms));

test('다리: 올리기는 사람이 누른 것(confirm)·경로·크기·폴더 id만 넘기고, 앱이 알려 준 묶음·서버 줄 id를 그대로 돌려준다', async () => {
  const app = fakeApp({puts: [job()]});
  assert.equal(await app.up.ready(), true);
  assert.equal(app.up.canPut(), true);
  assert.deepEqual(app.up.puts().map(j => j.id), [BATCH]);
  assert.deepEqual([...app.up.putJobIds()], [SID]);
  const items = putItems([row(1)], {source: 'od', parent: 'OD!F'});
  assert.deepEqual(await app.up.put({mode: 'move', items}), {ok: true, id: BATCH});
  const msg = app.sent.find(m => m.startsWith('up:put:'));
  assert.deepEqual(JSON.parse(msg.slice('up:put:'.length)), {mode: 'move', whole: false, confirm: true, items});
  await app.up.put({mode: 'move', whole: true, items});
  assert.equal(JSON.parse(app.sent.filter(m => m.startsWith('up:put:')).at(-1).slice('up:put:'.length)).whole, true);
  assert.doesNotMatch(msg, /token|Bearer|access|https?:/i);
  const seen = [];
  app.up.onPut(j => seen.push(j.state));
  app.say(`up:pjob:${JSON.stringify(job({state: 'done', left: 0, done: 4, mode: 'move', moved: ['DCIM/Camera/가짜1.jpg'], sids: []}))}`);
  await tick();
  assert.deepEqual(seen, ['done']);
  assert.deepEqual(app.up.puts()[0].moved, ['DCIM/Camera/가짜1.jpg']);
  assert.equal(app.up.putJobIds().size, 0);
  assert.equal(app.up.putSeen(BATCH), true);
  assert.ok(app.sent.includes(`up:pseen:${BATCH}`));
  assert.equal(app.up.puts().length, 0);
  // 모양이 틀린 알림은 버리고, 서버 줄 id는 uuid만.
  app.say('up:pjob:{"id":"../x","state":"run"}');
  app.say(`up:pjob:${JSON.stringify(job({sids: ['x', SID]}))}`);
  await tick();
  assert.deepEqual(app.up.puts()[0].sids, [SID]);
});

test('다리: 옛 앱(kinds에 put 없음)·위젯 로그인 없음·앱 거절이면 맡기지 않는다', async () => {
  const old = fakeApp({kinds: ['meeting', 'down']});
  await old.up.ready();
  assert.equal(old.up.canPut(), false);
  assert.deepEqual(await old.up.put({mode: 'copy', items: [{}]}), {ok: false, error: 'off'});
  const off = fakeApp({on: false});
  await off.up.ready();
  assert.deepEqual(await off.up.put({mode: 'copy', items: [{}]}), {ok: false, error: 'off'});
  const denied = fakeApp({fail: 'permission'});
  await denied.up.ready();
  assert.deepEqual(await denied.up.put({mode: 'copy', items: [{}]}), {ok: false, error: 'permission'});
  const ok = fakeApp();
  await ok.up.ready();
  assert.deepEqual(await ok.up.put({mode: 'delete', items: [{}]}), {ok: false, error: 'off'});
  assert.deepEqual(await ok.up.put({mode: 'copy', items: Array(PUT_MAX + 1).fill({})}), {ok: false, error: 'too_many'});
  const pc = createAppUpload({navigator: {userAgent: 'Mozilla/5.0 Chrome/141.0'}}, {helloMs: 20});
  assert.equal(pc.canPut(), false);
});

test('[파일] 이 폰 → 클라우드는 먼저 폰 앱에 맡기고, 앱이 올리는 서버 줄은 목록에서 빼되 끝내지 않는다', () => {
  const src = read('app/files.js');
  assert.match(src, /async function phoneToCloud[\s\S]{0,200}if \(await putHand\(files, dest, mode\)\) return;/);
  // 묻기(같은 이름·200MB)는 지금 길과 같은 한 곳(upChoose).
  assert.match(src, /async function putHand[\s\S]*?await upChoose\(/);
  assert.match(src, /async function uploadFiles[\s\S]*?await upChoose\(files, dest\)/);
  assert.match(src, /if \(appPut\.has\(j\?\.id\)\) return false;/);
  assert.match(src, /if \(how === 'drop' && appUnknown\) return false;/);
  assert.match(src, /putStrip\(appUp\.puts\(\)\)/);
  // 옮기기 원본은 다 올린 뒤 화면이 지금 길(trashOriginals)로.
  assert.match(src, /async function putChanged[\s\S]*?trashOriginals\(PH, job\.moved/);
  // 폴더째(treeUp)도 이 폰 폴더면 폴더를 만든 뒤 한 묶음으로 맡기고, 옮기기는 whole.
  assert.match(src, /if \(f\.source === PH && send\.length\) \{\s*const handed = await putTree\(mode, send, dest, at => map\.get\(at\)\);/);
  assert.match(src, /appUp\.put\(\{mode, whole: mode === 'move', items\}\)/);
  assert.doesNotMatch(src, new RegExp(['local', 'session'].map(w => w + 'Stor' + 'age').join('|')));
});
