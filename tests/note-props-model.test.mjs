// NTP 노트 속성 계산(app/note-props-model.mjs): 하위 폴더 물려받기, 숨은 값, 칸 세트 고치기·검사(서버와 같은 숫자), 값 바꾸기·읽기·보이기.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as m from '../app/note-props-model.mjs';

let n = 0;
const rand = {getRandomValues: a => { for (let i = 0; i < a.length; i++) a[i] = (n * 7 + i * 13) % 62; n++; return a; }};
const P = (id, name, type, extra = {}) => ({id, name, type, ...extra});
const folders = [
  {id: 'A', parent_id: null, name: '가상 사업', props_def: [P('p_aaaa1111', '회의일', 'date'), P('p_gone0001', '옛 칸', 'text', {removed: true})]},
  {id: 'B', parent_id: 'A', name: 'A팀', props_def: [P('p_bbbb2222', '금액', 'number', {unit: '원'}), P('p_aaaa1111', '겹침', 'text')]},
  {id: 'C', parent_id: null, name: 'B조직', props_def: null},
];

test('하위 폴더는 위 폴더 칸을 물려받고 자기 칸을 더한다(같은 id는 한 번, 지운 칸은 빠짐)', () => {
  const eff = m.effectiveProps('B', folders);
  assert.deepEqual(eff.map(p => [p.id, p.from, p.inherited]), [['p_aaaa1111', 'A', true], ['p_bbbb2222', 'B', false]]);
  assert.deepEqual(m.effectiveProps('A', folders).map(p => p.id), ['p_aaaa1111']);
  assert.deepEqual(m.effectiveProps('C', folders), []);
  assert.deepEqual(m.effectiveProps('없음', folders), []);
  assert.deepEqual(m.removedProps(folders[0]).map(p => p.id), ['p_gone0001']);
});

test('숨은 값: 다른 폴더 칸 값은 보이지 않고 지워지지도 않는다', () => {
  const note = {props: {p_aaaa1111: '2026-12-18', p_bbbb2222: 1200000}};
  assert.deepEqual(m.noteProps(note, 'A', folders).map(e => [e.prop.id, e.value]), [['p_aaaa1111', '2026-12-18']]);
  assert.deepEqual(m.noteProps(note, 'C', folders), []);
  assert.deepEqual(m.setValue(note.props, 'p_aaaa1111', '2026-12-19'), {p_aaaa1111: '2026-12-19', p_bbbb2222: 1200000});
  assert.deepEqual(m.setValue(note.props, 'p_aaaa1111', null), {p_bbbb2222: 1200000});
  assert.equal(m.setValue({p_aaaa1111: true}, 'p_aaaa1111', ''), null);
});

test('칸 세트 고치기: 더하기(상태는 세 묶음 틀)·이름·단위·지우기·되살리기·차례·항목', () => {
  let {def, prop} = m.addProp([], 'status', rand);
  assert.match(prop.id, /^p_[A-Za-z0-9]{8}$/);
  assert.deepEqual(prop.options.map(o => [o.name, o.group]), [['할 일', 'todo'], ['진행', 'doing'], ['끝', 'done']]);
  ({def} = m.addProp(def, 'number', rand));
  const num = def[1].id;
  def = m.setUnit(m.renameProp(def, num, '  금액  '), num, '원');
  assert.deepEqual([def[1].name, def[1].unit], ['금액', '원']);
  assert.throws(() => m.renameProp(def, num, ''), /1~20자/);
  assert.throws(() => m.setUnit(def, prop.id, '가'.repeat(11)), /10자/);
  def = m.moveProp(def, num, -1);
  assert.deepEqual(def.map(p => p.type), ['number', 'status']);
  def = m.placeProp(def, num, prop.id, 'after');
  assert.deepEqual(def.map(p => p.type), ['status', 'number']);
  def = m.removeProp(def, num);
  assert.equal(def[1].removed, true);
  assert.equal(m.moveProp(def, prop.id, 1)[0].id, prop.id, '지운 칸 사이로는 옮기지 않음');
  def = m.restoreProp(def, num);
  assert.equal('removed' in def[1], false);
  def = m.addOption(def, prop.id, '보류', rand);
  const o = def[0].options.at(-1);
  assert.deepEqual([o.name, o.group], ['보류', 'todo']);
  def = m.groupOption(m.renameOption(def, prop.id, o.id, '쉼'), prop.id, o.id, 'done');
  assert.deepEqual([def[0].options.at(-1).name, def[0].options.at(-1).group], ['쉼', 'done']);
  const before = def[0].options.at(-1).color;
  def = m.colorOption(def, prop.id, o.id);
  assert.equal(def[0].options.at(-1).color, before % 8 + 1);
  def = m.removeOption(def, prop.id, o.id);
  assert.equal(def[0].options.length, 3);
  assert.equal(m.validateDef(def), def);
});

