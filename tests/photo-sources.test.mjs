import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseSources, sourcesValue, toggleSource, sourceButtons, activeSources, activeCount, GDRIVE_READY, gdriveToItem, gdriveIdOf, gdriveBefore, gdriveFrom, gdriveErrorText, gdriveNeedsReconnect, gdriveState, phoneToItem, phoneIdOfKey, sameMedia, dupFinder, twinIndex, mergeSources, mergeDays, mergeMonths, daysFromItems, SOURCE_DEFAULT} from '../app/photo-sources-model.mjs';
import {validValue} from '../app/view-prefs.js';
import {albumCards, calendarFromDays} from '../app/photos-model.mjs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
// PHOTO-출처 ①: 사진 메뉴 출처(원드라이브·구글 드라이브·폰 사진) 켜기/끄기, 섞기, 중복 판정.
const od = (id, t, extra = {}) => ({kind:'od', source:'onedrive', key:id, id, day:t.slice(0, 10), name:`${id}.jpg`, taken_at:t, video:false, size_bytes:100, ...extra});
const ph = (n, t, extra = {}) => phoneToItem({id:String(n), name:`IMG_${n}.jpg`, taken_at:t, day:t.slice(0, 10), kind:'photo', size_bytes:n * 7, approx:false, uploaded_at:t, ...extra});

test('출처 상태: 없으면 원드라이브·폰 켜짐, 구글 꺼짐 / 켜고 끄기 / 저장 값은 DB 검사가 받는 모양', () => {
  assert.deepEqual(parseSources(null), {onedrive:true, gdrive:false, phone:true});
  assert.deepEqual(parseSources({phone:false, onedrive:'x', icloud:true}), {onedrive:true, gdrive:false, phone:false});
  const off = toggleSource(SOURCE_DEFAULT, 'onedrive');
  assert.equal(off.onedrive, false);
  assert.equal(toggleSource(off, 'onedrive').onedrive, true);
  assert.deepEqual(toggleSource(off, 'nope'), off);
  for (const v of [sourcesValue(null), sourcesValue(off)]) assert.ok(validValue('photo_sources', v), JSON.stringify(v));
  // DB 검사가 같은 세 이름만 받는다.
  const sql = read('supabase/migrations/20261030230000_photo_sources.sql');
  for (const name of ['onedrive', 'gdrive', 'phone']) assert.match(sql, new RegExp(`"${name}"`));
});

test('아이콘 줄: 폰 사진은 앱에서만, 구글 드라이브는 운영자 기능이 있을 때만(권한 없으면 \'권한 없음\')', () => {
  assert.deepEqual(sourceButtons(null).map(b => b.name), ['onedrive'], '기능 없는 작업공간: 구글 드라이브 칩 자체가 없음');
  const app = sourceButtons({gdrive:true}, {phone:true, gdrive:true});
  assert.deepEqual(app.map(b => b.name), ['onedrive', 'gdrive', 'phone']);
  assert.equal(app[1].on, true); assert.equal(app[1].ready, true); assert.equal(app[1].label, '구글 드라이브 켜짐');
  const missing = sourceButtons({gdrive:true}, {gdrive:true, gdriveProblem:'scope_missing'})[1];
  assert.equal(missing.ready, false); assert.equal(missing.label, '구글 드라이브 · 권한 없음');
  assert.equal(sourceButtons(null, {gdrive:true, gdriveProblem:'drive_auth_expired'})[1].label, '구글 드라이브 · 권한 없음');
  assert.equal(sourceButtons(null, {gdrive:true, gdriveProblem:'gdrive_unavailable'})[1].label, '구글 드라이브 · 못 읽음');
  assert.deepEqual(activeSources({phone:true}, {onedrive:true, phone:false}), {onedrive:true, phone:false, gdrive:false});
  assert.deepEqual(activeSources({onedrive:false}, {onedrive:true, phone:true}), {onedrive:false, phone:true, gdrive:false});
  assert.deepEqual(activeSources({gdrive:true}, {gdrive:true}), {onedrive:false, phone:false, gdrive:true});
  assert.deepEqual(activeSources({gdrive:true}, {gdrive:false}).gdrive, false, '권한 없음이면 읽지 않음');
  assert.equal(activeCount({onedrive:true, gdrive:true}), 2);
});

