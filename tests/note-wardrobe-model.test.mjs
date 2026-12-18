// 생활 › 옷장 계산(app/note-wardrobe-model.mjs) — 화면 없는 시험. 자료는 가짜.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as m from '../app/note-wardrobe-model.mjs';
import {templateDef, patchTableView} from '../app/note-props-model.mjs';

const F = (id, parent_id, name, extra = {}) => ({id, parent_id, name, sort_order: 0, created_at: '2026-12-01T00:00:00Z', ...extra});
const folders = [F('r', null, '가상 옷장', {table_view: {wardrobe: {on: true}}}), F('t', 'r', '상의', {sort_order: 1}), F('b', 'r', '하의', {sort_order: 2}),
  F('c', 'r', '코디', {sort_order: 3}), F('tt', 't', '셔츠', {sort_order: 1}), F('x', null, '다른 폴더')];
const N = (id, title, folder, extra = {}) => ({id, title, metadata: {folder_id: folder}, ...extra});
const notes = [N('1', '나 니트', 't'), N('2', '가 바지', 'b'), N('3', '다 셔츠', 'tt'), N('4', '코디 1', 'c'), N('5', '다른', 'x'), N('6', '종류 없는 옷', 'r')];
const folderOf = n => n.metadata.folder_id;

test('생활 옷장 폴더: life 표시가 먼저, 없으면 예전에 켠 폴더 · 붙이기·되돌리기 값은 다른 설정을 남김', () => {
  assert.equal(m.wardrobeFolder(folders).id, 'r');
  assert.equal(m.wardrobeFolder([...folders, F('life', null, '새 옷장', {table_view: {life: 'wardrobe'}})]).id, 'life');
  assert.equal(m.wardrobeFolder([F('x', null, '다른 폴더', {table_view: {wardrobe: {on: 'yes'}}})]), null);
  assert.deepEqual(m.wardrobeOnView({table_view: {cols: ['a'], wardrobe: {on: false, region: '가상구'}}}), {cols: ['a'], wardrobe: {on: true, region: '가상구'}, life: 'wardrobe'});
  assert.deepEqual(m.wardrobeOffView({table_view: {cols: ['a'], wardrobe: {on: true}, life: 'wardrobe'}}), {cols: ['a']});
  assert.equal(m.wardrobeOffView({table_view: {wardrobe: {on: true}, life: 'wardrobe'}}), null);
  // 노트 화면이 표 설정을 고쳐도 생활 표시는 지워지지 않는다
  assert.deepEqual(patchTableView({life: 'plants', wardrobe: {on: true}}, {cols: ['a']}), {life: 'plants', wardrobe: {on: true}, cols: ['a']});
});

test('새 옷 종류: 있는 종류 폴더(코디 빼고) + 아직 없는 기본 종류', () => {
  assert.deepEqual(m.kindChoices('r', folders).map(k => [k.id, k.name]), [['t', '상의'], ['b', '하의'], [null, '겉옷'], [null, '신발'], [null, '소품']]);
  assert.deepEqual(m.kindChoices(null, []).map(k => k.name), [...m.DEFAULT_KINDS]);
});

test('입은 날·며칠 전·가격', () => {
  assert.deepEqual(m.cleanWorn(['2026-10-01', '2026-10-05', '2026-10-01', 'x', 3]), ['2026-10-05', '2026-10-01']);
  assert.equal(m.cleanWorn(Array.from({length: 400}, (_, i) => new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10))).length, 365);
  assert.deepEqual(['2026-10-06', '2026-10-05', '2026-09-30', '2026-10-09', ''].map(d => m.agoText(d, '2026-10-06')), ['오늘', '어제', '6일 전', '오늘', '']);
  assert.deepEqual(['39,000원', '', '비쌈', ' 41000 '].map(m.parsePrice), [39000, null, undefined, 41000]);
  assert.equal(m.priceText(39000), '39,000'); assert.equal(m.priceText(null), '');
});

test('옷 목록: 옷장 나무 안 노트만, 코디 폴더는 빼고, 종류 차례 → 이름 차례, 종류 칩 거르기', () => {
  const all = m.wardrobeItems({rootId: 'r', folders, notes, folderOf});
  assert.deepEqual(all.map(x => [x.note.id, x.kind]), [['1', 't'], ['3', 't'], ['2', 'b'], ['6', null]]);
  assert.deepEqual(m.wardrobeItems({rootId: 'r', folders, notes, folderOf, kind: 't'}).map(x => x.note.id), ['1', '3']);
  assert.deepEqual(m.kindChips({rootId: 'r', folders, notes, folderOf}).map(c => [c.name, c.count]), [['전체', 4], ['상의', 2], ['하의', 1]]);
  assert.equal(m.kindOf('tt', 'r', folders), 't');
  assert.equal(m.kindOf('r', 'r', folders), null);
});

test('그림: <svg로 시작하는 글만, 48,000자까지, data: 주소로만 · 사진은 image 첨부 첫 장', () => {
  const svg = '<svg viewBox="0 0 10 10"><path d="M0 0"/></svg>';
  assert.equal(m.drawingOf({metadata: {wardrobe: {svg}}}), svg);
  assert.equal(m.drawingOf({metadata: {wardrobe: {svg: '<script>x</script>'}}}), null);
  assert.equal(m.drawingOf({metadata: {wardrobe: {svg: '<svg ' + 'a'.repeat(48000)}}}), null);
  assert.match(m.drawingSrc(svg), /^data:image\/svg\+xml;charset=utf-8,%3Csvg/);
  assert.equal(m.firstPhoto({attachments: [{mime_type: 'application/pdf', drive_file_id: 'a'}, {mime_type: 'image/png', drive_file_id: 'b'}]}).drive_file_id, 'b');
  assert.equal(m.firstPhoto({attachments: [{mime_type: 'image/png'}]}), null);
});

test('아이콘 모양·색: 종류 이름 낱말, 색 칸 항목 이름', () => {
  assert.equal(m.shapeOf('겉옷'), 'outer'); assert.equal(m.shapeOf('하의'), 'bottom'); assert.equal(m.shapeOf('운동화'), 'shoes');
  assert.equal(m.shapeOf('상의'), 'top'); assert.equal(m.shapeOf('뭔가'), 'hanger');
  const def = [{id: 'p_color001', name: '색', type: 'select', options: [{id: 'o_gray0001', name: '회색', color: 8}, {id: 'o_odd00001', name: '무지개', color: 1}]}];
  const fs = [F('r', null, '옷장', {props_def: def})];
  assert.deepEqual(m.colorOfItem({props: {p_color001: 'o_gray0001'}}, 'r', fs), {name: '회색', css: '#8d8f93'});
  assert.deepEqual(m.colorOfItem({props: {p_color001: 'o_odd00001'}}, 'r', fs), {name: '무지개', css: null});
  assert.equal(m.colorOfItem({props: {}}, 'r', fs), null);
});

test('옷장 틀: 칸 15개, 가격은 원 단위, 색 12가지, 상태 셋(정리 예정 = 끝 묶음)', () => {
  const def = templateDef(null, 'wardrobe', {getRandomValues: a => { for (let i = 0; i < a.length; i++) a[i] = Math.floor(Math.random() * 256); return a; }});
  assert.equal(def.length, 15);
  assert.equal(def.find(p => p.name === '가격').unit, '원');
  assert.equal(def.find(p => p.name === '색').options.length, 12);
  assert.deepEqual(def.find(p => p.name === '상태').options.map(o => [o.name, o.group]), [['입음', 'doing'], ['보관', 'todo'], ['정리 예정', 'done']]);
});
