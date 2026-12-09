import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mergeSources, pairUp, placesText, placesOf, remainNote, phoneToItem} from '../app/photo-sources-model.mjs';
import {withCopyWords, chipsOf} from '../app/photo-words-model.mjs';

// PHO1(요청 3652번 ①②): 같은 사진이 두 곳(원드라이브·구글 드라이브·폰)에 있으면 목록에 한 장, 있는 곳은 정보 칸에, 지우기는 어느 곳 것인지 분명하게.
// 가짜 자료만 쓴다(실제 사진·이름 없음).
const od = (id, t, extra = {}) => ({kind:'od', source:'onedrive', key:id, id, day:t.slice(0, 10), name:`${id}.jpg`, taken_at:t, video:false, size_bytes:100, ...extra});
const gd = (id, t, extra = {}) => ({kind:'gdrive', source:'gdrive', key:`gd:${id}`, id:`gd:${id}`, gdId:id, day:t.slice(0, 10), name:`${id}.jpg`, taken_at:t, video:false, size_bytes:100, ...extra});
const ph = (n, t, extra = {}) => phoneToItem({id:String(n), name:`IMG_${n}.jpg`, taken_at:t, day:t.slice(0, 10), kind:'photo', size_bytes:n * 7, approx:false, uploaded_at:t, ...extra});
const T = '2026-10-30T09:00:00.000Z';
const run = (...streams) => mergeSources(streams.map(([source, items]) => ({source, items, ended:true})), 'taken_desc');

test('같은 사진 두 출처 → 목록 한 장, 숨은 사본은 copies에, 정보 칸 출처는 두 곳', () => {
  const o = od('가짜사진1', T, {size_bytes:500}), g = gd('G1', T, {name:'가짜사진1.jpg', size_bytes:500});
  const m = run(['onedrive', [o]], ['gdrive', [g]]);
  assert.deepEqual(m.items.map(x => x.id), ['가짜사진1']);
  assert.deepEqual(m.copies.get('가짜사진1').map(x => x.id), ['gd:G1']);
  assert.equal(placesText(o, m.copies), '원드라이브 · 구글 드라이브');
  // 폰 + 구글 드라이브: 구글 드라이브 칸이 남고, 출처는 두 곳.
  const p = ph(3, T), g2 = gd('G2', T, {name:'IMG_3.jpg', size_bytes:21});
  const m2 = run(['gdrive', [g2]], ['phone', [p]]);
  assert.deepEqual(m2.items.map(x => x.id), ['gd:G2']);
  assert.deepEqual(placesOf(g2, m2.copies), ['gdrive', 'phone']);
  assert.equal(placesText(g2, m2.copies), '구글 드라이브 · 폰 사진');
  // 세 곳: 원드라이브 칸 하나에 구글 드라이브·폰 사본 둘.
  const o3 = od('IMG_3', T, {name:'IMG_3.jpg', size_bytes:21}), g3 = gd('G3', T, {name:'IMG_3.jpg', size_bytes:21});
  const m3 = run(['onedrive', [o3]], ['gdrive', [g3]], ['phone', [p]]);
  assert.deepEqual(m3.items.map(x => x.id), ['IMG_3']);
  assert.equal(placesText(o3, m3.copies), '원드라이브 · 구글 드라이브 · 폰 사진');
  // 사본이 없으면 그 출처 하나(예전 '출처' 값과 같음).
  assert.equal(placesText(od('Z', T), new Map()), '원드라이브');
});