test('구글 드라이브: 기능 목록·칸 모양·다음 쪽 기준·오류 글·상태', () => {
  assert.equal(GDRIVE_READY, true);
  // S62-11: 운영자 기능 키 판정(gdriveAllowed)은 없다. 연결 전이면 칩 '연결 전', 권한 없음이면 '권한 없음'.
  assert.equal(sourceButtons({gdrive:true}, {gdrive:true, gdriveProblem:'drive_not_connected'}).find(b => b.name === 'gdrive').label, '구글 드라이브 · 연결 전');
  assert.equal(sourceButtons({gdrive:true}, {gdrive:true, gdriveProblem:'scope_missing'}).find(b => b.name === 'gdrive').label, '구글 드라이브 · 권한 없음');
  const it = gdriveToItem({id:'AbC_1-x', folder:'F1', name:'IMG_1.jpg', video:false, size_bytes:500, taken_at:'2026-10-30T10:00:00+09:00', approx:false, day:'2026-10-30'});
  assert.equal(it.id, 'gd:AbC_1-x'); assert.equal(it.key, 'gd:AbC_1-x'); assert.equal(it.gdId, 'AbC_1-x'); assert.equal(it.source, 'gdrive'); assert.equal(it.kind, 'gdrive');
  assert.equal(it.taken_at, '2026-10-30T01:00:00.000Z', '시각은 원드라이브와 같은 ISO 모양으로');
  assert.equal(gdriveIdOf(it.id), 'AbC_1-x'); assert.equal(gdriveIdOf('ph:1'), null);
  assert.equal(gdriveToItem({id:'a/b', taken_at:'2026-10-30T00:00:00Z', day:'2026-10-30'}), null);
  assert.equal(gdriveToItem({id:'a', taken_at:'x', day:'2026-10-30'}), null);
  assert.equal(gdriveToItem({id:'a', taken_at:'2026-10-30T00:00:00Z', day:'2026-10-30', folder:'../x'}).folder, null);
  assert.deepEqual(gdriveBefore(it), {t:it.taken_at, id:'AbC_1-x'});
  assert.equal(gdriveBefore(null), null);
  assert.equal(gdriveFrom('2026-10-01T00:00:00.000Z').t, '2026-10-01T00:00:00.000Z');
  assert.match(gdriveFrom('2026-10-01T00:00:00.000Z').id, /^z+$/);
  assert.equal(gdriveErrorText({message:'scope_missing'}), '구글 드라이브 사진 권한이 없어요 (scope_missing)');
  assert.match(gdriveErrorText({message:'뭔가 이상한 글', status:500}), /\(http_500\)$/);
  assert.equal(gdriveNeedsReconnect({message:'drive_auth_expired'}), true);
  assert.equal(gdriveNeedsReconnect({message:'gdrive_unavailable'}), false);
  assert.deepEqual(gdriveState({ok:true, scope:false, folders_on:0}), {problem:'scope_missing', foldersOn:0});
  assert.deepEqual(gdriveState({ok:true, scope:true, folders_on:3}), {problem:'', foldersOn:3});
});

test('섞기: 같은 사진은 원드라이브 > 구글 드라이브 > 폰 사진 순서로 한 장', () => {
  const o = od('A', '2026-10-30T09:00:00.000Z', {name:'IMG_1.jpg', size_bytes:500});
  const g = (id, t, extra = {}) => gdriveToItem({id, name:`${id}.jpg`, taken_at:t, day:t.slice(0, 10), size_bytes:77, ...extra});
  const gds = [g('G1', '2026-10-31T09:00:00.000Z', {name:'IMG_7.jpg', size_bytes:700}), g('G2', '2026-10-30T09:00:00.000Z', {name:'IMG_1.jpg', size_bytes:500})];
  const phs = [ph(7, '2026-10-31T09:00:00.000Z', {name:'IMG_7.jpg', size_bytes:700}), ph(8, '2026-10-29T09:00:00.000Z')];
  const m = mergeSources([{source:'onedrive', items:[o], ended:true}, {source:'gdrive', items:gds, ended:true}, {source:'phone', items:phs, ended:true}], 'taken_desc');
  assert.deepEqual(m.items.map(x => x.id), ['gd:G1', 'A', 'ph:8'], 'G2는 원드라이브 A와 같은 사진, 폰 7은 구글 G1과 같은 사진');
  const open = mergeSources([{source:'onedrive', items:[o], ended:true}, {source:'gdrive', items:[gds[0]], ended:false}], 'taken_desc');
  assert.deepEqual(open.items.map(x => x.id), ['gd:G1'], '끝나지 않은 구글 드라이브 마지막 칸보다 뒤는 아직 안 보임');
});

