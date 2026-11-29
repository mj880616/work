import test from 'node:test';
import assert from 'node:assert/strict';
import {phoneLocationParts, odLocationParts, gdLocationParts, locationText, LOCATION_MAX} from '../app/photo-location-model.mjs';
import {photoFolderTrail} from '../app/photos-model.mjs';
// PHOTO-정보위치: 사진 [정보] '위치' 줄 규칙 한 곳(폰·원드라이브·구글 드라이브·보드 사진, 긴 길 줄임).

test('폰: relative_path → 폴더 이름들, 없거나 이상하면 빈 목록', () => {
  assert.deepEqual(phoneLocationParts('DCIM/Screenshots/'), ['DCIM', 'Screenshots']);
  assert.deepEqual(phoneLocationParts('Pictures//가상/'), ['Pictures', '가상']);
  for (const v of [null, '', 7, 'x'.repeat(256)]) assert.deepEqual(phoneLocationParts(v), []);
});

test('원드라이브: 나무로 맨 위부터, 전체 보기면 맨 위(원드라이브 맨 위) 이름은 빼고, 고른 폴더면 둔다, 나무에 없으면 null', () => {
  const folders = [{id:'F1', name:'사진', parent_id:'T'}, {id:'F2', name:'2026', parent_id:'F1'}];
  const whole = {top:{id:'T', name:'root'}, folders, whole:true};
  assert.deepEqual(odLocationParts(whole, 'F2', photoFolderTrail), ['원드라이브', '사진', '2026']);
  assert.deepEqual(odLocationParts({...whole, whole:false, top:{id:'T', name:'카메라 앨범'}}, 'F2', photoFolderTrail), ['원드라이브', '카메라 앨범', '사진', '2026']);
  assert.equal(odLocationParts(whole, 'NOPE', photoFolderTrail), null);
  assert.equal(odLocationParts(null, 'F2', photoFolderTrail), null);
});

test('구글 드라이브·보드 사진', () => {
  assert.deepEqual(gdLocationParts(['WORK ON+', '보드 사진']), ['구글 드라이브', 'WORK ON+', '보드 사진']);
  assert.equal(locationText(gdLocationParts(['WORK ON+', '보드 사진'])).text, '구글 드라이브 › WORK ON+ › 보드 사진');
});

test('긴 길: 앞부분을 줄이고(cut) 마지막 폴더는 늘 보인다, 전체(full)는 그대로', () => {
  const parts = ['원드라이브', '사진', '2026', '가상지부 하반기 행사 사진 기록 모음 폴더'];
  const t = locationText(parts);
  assert.equal(t.cut, true);
  assert.equal(t.full, parts.join(' › '));
  assert.ok(t.text.endsWith('가상지부 하반기 행사 사진 기록 모음 폴더'));
  assert.ok(t.text.length + 2 <= LOCATION_MAX || t.text === parts.at(-1));
  assert.ok(!t.text.startsWith('원드라이브'));
  // 한 폴더 이름이 아주 길어도 그 이름은 남는다
  const long = locationText(['구글 드라이브', 'x'.repeat(80)]);
  assert.equal(long.text, 'x'.repeat(80)); assert.equal(long.cut, true);
  assert.deepEqual(locationText(['DCIM', 'Screenshots']), {cut:false, text:'DCIM › Screenshots', full:'DCIM › Screenshots'});
});
