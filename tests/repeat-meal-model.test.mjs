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

test('최근 먹은 음식: 오늘 다른 끼니 것도 뜨고, 새것부터·이름 하나에 한 번, 지금 끼니에 이미 있는 건 빼고, 그날 뒤 기록은 안 봄', () => {
  const list = [E('2026-10-01', 'meal', {slot: 'lunch', items: [{name: '가'}, {name: '나'}]}), E('2026-10-05', 'meal', {slot: 'dinner', items: [{name: '나'}, {name: '다'}]}),
    E('2026-10-06', 'meal', {slot: 'breakfast', items: [{name: '아침빵'}]}, {created_at: '2026-10-06T00:30:00Z'}), E('2026-10-06', 'meal', {slot: 'lunch', items: [{name: '점심밥'}]}),
    E('2026-10-07', 'meal', {slot: 'lunch', items: [{name: '내일'}]})];
  assert.deepEqual(m.recentFoods(list, '2026-10-06').map(i => i.name), ['점심밥', '아침빵', '다', '나', '가'], '오늘 줄도 뜬다(새것부터), 내일 기록은 안 뜬다');
  assert.deepEqual(m.recentFoods(list, '2026-10-06', 'lunch').map(i => i.name), ['아침빵', '다', '나', '가'], '지금 점심에 이미 있는 건 뺀다');
  assert.deepEqual(m.recentFoods(list, '2026-10-06', 'dinner', 2).map(i => i.name), ['점심밥', '아침빵'], '개수 상한');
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

// 요청 #4344: 양 고르기 목록은 그 줄의 단위를 따른다, 같은 단위면 숫자도 같은 비율, 음주 단위 바꾸기, 끼니별 합계, 같은 음식 한 줄.
test('양 고르기 목록: 병 → ½~4병(2병 있음), 조각 → 1~4조각, 인분 → ½~2인분, 지금 값이 없으면 끼워 넣기', () => {
  assert.deepEqual(m.amountOptions('1병'), ['½병', '1병', '1½병', '2병', '3병', '4병']);
  assert.deepEqual(m.amountOptions('2조각'), ['1조각', '2조각', '3조각', '4조각']);
  assert.deepEqual(m.amountOptions('1인분'), ['½인분', '1인분', '1½인분', '2인분']);
  assert.deepEqual(m.amountOptions('5병'), ['½병', '1병', '1½병', '2병', '3병', '4병', '5병'], '목록에 없는 값은 알맞은 자리에');
  assert.deepEqual(m.amountOptions('2½인분'), ['½인분', '1인분', '1½인분', '2인분', '2½인분']);
  assert.deepEqual(m.amountOptions('200g'), ['200g'], '큰 수 단위는 지금 값만');
  assert.deepEqual(m.amountOptions('큰 거'), ['큰 거', '½인분', '1인분', '1½인분', '2인분'], '단위를 모르는 글자는 지금 값 + 인분');
  assert.ok(m.amountOptions('1병').every(a => !a.includes('인분')), '병 줄에 인분이 섞이지 않는다');
});
test('양을 같은 단위로 바꾸면 숫자도 같은 비율(1병 → 2병), 단위가 다르면 글자만', () => {
  const beer = {name: '가상 맥주', amount: '1병', kcal: 150, carb_g: 12, protein_g: 1, fat_g: 0};
  assert.deepEqual(m.scaleItem(beer, '2병'), {...beer, amount: '2병', kcal: 300, carb_g: 24, protein_g: 2});
  assert.deepEqual(m.scaleItem(beer, '½병'), {...beer, amount: '½병', kcal: 75, carb_g: 6, protein_g: 0.5});
  assert.deepEqual(m.scaleItem(beer, '1인분'), {...beer, amount: '1인분'}, '병 → 인분은 숫자 그대로');
  assert.deepEqual(m.parseAmount('1½병'), {n: 1.5, unit: '병'});
  assert.equal(m.parseAmount('조금'), null);
  assert.equal(m.amountText(2.5, '병'), '2½병');
  assert.equal(m.amountText(5, '병'), '5병');
  assert.equal(m.amountText(2.3, '병'), '2.3병');
  assert.equal(m.scaleItem({name: '가', amount: '100g', kcal: 200}, '300g').kcal, 600);
});
test('음주 줄 단위 바꾸기: 그 줄만 바뀌고, 같은 종류·단위 줄이 있으면 합치고, 50을 넘으면 null', () => {
  assert.deepEqual(m.drinkRetag([{type: 'beer', unit: 'glass', n: 2}], 0, 'bottle'), [{type: 'beer', unit: 'bottle', n: 2}]);
  assert.deepEqual(m.drinkRetag([{type: 'soju', unit: 'glass', n: 1}, {type: 'beer', unit: 'glass', n: 2}], 1, 'can'), [{type: 'soju', unit: 'glass', n: 1}, {type: 'beer', unit: 'can', n: 2}], '바꾼 줄이 맨 뒤(지난번)로');
  assert.deepEqual(m.drinkRetag([{type: 'beer', unit: 'bottle', n: 1}, {type: 'beer', unit: 'glass', n: 2}], 1, 'bottle'), [{type: 'beer', unit: 'bottle', n: 3}]);
  assert.equal(m.drinkRetag([{type: 'beer', unit: 'bottle', n: 49}, {type: 'beer', unit: 'glass', n: 2}], 1, 'bottle'), null);
  assert.deepEqual(m.drinkRetag([{type: 'beer', unit: 'glass', n: 2}], 0, 'glass'), [{type: 'beer', unit: 'glass', n: 2}]);
  assert.deepEqual(['glass', 'bottle', 'can'].map(m.nextDrinkUnit), ['bottle', 'can', 'glass']);
  // 단위가 바뀌면 이번 주 합계 글자도 바뀐 단위
  const entries = [{day: '2026-10-06', data: {items: m.drinkRetag([{type: 'beer', unit: 'glass', n: 2}], 0, 'bottle')}}];
  assert.equal(m.weekDrinkText(m.weekDrink(entries, '2026-10-06')), '이번 주 맥주 2병 · 1일');
});
test('끼니별 합계 한 줄은 그 끼니 줄만 더하고 숫자 꼴은 오늘 줄과 같다, 같은 음식 이름은 한 줄', () => {
  const lunch = E('2026-10-06', 'meal', {slot: 'lunch', items: [{name: '가', kcal: 600, carb_g: 89, protein_g: 19, fat_g: 17}]});
  const dinner = E('2026-10-06', 'meal', {slot: 'dinner', items: [{name: '나', kcal: 300, carb_g: 40.5, protein_g: 10, fat_g: 5}]});
  assert.equal(m.slotTotalText('lunch', [lunch, dinner]), '점심 600kcal · 탄 89 · 단 19 · 지 17g');
  assert.equal(m.slotTotalText('breakfast', [lunch, dinner]), '아침 0kcal · 탄 0 · 단 0 · 지 0g');
  assert.equal(m.totalText(m.mealTotals([lunch, dinner])), '900kcal · 탄 129.5 · 단 29 · 지 22g');
  assert.deepEqual(m.dedupeItems([{name: '가상 밥'}, {name: '가상밥'}, {name: '국'}]).map(i => i.name), ['가상 밥', '국']);
  assert.equal(m.MEAL_PHOTOS_MAX, 4);
});

// ---- MEALPHOTO(요청 #4344): 하루 목표 대비 · 사진 가리키기 ----
test('목표 대비: 칸마다 현재/목표·%·넘김, 목표 없는 칸은 숫자만, 목표가 없으면 지금 모양 그대로', () => {
  const tot = {kcal: 1799, carb_g: 199, protein_g: 68, fat_g: 78};
  const goal = {kcal: 2000, carb_g: 250, protein_g: 90, fat_g: 60};
  assert.equal(m.dayGoalText(tot, goal), '오늘 kcal 1,799 / 2,000 · 탄 199/250 · 단 68/90 · 지 78/60');
  const p = m.goalProgress(tot, goal);
  assert.deepEqual(p.map(x => [x.key, x.pct, x.over]), [['kcal', 90, false], ['carb_g', 80, false], ['protein_g', 76, false], ['fat_g', 130, true]]);
  assert.equal(m.goalBar(130), 100); assert.equal(m.goalBar(-5), 0); assert.equal(m.goalBar(null), 0);
  assert.equal(m.dayGoalText(tot, {kcal: 2000}), '오늘 kcal 1,799 / 2,000 · 탄 199g · 단 68g · 지 78g');
  assert.equal(m.dayGoalText(tot, null), `오늘 ${m.totalText(tot)}`);
  assert.equal(m.dayGoalText(tot, {}), `오늘 ${m.totalText(tot)}`);
});

test('시트 주간 줄: kcal 목표가 있으면 하루 평균의 목표 대비 %, 없으면 지금 글 그대로', () => {
  assert.equal(m.weekMealText({days: 3, avg: 1850}, {kcal: 2000}), '이번 주 3일 기록 · 하루 평균 1,850kcal · 목표 대비 93%');
  assert.equal(m.weekMealText({days: 3, avg: 1850}, {carb_g: 250}), '이번 주 3일 기록 · 하루 평균 1,850kcal');
  assert.equal(m.weekMealText({days: 0, avg: 0}, {kcal: 2000}), '이번 주 없음');
});

test('사진 가리키기: ph(숫자)·att·gd만, 4개까지, 앞 판 한 장 모양도 읽음, 이상한 값은 버림', () => {
  const NOTE = '00000000-0000-4000-8000-0000000000aa';
  assert.deepEqual(m.photoRefs({src: 'gd', id: 'g1'}), [{src: 'gd', id: 'g1'}]);
  assert.deepEqual(m.photoRefs([{src: 'ph', id: '12'}, {src: 'ph', id: 'x1'}, {src: 'url', id: 'a'}, {src: 'att', id: `${NOTE}:f_1`, extra: 1}]),
    [{src: 'ph', id: '12'}, {src: 'att', id: `${NOTE}:f_1`}]);
  assert.equal(m.photoRefs(Array.from({length: 6}, (_, i) => ({src: 'ph', id: String(i + 1)}))).length, 4);
  assert.deepEqual(m.photoRefs(null), []);
  assert.equal(m.photoValue([]), null);
  assert.deepEqual(m.attRef(m.attId(NOTE, 'f_1')), {note: NOTE, file: 'f_1'});
  assert.equal(m.attRef('nope'), null);
});
