// PHOTO-폰사진선명빨리(S73-139): 폰 사진 크게 보기 원본 규칙·메모리 보관함·앞뒤 미리 받기 순서.
import test from 'node:test';
import assert from 'node:assert/strict';
import {originalPlan, canShowOriginal, originalKey, phoneMime, createOriginalCache, ORIGINAL_MAX_PX, ORIGINAL_IDLE} from '../app/phone-original-model.mjs';
import {stripOrder, stripPrio, STRIP_IDLE} from '../app/photo-viewer-model.mjs';
import {phoneToItem} from '../app/photo-sources-model.mjs';

const ph = (extra = {}) => ({kind:'phone', phoneId:'7', name:'IMG_7.jpg', width:4000, height:3000, size_bytes:3_500_000, video:false, ...extra});

test('브라우저가 그리는 보통 사진은 원본을 바로 띄운다', () => {
  assert.equal(canShowOriginal(ph()), true);
  assert.equal(canShowOriginal(ph({name:'a.PNG'})), true);
  assert.equal(canShowOriginal(ph({name:'x', mime:'image/webp'})), true);
  assert.equal(canShowOriginal(ph({name:'움짤.gif'})), true);
  // 크기를 모르는(옛 앱) 사진도 종류만 맞으면
  assert.equal(canShowOriginal(ph({width:null, height:null, size_bytes:null})), true);
});
test('HEIC·동영상·아주 큰 사진은 지금 큰 그림 길(근거: 이유 한 낱말)', () => {
  assert.deepEqual(originalPlan(ph({name:'IMG_7.HEIC'})), {ok:false, why:'heic'});
  assert.deepEqual(originalPlan(ph({mime:'image/heif'})), {ok:false, why:'heic'});
  assert.deepEqual(originalPlan(ph({video:true, name:'v.mp4'})), {ok:false, why:'video'});
  assert.deepEqual(originalPlan(ph({width:16320, height:12240})), {ok:false, why:'pixels'}); // 2억 화소 모드
  assert.deepEqual(originalPlan(ph({width:8160, height:6120})), {ok:false, why:'pixels'});   // 5000만 화소 모드
  assert.ok(4000 * 3000 <= ORIGINAL_MAX_PX);
  assert.deepEqual(originalPlan(ph({size_bytes:40 * 1024 * 1024})), {ok:false, why:'bytes'});
  assert.deepEqual(originalPlan(ph({name:'raw.dng'})), {ok:false, why:'type'});
  assert.deepEqual(originalPlan(null), {ok:false, why:'video'});
});
test('앱이 준 mime이 이름보다 먼저, 이상한 값은 버린다', () => {
  assert.equal(phoneMime(ph({name:'a.jpg', mime:'image/heic'})), 'image/heic');
  assert.equal(phoneMime(ph({name:'a.jpg', mime:'<x>'})), 'image/jpeg');
  const base = {id:'7', name:'a.jpg', taken_at:'2026-10-30T03:00:00.000Z', day:'2026-10-30', kind:'photo'};
  assert.equal(phoneToItem({...base, mime:'image/jpeg'}).mime, 'image/jpeg');
  assert.equal(phoneToItem({...base, mime:'text/html; x'}).mime, null);
  assert.equal(phoneToItem(base).mime, null);
});
test('열쇠는 번호+크기(갤러리에서 고쳐 크기가 바뀌면 새로 받는다)', () => {
  assert.equal(originalKey(ph()), '7:3500000');
  assert.notEqual(originalKey(ph()), originalKey(ph({size_bytes:3_600_000})));
});

// 가짜 받기: 부를 때마다 기록, 손으로 끝낸다.
function fakeFetch() {
  const calls = [];
  const fetchBlob = (key, signal) => new Promise((resolve, reject) => {
    const c = {key, signal, resolve:() => resolve({size:1000, type:'image/jpeg', key}), reject};
    signal?.addEventListener('abort', () => { c.aborted = true; reject(new Error('abort')); });
    calls.push(c);
  });
  let n = 0;
  return {calls, fetchBlob, createUrl:() => `blob:${++n}`, revokeUrl:u => calls.push({revoked:u})};
}
const tick = () => new Promise(r => setTimeout(r, 0));

test('같은 사진을 다시 열면 다시 받지 않는다(메모리 보관함)', async () => {
  const f = fakeFetch();
  const c = createOriginalCache(f);
  const a = c.want('7:1');
  await tick(); f.calls[0].resolve();
  const url = await a.promise;
  const b = c.want('7:1');
  assert.equal(await b.promise, url);
  assert.equal(f.calls.filter(x => x.key).length, 1);
  assert.equal(c.stats().hits, 1);
  assert.ok(c.blob('7:1'));
});
test('동시에 둘이 원하면 한 번만 받고, 둘 다 놓으면 받기를 취소한다', async () => {
  const f = fakeFetch();
  const c = createOriginalCache(f);
  const a = c.want('1:1'), b = c.want('1:1');
  await tick();
  assert.equal(f.calls.length, 1);
  a.drop(); assert.equal(f.calls[0].aborted, undefined);
  b.drop(); assert.equal(f.calls[0].aborted, true);
  await assert.rejects(a.promise, e => e.dropped === true);
  assert.equal(c.stats().dropped, 1);
});
test('동시에 두 장까지, 나머지는 순서(prio)대로 — 넘기는 쪽이 먼저', async () => {
  const f = fakeFetch();
  const c = createOriginalCache({...f, parallel:2});
  c.want('A', -2); c.want('B', 0); c.want('C', 1); c.want('D', -1);
  await tick();
  assert.deepEqual(f.calls.map(x => x.key), ['A', 'B']);
  f.calls[0].resolve(); await tick(); await tick();
  assert.deepEqual(f.calls.map(x => x.key), ['A', 'B', 'D']);
});
test('한도를 넘으면 오래 안 본 것부터 놓는다(blob 주소 revoke)', async () => {
  const f = fakeFetch();
  const c = createOriginalCache({...f, keepItems:2});
  for (const k of ['a', 'b', 'c']) { const h = c.want(k); await tick(); f.calls.find(x => x.key === k).resolve(); await h.promise; }
  assert.equal(c.has('a'), false);
  assert.equal(c.has('c'), true);
  assert.ok(f.calls.some(x => x.revoked === 'blob:1'));
});
test('앞뒤 미리 받기 순서: 넘기는 쪽 먼저, 두 장 넘게 떨어지면 취소 신호', () => {
  assert.deepEqual(stripOrder(1), [0, 1, -1, 2, -2]);
  assert.deepEqual(stripOrder(-1), [0, -1, 1, -2, 2]);
  assert.equal(stripPrio(0, 1), -2);
  assert.equal(stripPrio(1, 1), -1);
  assert.equal(stripPrio(-1, -1), -1);
  assert.equal(stripPrio(1, -1), 0);
  assert.equal(stripPrio(-2, 1), 1);
  assert.equal(stripPrio(3, 1), STRIP_IDLE);
  assert.equal(STRIP_IDLE, ORIGINAL_IDLE);
});
