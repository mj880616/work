import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {localFirst, twinCopies, pairUp, mergeSources} from '../app/photo-sources-model.mjs';
import {stripFailText, STRIP_FAIL_HEAD} from '../app/photo-viewer-model.mjs';
// 요청 4246: 폰과 클라우드에 다 있는 사진·영상은 보기·재생·확대 원본을 폰 것부터(사용자 결정 "로컬 사진 영상은 무조건 로컬 우선").
// 폰 것을 못 읽을 때만 클라우드로. 크게 보기 실패 글은 동작별(재생 실패에 '삭제'가 붙지 않게).
const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const T = '2026-10-26T03:00:00.000Z';
const od = (id, extra = {}) => ({kind:'od', source:'onedrive', id, name:'VID_9.mp4', taken_at:T, size_bytes:999, video:true, ...extra});
const ph = (n, extra = {}) => ({kind:'phone', source:'phone', id:`ph:${n}`, phoneId:String(n), name:'VID_9.mp4', taken_at:T, size_bytes:999, video:true, ...extra});
const gd = (id, extra = {}) => ({kind:'gdrive', source:'gdrive', id:`gd:${id}`, gdId:id, name:'VID_9.mp4', taken_at:T, size_bytes:999, video:true, ...extra});

test('폰과 원드라이브에 다 있는 영상: 원본 차례는 폰 먼저, 그다음 원드라이브', () => {
  const m = mergeSources([{source:'onedrive', items:[od('O9')], ended:true}, {source:'phone', items:[ph(9)], ended:true}], 'taken_desc');
  assert.equal(m.items.length, 1);
  const shown = m.items[0];
  assert.equal(shown.kind, 'od'); // 보이는 칸(별표·지우기 대상)은 그대로
  assert.deepEqual(localFirst(shown, m.copies).map(x => x.id), ['ph:9', 'O9']);
});

test('폰과 구글 드라이브에 다 있는 사진도 폰 먼저', () => {
  const g = gd('G9', {video:false}), p = ph(9, {video:false});
  const m = mergeSources([{source:'gdrive', items:[g], ended:true}, {source:'phone', items:[p], ended:true}], 'taken_desc');
  assert.deepEqual(localFirst(m.items[0], m.copies).map(x => x.id), ['ph:9', 'gd:G9']);
});

test('폰 사진을 지금 읽을 수 없으면(열쇠 없음) 클라우드만', () => {
  const copies = twinCopies(pairUp([ph(9)], [od('O9')]));
  assert.deepEqual(localFirst(od('O9'), copies, {phone:false}).map(x => x.id), ['O9']);
});

test('폰에 없는 클라우드 사진·폰 사진 자체는 그대로 한 칸', () => {
  assert.deepEqual(localFirst(od('O1'), new Map()).map(x => x.id), ['O1']);
  assert.deepEqual(localFirst(ph(3), new Map([['ph:3', [od('O3')]]])).map(x => x.id), ['ph:3']);
  assert.deepEqual(localFirst(null, new Map()), []);
});

test('twinCopies: 짝 여러 묶음을 보이는 칸 id → 숨은 칸들로', () => {
  const o = od('O9'), g = gd('G9'), p = ph(9);
  const c = twinCopies(new Map([[g, o]]), new Map([[p, o]]));
  assert.deepEqual(c.get('O9').map(x => x.id), ['gd:G9', 'ph:9']);
});

test('크게 보기 실패 글: 동작별 머리, 재생 실패에 "삭제" 없음', () => {
  assert.equal(stripFailText('play', '원본 주소를 받지 못했어요. 잠시 뒤 다시 해 주세요.'), '재생하지 못했어요: 원본 주소를 받지 못했어요. 잠시 뒤 다시 해 주세요.');
  assert.equal(stripFailText('delete', '이유'), '삭제하지 못했어요: 이유');
  assert.equal(stripFailText('play'), '재생하지 못했어요.');
  assert.doesNotMatch(stripFailText('play', 'x'), /삭제/);
  assert.equal(STRIP_FAIL_HEAD.delete, '삭제하지 못했어요');
});

test('원본 고르기는 한 곳: 사진·일기 크게 보기가 localFirst를 쓰고, 실패 글은 stripFailText로만', () => {
  const photos = read('app/photos.js'), diary = read('app/diary.js'), strip = read('app/photo-strip.js');
  assert.match(photos, /localFirst\(item, copyMap/);
  assert.match(diary, /localFirst\(item, dayCopies/);
  for (const [name, src] of [['photos', photos], ['diary', diary]]) assert.doesNotMatch(src, /errorText:[^\n]*삭제하지 못했어요/, `${name}: 크게 보기 실패 글에 동작과 상관없이 '삭제' 머리를 붙임`);
  // 재생 실패는 'play' 동작으로 글을 만든다(예전: 지우기 글을 가져다 앞말만 바꾸려다 안 바뀜).
  assert.match(strip, /errorText\(error, 'play'\)/);
  assert.doesNotMatch(strip, /replace\(\/\^지우지 못했어요/);
});