test('칸 세트 검사: 서버와 같은 숫자(지우지 않은 칸 20, 모두 40, 항목 30, 이름 1~20자, 종류, 묶음은 상태만)', () => {
  const many = k => Array.from({length: k}, (_, i) => P('p_' + String(i).padStart(8, '0'), '칸' + i, 'text'));
  assert.doesNotThrow(() => m.validateDef(many(20)));
  assert.throws(() => m.validateDef(many(21)));
  assert.throws(() => m.addProp(many(20), 'text', rand), /20개까지/);
  for (const bad of [[P('p_short', 'x', 'text')], [P('p_aaaa1111', '', 'text')], [P('p_aaaa1111', 'x', 'person')], [P('p_aaaa1111', 'x', 'text', {unit: '원'})],
    [P('p_aaaa1111', 'x', 'select', {options: [{id: 'o_aaaa1111', name: 'x', group: 'done'}]})], [P('p_aaaa1111', 'x', 'date'), P('p_aaaa1111', 'y', 'text')],
    [P('p_aaaa1111', 'x', 'select', {options: [{id: 'o_aaaa1111', name: 'x', color: 9}]})], {}]) {
    assert.throws(() => m.validateDef(bad), /속성 칸/, JSON.stringify(bad));
  }
  assert.equal(m.validateDef(null), null);
});

test('값: 읽기(숫자 쉼표·날짜 꼴)·검사·보이기', () => {
  const num = P('p_bbbb2222', '금액', 'number', {unit: '원'}), day = P('p_aaaa1111', '회의일', 'date');
  const sel = P('p_cccc3333', '상태', 'status', {options: [{id: 'o_doing001', name: '진행', color: 3, group: 'doing'}]});
  assert.deepEqual(m.parseInput(num, '1,200,000'), {ok: true, value: 1200000});
  assert.equal(m.parseInput(num, '가').ok, false);
  assert.deepEqual(m.parseInput(day, '2026-12-18'), {ok: true, value: '2026-12-18'});
  assert.equal(m.parseInput(day, '2026-02-30').ok, false);
  assert.deepEqual(m.parseInput(num, '  '), {ok: true, value: null});
  assert.equal(m.formatValue(day, '2026-12-18'), '12.18 (금)');
  assert.equal(m.formatValue(num, 1200000), '1,200,000원');
  assert.equal(m.formatValue(sel, 'o_doing001'), '진행');
  assert.equal(m.formatValue(sel, 'o_missing'), '');
  assert.equal(m.formatValue(P('p_dddd4444', '완료', 'check'), true), '✓');
  assert.deepEqual(m.validateProps({p_aaaa1111: 'x', p_bbbb2222: 1, p_cccc3333: false}), {p_aaaa1111: 'x', p_bbbb2222: 1, p_cccc3333: false});
  for (const bad of [{x: 1}, {p_aaaa1111: [1]}, {p_aaaa1111: {}}, {p_aaaa1111: '가'.repeat(201)}, [], 'x']) assert.throws(() => m.validateProps(bad), /속성 값/);
});
