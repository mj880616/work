// HAB-식사음주(요청 4184): 식사·음주 숫자 계산(app/repeat-meal-model.mjs) 단위 시험. 가짜 음식 이름·값만.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as m from '../app/repeat-meal-model.mjs';

const E = (day, kind, data, extra = {}) => ({id: day + kind + Math.random(), track_id: 't', day, kind, data, created_at: `${day}T01:00:00Z`, ...extra});

test('끼니는 시각으로 미리 고른다: 11시 전 아침 · 16시 전 점심 · 21시 전 저녁 · 그 밖 간식', () => {
  assert.deepEqual([6, 10, 11, 15, 16, 20, 21, 23, 2].map(m.slotByHour), ['breakfast', 'breakfast', 'lunch', 'lunch', 'dinner', 'dinner', 'snack', 'snack', 'snack']);
});

test('하루 합계 한 줄, 양 바꾸면 같은 비율, 참고 표 한 줄 → 1인분 숫자', () => {
  const day = [E('2026-10-06', 'meal', {slot: 'lunch', items: [{name: '가상 볶음밥', amount: '1인분', kcal: 540, carb_g: 84, protein_g: 15, fat_g: 15}]}),
    E('2026-10-06', 'meal', {slot: 'dinner', items: [{name: '가상 국', kcal: 60, carb_g: 5, protein_g: 4, fat_g: 2}, {name: '가상 물'}]})];
  assert.equal(m.totalText(m.mealTotals(day)), '600kcal · 탄 89 · 단 19 · 지 17g');
  assert.deepEqual(m.scaleItem({name: '가', amount: '1인분', kcal: 500, carb_g: 80, protein_g: 10, fat_g: 10.5}, '½인분'), {name: '가', amount: '½인분', kcal: 250, carb_g: 40, protein_g: 5, fat_g: 5.3});
  assert.deepEqual(m.scaleItem({name: '가', amount: '1공기', kcal: 300}, '2인분'), {name: '가', amount: '2인분', kcal: 300}, '앞 양을 모르면 숫자는 그대로');
  assert.deepEqual(m.itemFromRef({code: 'D001', name: '가상 볶음밥', base_g: 100, serving_g: 300, kcal: 180, carb_g: 28, protein_g: 5, fat_g: 5}),
    {name: '가상 볶음밥', amount: '1인분', kcal: 540, carb_g: 84, protein_g: 15, fat_g: 15, ref: 'D001'});
});

test('칸 고치기: 숫자는 범위 안으로, 빈칸 = 0, 이름 비우면 그대로, 서버 AI 줄도 기록 모양으로 한 번 더 거름', () => {
  const it = {name: '가', amount: '1인분', kcal: 100, carb_g: 10, protein_g: 1, fat_g: 1};
  assert.equal(m.editItem(it, 'kcal', '9999').kcal, 5000);
  assert.equal(m.editItem(it, 'carb_g', '').carb_g, 0);
  assert.equal(m.editItem(it, 'fat_g', '-3').fat_g, 0);
  assert.equal(m.editItem(it, 'name', '  ').name, '가');
  assert.equal(m.editItem(it, 'amount', '2인분').kcal, 200);
  assert.deepEqual(m.cleanItems([{name: '나', amount: '1개', kcal: 90.4, carb_g: 20, protein_g: 1, fat_g: 0, ref: 'D 1'}, {name: '', kcal: 1, carb_g: 0, protein_g: 0, fat_g: 0}, {name: '다', kcal: 9000, carb_g: 0, protein_g: 0, fat_g: 0}]),
    [{name: '나', amount: '1개', kcal: 90, carb_g: 20, protein_g: 1, fat_g: 0}]);
});

test('최근 먹은 음식: 그날 앞 기록에서 최근 순·이름 하나에 한 번', () => {
  const list = [E('2026-10-01', 'meal', {slot: 'lunch', items: [{name: '가'}, {name: '나'}]}), E('2026-10-05', 'meal', {slot: 'dinner', items: [{name: '나'}, {name: '다'}]}), E('2026-10-06', 'meal', {slot: 'lunch', items: [{name: '오늘'}]})];
  assert.deepEqual(m.recentFoods(list, '2026-10-06').map(i => i.name), ['다', '나', '가']);
});

test('음주: 1잔 더하기는 같은 종류·단위에 합치고 맨 뒤로(= 지난번), 빼면 0이 되면 줄이 빠짐, 6종류·50 넘으면 null', () => {
  let items = m.drinkAdd([], 'beer', 'glass', 1);
  items = m.drinkAdd(items, 'soju', 'bottle', 0.5);
  items = m.drinkAdd(items, 'beer', 'glass', 1);
  assert.deepEqual(items, [{type: 'soju', unit: 'bottle', n: 0.5}, {type: 'beer', unit: 'glass', n: 2}]);
  assert.equal(m.drinkText(items), '소주 ½병 · 맥주 2잔');
  assert.deepEqual(m.drinkAdd(items, 'soju', 'bottle', -1), [{type: 'beer', unit: 'glass', n: 2}]);
  assert.equal(m.drinkAdd([{type: 'beer', unit: 'can', n: 50}], 'beer', 'can', 1), null);
  const six = ['beer', 'soju', 'wine', 'makgeolli', 'other'].flatMap(t => [{type: t, unit: 'glass', n: 1}]).concat({type: 'beer', unit: 'can', n: 1});
  assert.equal(m.drinkAdd(six, 'wine', 'can', 1), null);
  assert.deepEqual(m.lastDrink([E('2026-10-05', 'drink', {items: [{type: 'wine', unit: 'glass', n: 1}, {type: 'soju', unit: 'bottle', n: 1}]}, {updated_at: '2026-10-05T12:00:00Z'})]), {type: 'soju', unit: 'bottle'});
  assert.equal(m.lastDrink([]), null);
  assert.equal(m.unitFor([], 'soju'), 'bottle');
  assert.equal(m.fmtCount(1.5), '1½');
});

test('음주 주간 합계(마신 날 수 포함, 목표·경고 없음)·칩 글자', () => {
  const list = [E('2026-10-05', 'drink', {items: [{type: 'beer', unit: 'glass', n: 2}]}), E('2026-10-06', 'drink', {items: [{type: 'beer', unit: 'glass', n: 2}, {type: 'soju', unit: 'bottle', n: 1}]}), E('2026-10-04', 'drink', {items: [{type: 'wine', unit: 'glass', n: 9}]})];
  assert.equal(m.weekDrinkText(m.weekDrink(list, '2026-10-06')), '이번 주 맥주 4잔 · 소주 1병 · 2일');
  assert.equal(m.weekDrinkText(m.weekDrink([], '2026-10-06')), '이번 주 없음');
  assert.equal(m.chipExtraMd('drink', [list[0]]), '맥주 2잔');
  assert.equal(m.chipExtraMd('drink', [list[1]]), '소주 1병 외');
  assert.equal(m.chipExtraMd('meal', [E('2026-10-06', 'meal', {slot: 'lunch', items: [{name: '가', kcal: 1850}]})]), '1,850kcal');
  assert.deepEqual(m.weekMeal([E('2026-10-05', 'meal', {items: [{kcal: 1000}]}), E('2026-10-06', 'meal', {items: [{kcal: 2000}]})], '2026-10-06'), {days: 2, avg: 1500});
});
