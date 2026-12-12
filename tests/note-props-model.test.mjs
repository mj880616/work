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

// NTP-표(요청 3640번 ③): [목록] 폴더 표 — 보일 속성 칸·켜고 끄기·표 설정 한 칸 바꾸기·속성 칸 정렬.
test('표: 보일 칸은 cols(칸 세트 차례), 없으면 모두 · 켜고 끄다 모두 켜지면 null', () => {
  const folders = [{id:'F1', parent_id:null, props_def:[P('p_aaaa1111', '회의일', 'date'), P('p_bbbb2222', '금액', 'number')]}, {id:'F2', parent_id:'F1', props_def:[P('p_cccc3333', '메모', 'text')]}];
  assert.deepEqual(m.tableProps('F2', folders, null).map(p => p.id), ['p_aaaa1111', 'p_bbbb2222', 'p_cccc3333']);
  assert.deepEqual(m.tableProps('F2', folders, {cols:['p_cccc3333', 'p_aaaa1111']}).map(p => p.id), ['p_aaaa1111', 'p_cccc3333']);
  assert.deepEqual(m.toggleTableCol('F2', folders, null, 'p_bbbb2222'), ['p_aaaa1111', 'p_cccc3333']);
  assert.equal(m.toggleTableCol('F2', folders, {cols:['p_aaaa1111', 'p_cccc3333']}, 'p_bbbb2222'), null);
  assert.equal(m.propColKey('p_aaaa1111'), 'p:p_aaaa1111');
  assert.equal(m.propColId('p:p_aaaa1111'), 'p_aaaa1111');
  assert.equal(m.propColId('changed'), null);
  assert.equal(m.propColId('p:nope'), null);
});
test('표: 설정 한 칸 바꾸기는 서버가 받는 키만 남기고, 모두 비면 null', () => {
  assert.deepEqual(m.patchTableView({cols:['p_aaaa1111'], junk:1}, {sort:{key:'changed', dir:'desc'}}), {cols:['p_aaaa1111'], sort:{key:'changed', dir:'desc'}});
  assert.deepEqual(m.patchTableView({cols:['p_aaaa1111'], sort:{key:'x', dir:'asc'}}, {cols:null}), {sort:{key:'x', dir:'asc'}});
  assert.equal(m.patchTableView(null, {cols:null}), null);
});
test('표: 속성 칸 정렬 — 빈 값은 방향과 상관없이 맨 아래, 고르기는 항목 차례, 숫자·날짜·글', () => {
  const num = P('p_bbbb2222', '금액', 'number'), day = P('p_aaaa1111', '회의일', 'date'), txt = P('p_cccc3333', '메모', 'text');
  const sel = {...P('p_dddd4444', '상태', 'status'), options:[{id:'o_a0000001', name:'할 일'}, {id:'o_b0000001', name:'진행'}]};
  const sort = (prop, vals, dir) => vals.slice().sort((a, b) => m.compareProp(prop, a, b, dir));
  assert.deepEqual(sort(num, [5, null, 1, 30], 'asc'), [1, 5, 30, null]);
  assert.deepEqual(sort(num, [5, null, 1, 30], 'desc'), [30, 5, 1, null]);
  assert.deepEqual(sort(day, ['2026-12-18', '2026-01-02', null], 'asc'), ['2026-01-02', '2026-12-18', null]);
  assert.deepEqual(sort(sel, ['o_b0000001', 'o_a0000001', 'o_gone0001'], 'asc'), ['o_a0000001', 'o_b0000001', 'o_gone0001']);
  assert.deepEqual(sort(txt, ['나', '가10', '가2'], 'asc'), ['가2', '가10', '나']);
});