test('다른 사진은 합치지 않음: 이름만 같고 때·크기 다름 / 가로세로 다름 / 동영상과 사진', () => {
  const o = od('A', T, {name:'IMG_1.jpg', size_bytes:900});
  const other = ph(1, '2026-10-30T12:00:00.000Z'); // 이름은 같고(IMG_1.jpg) 3시간 뒤, 크기 7
  assert.deepEqual(run(['onedrive', [o]], ['phone', [other]]).items.map(x => x.id), ['ph:1', 'A']);
  const wide = gd('W', T, {name:'A.jpg', size_bytes:100, width:400, height:300});
  assert.equal(run(['onedrive', [od('A', T, {width:500, height:300})]], ['gdrive', [wide]]).items.length, 2);
  assert.equal(run(['onedrive', [od('A', T)]], ['gdrive', [gd('V', T, {name:'A.jpg', video:true})]]).items.length, 2);
});

test('헷갈리면 합치지 않음(보수적): 한 칸에 서로 다른 사진 둘이 붙으면 둘 다 보인다', () => {
  // 원드라이브 X(크기 70)에 폰 10(이름·크기 같음, 다른 때)과 폰 20(크기·때만 같음, 다른 이름)이 붙는다. 폰 10·20은 서로 다른 사진.
  const x = od('X', T, {name:'IMG_10.jpg', size_bytes:70});
  const a = ph(10, '2026-10-29T01:00:00.000Z', {size_bytes:70}), b = ph(20, T, {size_bytes:70});
  const m = run(['onedrive', [x]], ['phone', [a, b]]);
  assert.deepEqual(m.items.map(it => it.id).sort(), ['X', 'ph:10', 'ph:20'].sort());
  assert.equal(m.copies.size, 0);
  // 같은 사진이 폰에 두 번(이름·크기·때 같음) 저장된 것은 여전히 한 장.
  const c = ph(10, T, {size_bytes:70}), d = {...ph(10, T, {size_bytes:70}), id:'ph:11', key:'ms:11', phoneId:'11'};
  const m2 = run(['onedrive', [x]], ['phone', [c, d]]);
  assert.deepEqual(m2.items.map(it => it.id), ['X']);
  assert.equal(pairUp([c, d], [x]).size, 2);
});

test('지우기 대상이 분명: 고른 칸 출처 것만 지우고 남는 곳을 한 줄로', () => {
  const o = od('A', T), g = gd('G', T, {name:'A.jpg'});
  const m = run(['onedrive', [o]], ['gdrive', [g]]);
  assert.equal(remainNote([o], m.copies), '원드라이브 것만 삭제해요 · 같은 사진이 구글 드라이브에 남아요');
  const p = ph(3, T), g2 = gd('G2', T, {name:'IMG_3.jpg', size_bytes:21}), g4 = gd('G4', '2026-10-01T01:00:00.000Z');
  const m2 = run(['gdrive', [g2, g4]], ['phone', [p]]);
  assert.equal(remainNote([g2, g4], m2.copies), '구글 드라이브 것만 삭제해요 · 같은 사진이 폰 사진에 남아요');
  assert.equal(remainNote([g4], m2.copies), '', '사본이 없으면 한 줄 없음');
});

test('찾는 말: 합친 사진은 사본에 붙은 말도 함께(같은 말 한 번, 숨긴 말은 다시 안 나옴)', () => {
  const own = [{id:'1', word:'바다', origin:'auto', created_at:'1'}, {id:'2', word:'숨김말', origin:'auto', hidden_at:'x', created_at:'2'}];
  const copy = [{id:'3', word:'바다', origin:'auto', created_at:'3'}, {id:'4', word:'숨김말', origin:'auto', created_at:'4'}, {id:'5', word:'산', origin:'auto', created_at:'5'},
    {id:'6', word:'꽃', origin:'auto', hidden_at:'y', created_at:'6'}, {id:'7', word:'꽃', origin:'auto', created_at:'7'}, {id:'8', word:'산', origin:'me', created_at:'8'}];
  const all = withCopyWords(own, copy);
  assert.deepEqual(chipsOf(all).map(r => r.word), ['바다', '산']);
  assert.deepEqual(all.map(r => r.id), ['1', '2', '5']);
  assert.deepEqual(withCopyWords(own, []), own);
});