test('폰 사진 칸: 앱 JSON → 칸(열쇠 ms:번호, id ph:번호), 모양이 틀리면 버림', () => {
  const it = ph(5, '2026-10-30T01:02:03.000Z');
  assert.equal(it.key, 'ms:5'); assert.equal(it.id, 'ph:5'); assert.equal(it.source, 'phone'); assert.equal(it.phoneId, '5');
  assert.equal(phoneIdOfKey('ms:5'), '5'); assert.equal(phoneIdOfKey('5'), null);
  assert.equal(phoneToItem({id:'x', taken_at:'2026-10-30T00:00:00Z', day:'2026-10-30'}), null);
  assert.equal(phoneToItem({id:'1', taken_at:'nope', day:'2026-10-30'}), null);
  assert.equal(phoneToItem({id:'1', taken_at:'2026-10-30T00:00:00Z', day:'2026-10-30', kind:'video', duration_ms:4200}).video, true);
});

test('중복 판정: 이름+크기, 이름+시각(2초), 크기+시각 / 다른 사진은 남김', () => {
  const a = od('A', '2026-10-30T01:00:00.000Z', {name:'IMG_1.jpg', size_bytes:500});
  assert.ok(sameMedia(ph(1, '2026-10-30T05:00:00.000Z', {name:'img_1.JPG', size_bytes:500}), a), '이름+크기');
  assert.ok(sameMedia(ph(1, '2026-10-30T01:00:01.500Z', {name:'IMG_1.jpg', size_bytes:1}), a), '이름+시각');
  assert.ok(sameMedia(ph(1, '2026-10-30T00:59:59.000Z', {name:'20261030_010000.jpg', size_bytes:500}), a), '크기+시각');
  assert.equal(sameMedia(ph(1, '2026-10-30T01:00:03.000Z', {name:'other.jpg', size_bytes:500}), a), false, '크기만');
  assert.equal(sameMedia(ph(1, '2026-10-30T01:00:00.000Z', {name:'other.jpg', size_bytes:9}), a), false, '시각만');
  assert.equal(sameMedia(ph(1, '2026-10-30T01:00:00.000Z', {name:'IMG_1.jpg', size_bytes:500, kind:'video'}), a), false, '사진과 동영상');
  const find = dupFinder([a]);
  assert.ok(find(ph(1, '2026-10-30T09:00:00.000Z', {name:'IMG_1.jpg', size_bytes:500})));
  assert.equal(find(ph(2, '2026-10-30T09:00:00.000Z')), false);
});

// V91-PS1(#3829): 찾는 말로 걸린 폰 사진의 원드라이브 사본이 목록에 보이면 그 사본을 걸린 칸으로 본다 — 사본 찾기표.
test('같은 사진 짝 찾기표: 다른 출처의 같은 사진 하나 · 같은 출처·다른 사진은 아님 · 더한 칸도 찾음', () => {
  const a = od('A', '2026-10-30T01:00:00.000Z', {name:'IMG_1.jpg', size_bytes:500});
  const idx = twinIndex([a, od('B', '2026-10-29T01:00:00.000Z')]);
  const twin = ph(1, '2026-10-30T01:00:00.000Z', {name:'IMG_1.jpg', size_bytes:500});
  assert.equal(idx.find(twin), a, '폰 사진 → 원드라이브 사본');
  assert.equal(idx.find(ph(2, '2026-10-30T09:00:00.000Z')), null, '다른 사진');
  assert.equal(idx.find(od('A2', '2026-10-30T01:00:00.000Z', {name:'IMG_1.jpg', size_bytes:500})), null, '같은 출처는 짝이 아님');
  assert.equal(idx.find(null), null);
  const g = {...a, source:'gdrive', id:'gd:9', key:'gd:9'};
  const idx2 = twinIndex([]);
  idx2.add(g);
  assert.equal(idx2.find(twin), g, '더한 칸(구글 드라이브)도 짝');
  assert.ok(dupFinder([a])(twin), 'dupFinder는 그대로 참/거짓');
});