// NTP-표 ③-나 거르기: 조건 정리·맞춤·글자.
test('거르기: 보이는 칸·맞는 조건만 남기고, 고르기·상태·체크·날짜 조건으로 맞춘다', () => {
  const st = {...P('p_stat0001', '상태', 'status'), options:[{id:'o_t0000001', name:'할 일', group:'todo'}, {id:'o_d0000001', name:'끝', group:'done'}]};
  const ck = P('p_chck0001', '완료', 'check'), dy = P('p_date0001', '회의일', 'date'), nm = P('p_numb0001', '금액', 'number');
  const props = [st, ck, dy, nm];
  assert.deepEqual(m.cleanFilters([{id:'p_stat0001', op:'in', v:['o_t0000001', 'o_gone0001']}, {id:'p_numb0001', op:'in', v:[1]}, {id:'p_zzzz0001', op:'on'}, {id:'p_chck0001', op:'on'}, {id:'p_chck0001', op:'on'}], props),
    [{id:'p_stat0001', op:'in', v:['o_t0000001']}, {id:'p_chck0001', op:'on'}]);
  const note = props => ({props});
  const today = '2026-10-07'; // 수요일 — 이번 주 10-05(월)~10-11(일)
  assert.equal(m.matchFilters(note({p_stat0001:'o_t0000001'}), [{id:'p_stat0001', op:'in', v:['o_t0000001']}], props, today), true);
  assert.equal(m.matchFilters(note({p_stat0001:'o_d0000001'}), [{id:'p_stat0001', op:'notdone'}], props, today), false);
  assert.equal(m.matchFilters(note(null), [{id:'p_stat0001', op:'notdone'}], props, today), true);
  assert.equal(m.matchFilters(note({p_chck0001:true}), [{id:'p_chck0001', op:'off'}], props, today), false);
  for (const [day, op, want] of [['2026-10-11', 'week', true], ['2026-10-12', 'week', false], ['2026-10-31', 'month', true], ['2026-10-06', 'past', true], ['2026-10-07', 'next', true], [null, 'none', true], ['2026-10-01', 'none', false]])
    assert.equal(m.matchFilters(note({p_date0001:day}), [{id:'p_date0001', op}], props, today), want, `${day} ${op}`);
  // 조건끼리는 '그리고'.
  assert.equal(m.matchFilters(note({p_stat0001:'o_t0000001', p_chck0001:true}), [{id:'p_stat0001', op:'in', v:['o_t0000001']}, {id:'p_chck0001', op:'off'}], props, today), false);
  assert.equal(m.filterLabel(st, {id:'p_stat0001', op:'in', v:['o_t0000001', 'o_d0000001']}), '상태: 할 일·끝');
  assert.equal(m.filterLabel(dy, {id:'p_date0001', op:'week'}), '회의일: 이번 주');
  assert.deepEqual(m.setPropFilters([{id:'a', op:'on'}, {id:'b', op:'on'}], 'a', []), [{id:'b', op:'on'}]);
  // 숫자 이상·이하, 글 포함(글자 크기 무시).
  const tx = P('p_text0001', '메모', 'text');
  assert.deepEqual(m.cleanFilters([{id:'p_numb0001', op:'gte', v:100}, {id:'p_numb0001', op:'lte', v:'x'}, {id:'p_text0001', op:'has', v:'  가나 '}, {id:'p_text0001', op:'has', v:''}], [nm, tx]),
    [{id:'p_numb0001', op:'gte', v:100}, {id:'p_text0001', op:'has', v:'가나'}]);
  assert.equal(m.matchFilters(note({p_numb0001:150}), [{id:'p_numb0001', op:'gte', v:100}, {id:'p_numb0001', op:'lte', v:200}], [nm], today), true);
  assert.equal(m.matchFilters(note({p_numb0001:250}), [{id:'p_numb0001', op:'lte', v:200}], [nm], today), false);
  assert.equal(m.matchFilters(note(null), [{id:'p_numb0001', op:'gte', v:0}], [nm], today), false);
  assert.equal(m.matchFilters(note({p_text0001:'ABC 회의'}), [{id:'p_text0001', op:'has', v:'abc'}], [tx], today), true);
  assert.equal(m.filterLabel({...nm, unit:'원'}, {id:'p_numb0001', op:'gte', v:1000}), '금액: 1,000원 이상');
  assert.equal(m.filterLabel(tx, {id:'p_text0001', op:'has', v:'가'}), "메모: '가' 포함");
});

