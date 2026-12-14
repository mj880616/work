import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createPhonePhotos, pickedOf, PICK_MAX} from '../app/phone-photos.js';

// PHOTOPICK(요청 #4379 ②): 폰 앱 사진 선택기 다리(photos:pick → photos:picked). 가짜 앱 다리로 웹 쪽 결과 모양을 본다.
const one = (id, extra = {}) => ({id: String(id), name: `IMG_${id}.jpg`, taken_at: '2026-12-13T00:00:00.000Z', approx: false, day: '2026-12-13', kind: 'photo',
  width: 100, height: 80, duration_ms: null, screenshot: false, mime: 'image/jpeg', size_bytes: 500, uploaded_at: '2026-12-13T00:00:00.000Z', folder: 'DCIM/Camera/', ...extra});

function fakeApp({pick = true, access = 'full', ua = 'KPTUAndroid/0.5.53', answer, off = false} = {}) {
  const listeners = [], sent = [];
  const say = data => setTimeout(() => listeners.forEach(fn => fn({data})), 0);
  const win = {
    navigator: {userAgent: ua},
    location: {href: 'https://bokdoong.com/work/app/'},
    KPTUAppShell: {
      postMessage(m) {
        sent.push(m);
        if (m === 'photos:hello') {
          say(off ? 'photos:state:{"access":"none","off":true}'
            : `photos:state:{"access":"${access}"${access !== 'none' ? ',"key":"PhoneKeyForTest_0123456789"' : ''},"trash":true,"hide":true,"ops":true,"manage":false,"edit":true,"restore":true,"meta":true${pick ? ',"pick":true' : ''}}`);
        } else answer?.(m, say);
      },
      addEventListener(type, fn) { if (type === 'message') listeners.push(fn); },
    },
  };
  return {win, sent};
}

test('고를 수 있는 곳: 0.5.53 앱(상태 pick)·접근 허용 있음만. 옛 앱·접근 없음·플레이 판·브라우저는 null(예전 파일 고르기 길)', async () => {
  const a = fakeApp(); const p = createPhonePhotos(a.win); await p.hello();
  assert.equal(p.canPick(), true);
  const partial = fakeApp({access: 'partial'}); const pp = createPhonePhotos(partial.win); await pp.hello();
  assert.equal(pp.canPick(), true);
  for (const opts of [{pick: false}, {access: 'none'}, {off: true}]) {
    const f = fakeApp(opts); const q = createPhonePhotos(f.win); await q.hello();
    assert.equal(q.canPick(), false, JSON.stringify(opts));
    assert.equal(q.pickPhotos(), null);
    assert.ok(!f.sent.some(m => m.startsWith('photos:pick:')));
  }
  const web = createPhonePhotos({navigator: {userAgent: 'Mozilla/5.0'}});
  assert.equal(web.canPick(), false);
  assert.equal(web.pickPhotos(), null);
});

test('pickPhotos: 보낸 말과 돌아온 목록 모양 — phoneId·찍은 시각·이름, 바이트 없음', async () => {
  const a = fakeApp({answer: (m, say) => {
    if (m.startsWith('photos:pick:')) say('photos:picked:' + JSON.stringify({ok: true, items: [one(5), one(5), one(8, {kind: 'video', mime: 'video/mp4'}), {id: 'x'}], missing: 2, error: ''}));
  }});
  const p = createPhonePhotos(a.win); await p.hello();
  const r = await p.pickPhotos({max: 5});
  assert.deepEqual(a.sent.filter(m => m.startsWith('photos:pick:')), ['photos:pick:{"max":5,"video":false}']);
  assert.equal(r.ok, true);
  assert.equal(r.missing, 2);
  assert.equal(r.cancel, false);
  assert.equal(r.error, '');
  assert.deepEqual(r.items.map(x => x.phoneId), ['5', '8']);
  assert.equal(r.items[0].kind, 'phone');
  assert.equal(r.items[0].name, 'IMG_5.jpg');
  assert.equal(r.items[0].taken_at, '2026-12-13T00:00:00.000Z');
  assert.equal(r.items[0].size_bytes, 500);
  assert.equal(r.items[1].video, true);
  for (const it of r.items) assert.ok(!('blob' in it) && !('bytes' in it) && !('data' in it));
  // 미리보기는 기존 폰 사진 칸 길로 그린다(번호로 __phone 주소)
  assert.match(p.thumbUrl(r.items[0], 'small'), /__phone\/PhoneKeyForTest_0123456789\/thumb\/5/);
});

test('pickPhotos: 장수 한도·동영상·그만둠·실패·앞 요청은 busy', async () => {
  const a = fakeApp({answer: (m, say) => {
    if (!m.startsWith('photos:pick:')) return;
    const want = JSON.parse(m.slice('photos:pick:'.length));
    if (want.video) say('photos:picked:{"ok":true,"items":[],"missing":0,"cancel":true,"error":""}');
    else if (want.max === 1) say('photos:picked:' + JSON.stringify({ok: true, items: [one(1), one(2)], missing: 0, error: ''}));
    else if (want.max === 2) say('photos:picked:{"ok":false,"items":[],"missing":0,"error":"none"}');
    else if (want.max === PICK_MAX) say('photos:picked:{"ok":true,"items":[],"missing":0,"cancel":true,"error":""}');
    else if (want.max === 3) setTimeout(() => say('photos:picked:{"ok":false,"items":[],"missing":0,"error":"failed"}'), 20);
  }});
  const p = createPhonePhotos(a.win); await p.hello();
  assert.deepEqual(await p.pickPhotos({video: true}), {ok: true, items: [], missing: 0, cancel: true, error: ''});
  assert.equal(a.sent.at(-1), `photos:pick:{"max":${PICK_MAX},"video":true}`);
  const r1 = await p.pickPhotos({max: 1});
  assert.deepEqual(r1.items.map(x => x.phoneId), ['1']);
  assert.deepEqual(await p.pickPhotos({max: 2}), {ok: false, items: [], missing: 0, cancel: false, error: 'none'});
  await p.pickPhotos({max: 99});
  assert.equal(a.sent.at(-1), `photos:pick:{"max":${PICK_MAX},"video":false}`);
  // 답이 오기 전에 다시 고르면 앞 요청은 busy로 끝난다
  const first = p.pickPhotos({max: 3});
  const second = p.pickPhotos({max: 3});
  assert.equal((await first).error, 'busy');
  assert.equal((await second).error, 'failed');
});

test('pickedOf: 이상한 답은 거른다', () => {
  assert.deepEqual(pickedOf(null), {ok: false, items: [], missing: 0, cancel: false, error: 'failed'});
  assert.deepEqual(pickedOf({ok: true, items: 'x', missing: -1, error: 'BAD!'}), {ok: true, items: [], missing: 0, cancel: false, error: 'failed'});
  const many = pickedOf({ok: true, items: Array.from({length: 40}, (_, i) => one(i + 1)), missing: 999, error: ''});
  assert.equal(many.items.length, PICK_MAX);
  assert.equal(many.missing, PICK_MAX);
});