test('섞기: 찍은 날 순서로 한 목록, 폰 쪽 중복은 빼고, 끝나지 않은 출처의 마지막보다 뒤는 아직 안 보임', () => {
  const odItems = [od('A', '2026-10-30T09:00:00.000Z'), od('B', '2026-10-28T09:00:00.000Z', {name:'IMG_2.jpg', size_bytes:14})];
  const phItems = [ph(1, '2026-10-31T09:00:00.000Z'), ph(2, '2026-10-28T09:00:00.000Z'), ph(3, '2026-10-27T09:00:00.000Z')];
  const both = mergeSources([{source:'onedrive', items:odItems, ended:true}, {source:'phone', items:phItems, ended:true}], 'taken_desc');
  assert.deepEqual(both.items.map(x => x.id), ['ph:1', 'A', 'B', 'ph:3']);
  assert.equal(both.ended, true);
  // 원드라이브가 아직 더 있다: 원드라이브 마지막(10/28)보다 뒤인 폰 10/27은 기다린다.
  const wait = mergeSources([{source:'onedrive', items:odItems, ended:false}, {source:'phone', items:phItems, ended:true}], 'taken_desc');
  assert.deepEqual(wait.items.map(x => x.id), ['ph:1', 'A', 'B']);
  assert.deepEqual(wait.waiting, [0]);
  // 아직 아무것도 못 받은 출처가 있으면 아무것도 보이지 않고 그 출처를 먼저 받는다.
  const none = mergeSources([{source:'onedrive', items:odItems, ended:false}, {source:'phone', items:[], ended:false}], 'taken_desc');
  assert.deepEqual(none.items, []); assert.deepEqual(none.waiting, [1, 0]);
  // 한 출처만: 그대로(오래된 먼저도 정렬을 따른다).
  const one = mergeSources([{source:'phone', items:phItems.slice().reverse(), ended:true}], 'taken_asc');
  assert.deepEqual(one.items.map(x => x.id), ['ph:3', 'ph:2', 'ph:1']);
  assert.deepEqual(mergeSources([], 'taken_desc'), {items:[], waiting:[], ended:true, copies:new Map()});
});

test('달력·막대 합치기: 장수는 더하고 대표는 원드라이브 먼저, 폰만 있는 날은 폰 사진 칸', () => {
  const days = mergeDays({'2026-10-02':{count:2, cover:{id:'A', kind:'photo'}}}, {'2026-10-02':{count:1, cover:{id:'9', taken_at:'2026-10-02T01:00:00.000Z', day:'2026-10-02', kind:'photo'}}, '2026-10-03':{count:3, cover:{id:'8', taken_at:'2026-10-03T01:00:00.000Z', day:'2026-10-03', kind:'photo'}}});
  assert.equal(days['2026-10-02'].count, 3);
  const cal = calendarFromDays({year:2026, month:9}, days);
  assert.equal(cal.cells[1].rep.source, 'onedrive'); assert.equal(cal.cells[1].rep.id, 'A');
  assert.equal(cal.cells[2].rep.source, 'phone'); assert.equal(cal.cells[2].rep.id, 'ph:8'); assert.equal(cal.cells[2].count, 3);
  assert.deepEqual(mergeMonths({'2026-10':2}, {'2026-10':1, '2026-09':4}, {x:-1}), {'2026-10':3, '2026-09':4});
  const fromStars = daysFromItems([ph(1, '2026-10-02T01:00:00.000Z'), ph(2, '2026-10-02T02:00:00.000Z'), ph(3, '2026-09-30T02:00:00.000Z')], '2026-10');
  assert.deepEqual(Object.keys(fromStars), ['2026-10-02']); assert.equal(fromStars['2026-10-02'].count, 2);
});