test('속성 칸 너비: table_view.widths ↔ 칸 열쇠, 화면 종류 꼬리, 이상한 값 버림, 모두 비면 null', () => {
  const view = { cols: ['p_aaaaaaaa'], widths: { p_aaaaaaaa: 120, p_aaaaaaaa_f: 90.4, p_bbbbbbbb_p: 9999, title: 200, 'p_cccccccc_x': 80, p_dddddddd: '100' } };
  assert.deepEqual(m.tableWidths(view), { 'p:p_aaaaaaaa': 120, 'p:p_aaaaaaaa_f': 90 });
  assert.deepEqual(m.tableWidths(null), {});
  assert.deepEqual(m.tableWidths({ widths: [1] }), {});
  assert.deepEqual(m.withTableWidth(view, 'p:p_bbbbbbbb', 'p', 77), { p_aaaaaaaa: 120, p_aaaaaaaa_f: 90, p_bbbbbbbb_p: 77 });
  assert.deepEqual(m.withTableWidth(view, 'p:p_aaaaaaaa', '', null), { p_aaaaaaaa_f: 90 });
  assert.equal(m.withTableWidth({ widths: { p_aaaaaaaa: 120 } }, 'p:p_aaaaaaaa', '', null), null);
  assert.deepEqual(m.withTableWidth(view, 'title', '', 300), { p_aaaaaaaa: 120, p_aaaaaaaa_f: 90 }); // 공통 칸은 폴더 표 설정에 넣지 않음
  assert.deepEqual(m.withTableWidth(null, 'p:p_aaaaaaaa', 'f', 30), null); // 범위 밖은 기본 폭
});

// PLT-틀(요청 #4187, 설계 docs/design/plants.md 2-1·3-2): 번호(자동)·나이 표시·식물 틀.
test('번호(자동): 같은 앞글자 + 숫자만 세어 가장 큰 번호 + 1, 자릿수 맞춤', () => {
  const p = {id: 'p_num00001', name: '번호', type: 'autonum', prefix: 'P-', digits: 3};
  assert.equal(m.nextNumber(p, []), 'P-001');
  assert.equal(m.nextNumber(p, ['P-004', 'P-011', 'Q-099', '손으로', 'P-2', ' P-009 ']), 'P-012');
  assert.equal(m.nextNumber({...p, prefix: undefined, digits: 2}, ['07', 'P-099']), '08');
  assert.equal(m.nextNumber({...p, prefix: 'a.b'}, ['axb7', 'a.b3']), 'a.b004', '앞글자의 . 은 글자 그대로');
  assert.equal(m.nextNumber(p, ['P-999']), 'P-1000', '자릿수를 넘으면 늘어남');
  assert.equal(m.numberTaken('P-004', ['P-004']), true);
  assert.equal(m.numberTaken(' P-004 ', ['P-004']), true);
  assert.equal(m.numberTaken('P-005', ['P-004']), false);
  assert.equal(m.numberTaken('', ['']), false);
  assert.deepEqual(m.parseInput(p, ' P-012 '), {ok: true, value: 'P-012'});
  assert.equal(m.formatValue(p, 'P-012'), 'P-012');
});

test('나이: 날짜부터 오늘까지(앞날·빈 값은 빈 글), 나이 표시가 켜진 날짜 칸만', () => {
  assert.equal(m.ageText('2025-09-14', '2026-12-12'), '1년 2개월');
  assert.equal(m.ageText('2025-09-12', '2026-12-12'), '1년 3개월');
  assert.equal(m.ageText('2024-12-12', '2026-12-12'), '2년');
  assert.equal(m.ageText('2026-07-10', '2026-12-12'), '5개월');
  assert.equal(m.ageText('2026-12-01', '2026-12-12'), '11일');
  assert.equal(m.ageText('2026-11-20', '2026-12-12'), '22일');
  assert.equal(m.ageText('2026-12-12', '2026-12-12'), '오늘');
  assert.equal(m.ageText('2026-12-13', '2026-12-12'), '');
  assert.equal(m.ageText('', '2026-12-12'), '');
  const d = {id: 'p_day00001', name: '심은 때', type: 'date'};
  assert.equal(m.propAge({...d, age: true}, '2026-07-10', '2026-12-12'), '5개월');
  assert.equal(m.propAge(d, '2026-07-10', '2026-12-12'), '');
  assert.equal(m.seoulToday(new Date('2026-12-12T16:00:00Z')), '2026-12-13', '서울 자정 넘김');
  assert.equal(m.propColWidth({...d, age: true}) > m.propColWidth(d), true);
});