test('앨범 카드: 원드라이브 열쇠와 폰 열쇠를 나눠 담고 장수는 더함, 대표는 원드라이브 먼저', () => {
  const [c] = albumCards([{id:'t', name:'여행'}], [{tag_id:'t', source:'phone', item_key:'ms:4', taken_day:'2026-10-30'}, {tag_id:'t', item_key:'OD1', taken_day:'2026-10-01'}]);
  assert.equal(c.count, 2); assert.deepEqual(c.keys, ['OD1']); assert.deepEqual(c.phoneKeys, ['ms:4']); assert.equal(c.cover, 'OD1'); assert.equal(c.phoneCover, null);
  const [p] = albumCards([{id:'t', name:'폰'}], [{tag_id:'t', source:'phone', item_key:'ms:4', taken_day:'2026-10-30'}]);
  assert.equal(p.cover, null); assert.equal(p.phoneCover, 'ms:4');
});

test('폰 사진 다리: 폰 앱(KPTUAndroid + 다리)에서만, 옛 앱(답 없음)은 아이콘 없음, 열쇠 없이는 주소를 만들지 않음', async () => {
  const {createPhonePhotos} = await import('../app/phone-photos.js');
  assert.equal(createPhonePhotos({navigator:{userAgent:'Mozilla/5.0 Chrome'}}).usable, false);
  const listeners = [], sent = [];
  const win = {navigator:{userAgent:'Mozilla/5.0 KPTUAndroid/0.3.9'}, document:{baseURI:'https://bokdoong.com/work/app/'},
    KPTUAppShell:{postMessage(m) { sent.push(m); if (m === 'photos:hello') setTimeout(() => listeners.forEach(fn => fn({data:'photos:state:{"access":"full","key":"abcdefghijklmnopqrstuvwxyzAB","trash":true}'})), 0); },
      addEventListener(t, fn) { if (t === 'message') listeners.push(fn); }}};
  const p = createPhonePhotos(win);
  assert.equal(p.available(), false);
  const s = await p.hello();
  assert.equal(s.access, 'full'); assert.equal(p.available(), true);
  assert.equal(p.thumbUrl({phoneId:'7'}, 'large'), 'https://bokdoong.com/work/app/__phone/abcdefghijklmnopqrstuvwxyzAB/thumb/7?s=large');
  // 앱이 '허용 없음'을 알리면 열쇠를 버린다.
  listeners.forEach(fn => fn({data:'photos:state:{"access":"none","trash":true}'}));
  assert.equal(p.thumbUrl({phoneId:'7'}), '');
  await assert.rejects(p.page(), /phone_no_access/);
  // 옛 앱: hello에 답이 없으면 아이콘 없음.
  const old = createPhonePhotos({navigator:{userAgent:'KPTUAndroid/0.3.8'}, KPTUAppShell:{postMessage() {}, addEventListener() {}}});
  await old.hello();
  assert.equal(old.available(), false);
});