test('칸 세트 검사: prefix·digits는 번호만, age는 날짜만(서버와 같은 규칙)', () => {
  const ok = [P('p_num00001', '번호', 'autonum', {prefix: 'P-', digits: 3}), P('p_day00001', '심은 때', 'date', {age: true}), P('p_num00002', '번호2', 'autonum', {prefix: '', digits: 6})];
  assert.equal(m.validateDef(ok), ok);
  const bad = [P('p_aaaa1111', 'x', 'text', {prefix: 'P-'}), P('p_aaaa1111', 'x', 'number', {digits: 3}), P('p_aaaa1111', 'x', 'text', {age: true}),
    P('p_aaaa1111', 'x', 'autonum', {prefix: 'ABCDEF'}), P('p_aaaa1111', 'x', 'autonum', {prefix: 'P -'}), P('p_aaaa1111', 'x', 'autonum', {digits: 7}),
    P('p_aaaa1111', 'x', 'autonum', {digits: 0}), P('p_aaaa1111', 'x', 'autonum', {digits: 2.5}), P('p_aaaa1111', 'x', 'date', {age: 'yes'})];
  for (const b of bad) assert.throws(() => m.validateDef([b]), /속성 칸/, JSON.stringify(b));
  const {def, prop} = m.addProp([], 'autonum', rand);
  assert.equal(prop.type, 'autonum'); assert.equal(prop.digits, 3); assert.equal(m.validateDef(def), def);
  assert.equal(m.setPrefix(def, prop.id, ' P- ')[0].prefix, 'P-');
  assert.equal('prefix' in m.setPrefix(m.setPrefix(def, prop.id, 'P-'), prop.id, '')[0], false);
  assert.throws(() => m.setPrefix(def, prop.id, 'P 1'), /앞글자/);
  const day = [P('p_day00001', '날', 'date')];
  assert.equal(m.setAge(day, 'p_day00001', true)[0].age, true);
  assert.equal('age' in m.setAge(m.setAge(day, 'p_day00001', true), 'p_day00001', false)[0], false);
});

test('식물 틀: 여섯 칸(번호 P-·나이 표시 날짜·장소 고르기·상태 다섯 항목·떠나보냄 = 끝), 지금 칸 뒤에 이어 붙임', () => {
  const def = m.templateDef(null, 'plant', rand);
  assert.deepEqual(def.map(p => [p.name, p.type]), [['번호', 'autonum'], ['종류', 'text'], ['심은 때', 'date'], ['장소', 'select'], ['상태', 'status'], ['문제', 'text']]);
  assert.equal(def[0].prefix, 'P-'); assert.equal(def[0].digits, 3); assert.equal(def[2].age, true); assert.deepEqual(def[3].options, []);
  assert.deepEqual(def[4].options.map(o => [o.name, o.group]), [['좋음', 'doing'], ['보통', 'doing'], ['나쁨', 'doing'], ['쉼', 'todo'], ['떠나보냄', 'done']]);
  assert.equal(new Set(def.map(p => p.id)).size, 6);
  const more = m.templateDef([P('p_keep0001', '메모', 'text'), P('p_gone0001', '옛', 'text', {removed: true})], 'plant', rand);
  assert.equal(more.length, 8); assert.equal(more[0].id, 'p_keep0001'); assert.equal(more[1].removed, true);
  assert.throws(() => m.templateDef(null, '없는 틀', rand), /틀/);
  const full = Array.from({length: 18}, (_, i) => P('p_' + String(i).padStart(8, '0'), '칸' + i, 'text'));
  assert.throws(() => m.templateDef(full, 'plant', rand), /20개/);
  assert.ok(m.PROP_TYPES.includes('autonum')); assert.equal(m.PROP_TYPE_NAMES.autonum, '번호');
});