// PHOTO-기기별출처(S49-5): 폰 앱과 PC가 출처 켜기·끄기를 따로 기억하고, 처음 기본값이 다르다.
import {DEVICE_SOURCE_KEY, deviceSourcesKey, deviceSourcesDefault} from '../app/photo-sources-model.mjs';
test('기기별 출처: 칸 이름·처음 기본값(PC = 원드라이브만, 폰 앱 = 폰 폴더만)', () => {
  assert.equal(deviceSourcesKey(true), 'photo_sources_phone');
  assert.equal(deviceSourcesKey(false), 'photo_sources_pc');
  assert.deepEqual(DEVICE_SOURCE_KEY, {phone:'photo_sources_phone', pc:'photo_sources_pc'});
  assert.deepEqual(parseSources(null, deviceSourcesDefault(false)), {onedrive:true, gdrive:false, phone:false});
  assert.deepEqual(parseSources(undefined, deviceSourcesDefault(true)), {onedrive:false, gdrive:false, phone:true});
  // 한쪽에서 저장한 값은 그 기기 기본값 위에 얹힌다(없는 칸만 기본값).
  assert.deepEqual(parseSources({gdrive:true}, deviceSourcesDefault(false)), {onedrive:true, gdrive:true, phone:false});
  // 기본값을 안 주면 예전 그대로.
  assert.deepEqual(parseSources(null), {onedrive:true, gdrive:false, phone:true});
});
test('기기별 출처·보기 단계 칸은 DB 검사와 같은 모양만 받는다', () => {
  for (const key of ['photo_sources_phone', 'photo_sources_pc']) {
    for (const v of [{}, {phone:true}, {onedrive:false, gdrive:false, phone:true}]) assert.ok(validValue(key, v), key + JSON.stringify(v));
    for (const v of [null, [], 'phone', {phone:1}, {icloud:true}, {onedrive:'true'}]) assert.equal(validValue(key, v), false, key + JSON.stringify(v));
  }
  for (const v of ['year', 'month', 'day']) assert.ok(validValue('photo_level', v), v);
  for (const v of ['week', '', 1, null, ['year']]) assert.equal(validValue('photo_level', v), false, JSON.stringify(v));
});

test('S53-3 섞기: 첫 답을 기다리는(late) 출처는 다른 출처를 막지 않고, 늦게 오면 제자리에 끼워진다 · 그린 칸(floor)은 사라지지 않음', () => {
  const it = (source, id, t) => ({source, kind:source, id, key:id, name:`${id}.jpg`, size_bytes:Number(t.replace(/\D/g, '').slice(-6)) + id.length, taken_at:t, day:t.slice(0, 10)});
  const od = [it('onedrive', 'O1', '2026-10-30T03:00:00Z'), it('onedrive', 'O2', '2026-10-28T03:00:00Z'), it('onedrive', 'O3', '2026-10-20T03:00:00Z')];
  const ph = [it('phone', 'ph:1', '2026-10-31T03:00:00Z'), it('phone', 'ph:2', '2026-10-29T03:00:00Z')];
  // 예전: 폰이 아직 한 장도 없으면 아무것도 안 보임.
  assert.deepEqual(mergeSources([{source:'onedrive', items:od, ended:false}, {source:'phone', items:[], ended:false}], 'taken_desc').items, []);
  // 폰이 늦음(late) → 원드라이브는 바로 보임.
  const early = mergeSources([{source:'onedrive', items:od, ended:false}, {source:'phone', items:[], ended:false, late:true}], 'taken_desc');
  assert.deepEqual(early.items.map(x => x.id), ['O1', 'O2', 'O3']);
  assert.deepEqual(early.waiting.map(i => ['onedrive', 'phone'][i]), ['phone', 'onedrive'], '한 장도 없는 출처가 먼저 받을 차례');
  // 폰이 왔다(더 받을 것 있음): 폰 마지막(10/29)보다 뒤인 O2·O3도 이미 그렸으니(floor = O3) 그대로, 폰 칸은 정렬 자리에.
  const late = mergeSources([{source:'onedrive', items:od, ended:false}, {source:'phone', items:ph, ended:false}], 'taken_desc', {floor:od[2]});
  assert.deepEqual(late.items.map(x => x.id), ['ph:1', 'O1', 'ph:2', 'O2', 'O3']);
  // floor 없으면 예전 규칙(폰 마지막까지만).
  assert.deepEqual(mergeSources([{source:'onedrive', items:od, ended:false}, {source:'phone', items:ph, ended:false}], 'taken_desc').items.map(x => x.id), ['ph:1', 'O1', 'ph:2']);
  // 모든 출처가 늦으면 아직 아무것도 없음, 늦은 출처가 이미 칸을 받았으면 그 출처도 막는다(late는 첫 답 전만).
  assert.deepEqual(mergeSources([{source:'phone', items:[], ended:false, late:true}], 'taken_desc').items, []);
  assert.deepEqual(mergeSources([{source:'onedrive', items:od, ended:false}, {source:'phone', items:ph, ended:false, late:true}], 'taken_desc').items.map(x => x.id), ['ph:1', 'O1', 'ph:2']);
});
