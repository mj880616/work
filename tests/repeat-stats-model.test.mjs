import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cardStats, goalGap, goalOf, metricsOf, periodsOf, periodValue, buildCtx, fmtMetric, metricById, BAR_DAYS} from '../app/repeat-stats-model.mjs';
// HABITCARD(요청 #4314): 습관 카드 통계 계산. 시계 2026-10-06(화). 주는 월요일 시작 → 이번 주 10-05~, 지난주 09-28~10-04. 가짜 이름·값만.
const TODAY = '2026-10-06';
const T = (shape, extra = {}) => ({id: 't', name: '가상', shape, cadence: 'daily', fields: {}, ...extra});
const E = (day, data, id = day) => ({id, track_id: 't', day, data});
const meal = (day, kcal, c = 0, p = 0, f = 0) => E(day, {slot: 'lunch', items: [{name: '가상 밥', kcal, carb_g: c, protein_g: p, fat_g: f}]});

test('기간: 이번 주는 월~오늘, 지난주는 월~일, 30일은 오늘 포함 30일(주 경계)', () => {
  const [a, b, c] = periodsOf(TODAY);
  assert.deepEqual([a.from, a.to], ['2026-10-05', '2026-10-06']);
  assert.deepEqual([b.from, b.to], ['2026-09-28', '2026-10-04']);
  assert.deepEqual([c.from, c.to], ['2026-09-07', '2026-10-06']);
  // 월요일 당일이면 이번 주는 하루, 일요일이면 월~일 전체
  assert.deepEqual([periodsOf('2026-10-05')[0].from, periodsOf('2026-10-05')[0].to], ['2026-10-05', '2026-10-05']);
  assert.equal(periodsOf('2026-10-11')[0].from, '2026-10-05');
  assert.equal(periodsOf('2026-10-11')[1].to, '2026-10-04');
});

test('주 경계: 일요일 기록은 지난주, 월요일 기록은 이번 주로 센다', () => {
  const t = T('drink');
  const entries = [E('2026-10-04', {items: [{type: 'beer', unit: 'glass', n: 2}]}), E('2026-10-05', {items: [{type: 'beer', unit: 'glass', n: 3}]})];
  const s = cardStats(t, 'n', {entries}, TODAY);
  assert.equal(s.periods[0].value, 3);
  assert.equal(s.periods[1].value, 2);
  assert.equal(s.periods[2].value, 5);
  assert.equal(s.periods[2].text, '5잔');
});

test('빈 날: 기록이 없는 기간은 0이 아니라 null(–), 평균은 기록한 날만으로 낸다', () => {
  const t = T('meal');
  const empty = cardStats(t, 'kcal', {entries: []}, TODAY);
  assert.ok(empty.empty);
  assert.deepEqual(empty.periods.map(p => p.value), [null, null, null]);
  assert.deepEqual(empty.periods.map(p => p.text), ['–', '–', '–']);
  assert.ok(empty.bars.every(b => b.value === null && b.h === 0));
  // 이번 주에 하루(10-05)만 1,800kcal → 하루 평균 1,800(0인 날을 끼워 평균 내지 않음)
  const one = cardStats(t, 'kcal', {entries: [meal('2026-10-05', 1800)]}, TODAY);
  assert.equal(one.periods[0].value, 1800);
  assert.equal(one.periods[0].text, '1,800kcal');
  // 같은 날 두 끼는 하루 합
  const two = cardStats(t, 'kcal', {entries: [meal('2026-10-05', 1000), meal('2026-10-05', 600, 0, 0, 0), meal('2026-10-06', 2000)]}, TODAY);
  assert.equal(two.periods[0].value, (1600 + 2000) / 2);
});

test('막대: 최근 14일, 오늘이 마지막, 가장 큰 날이 100%, 빈 날은 0', () => {
  const t = T('meal');
  const s = cardStats(t, 'kcal', {entries: [meal('2026-10-06', 2000), meal('2026-10-05', 1000)]}, TODAY);
  assert.equal(s.bars.length, BAR_DAYS);
  assert.equal(s.bars.at(-1).day, TODAY);
  assert.equal(s.bars.at(-1).today, true);
  assert.equal(s.bars[0].day, '2026-09-23');
  assert.equal(s.bars.at(-1).h, 100);
  assert.equal(s.bars.at(-2).h, 50);
  assert.equal(s.bars[0].h, 0);
});

test('목표 대비 %: 넘김/못 넘김이 아니라 얼마나(+12% · −7% · ±0%)', () => {
  assert.deepEqual(goalGap(1120, 1000), {pct: 112, gap: 12, over: true, text: '+12%'});
  assert.equal(goalGap(930, 1000).text, '−7%');
  assert.equal(goalGap(1000, 1000).text, '±0%');
  // 9,900과 3,000은 같은 '못 넘김'이 아니다(걷기 카드 공통 규칙)
  assert.equal(goalGap(9900, 10000).text, '−1%');
  assert.equal(goalGap(3000, 10000).text, '−70%');
  assert.equal(goalGap(null, 1000), null);
  assert.equal(goalGap(500, 0), null);
  assert.equal(goalGap(500, null), null);
});

test('식사 카드: 하루 목표가 있으면 기간·막대마다 목표 대비, 목표 선 높이, 없으면 대비 없음', () => {
  const entries = [meal('2026-10-05', 2200), meal('2026-10-06', 1800), meal('2026-10-01', 1000)];
  const withGoal = T('meal', {fields: {goal: {kcal: 2000, protein_g: 100}}});
  const s = cardStats(withGoal, 'kcal', {entries}, TODAY);
  assert.equal(s.goal, 2000);
  assert.equal(s.periods[0].value, 2000);
  assert.equal(s.periods[0].gap.text, '±0%');
  assert.equal(s.periods[1].gap.text, '−50%');
  assert.equal(s.bars.at(-2).gap.text, '+10%');
  assert.equal(s.goalH, Math.round((2000 / 2200) * 100));
  // 단백질 목표는 있지만 탄수화물 목표는 없음
  assert.equal(cardStats(withGoal, 'protein_g', {entries}, TODAY).goal, 100);
  assert.equal(cardStats(withGoal, 'carb_g', {entries}, TODAY).goal, null);
  assert.equal(cardStats(withGoal, 'carb_g', {entries}, TODAY).periods[0].gap, null);
  const none = cardStats(T('meal'), 'kcal', {entries}, TODAY);
  assert.equal(none.goal, null);
  assert.equal(none.goalH, null);
  assert.ok(none.periods.every(p => p.gap === null));
  assert.equal(goalOf(T('check'), 'kcal'), null);
});

test('웨이트: 볼륨·세트·최고 무게·한 날, 최고 무게는 합이 아니라 가장 큰 날', () => {
  const t = T('sets');
  const entries = [E('2026-10-05', {exercise: '가상 스쿼트', sets: [{kg: 60, reps: 10}, {kg: 80, reps: 5}]}), E('2026-10-06', {exercise: '가상 벤치', sets: [{kg: 50, reps: 10}]}, 'b')];
  const done = new Set(['2026-10-05', '2026-10-06']);
  const vol = cardStats(t, 'volume', {entries, done}, TODAY);
  assert.equal(vol.periods[0].value, 60 * 10 + 80 * 5 + 50 * 10);
  assert.equal(vol.periods[0].text, '1,500kg');
  assert.equal(cardStats(t, 'sets', {entries, done}, TODAY).periods[0].value, 3);
  assert.equal(cardStats(t, 'maxKg', {entries, done}, TODAY).periods[0].value, 80);
  assert.equal(cardStats(t, 'days', {entries, done}, TODAY).periods[0].text, '2일');
  assert.deepEqual(metricsOf(t).map(m => m.id), ['volume', 'sets', 'maxKg', 'days']);
});

test('거리·시간: 거리 합(km 두 자리)·시간(분·시간)·횟수, 수영만 있으면 m', () => {
  const t = T('distance');
  const run = [E('2026-10-05', {sport: 'run', meters: 5020, seconds: 1684}, 'a'), E('2026-10-06', {sport: 'run', meters: 10000, seconds: 3600}, 'b')];
  const d = cardStats(t, 'meters', {entries: run}, TODAY);
  assert.equal(d.periods[0].text, '15.02km');
  assert.equal(cardStats(t, 'seconds', {entries: run}, TODAY).periods[0].text, '1시간 28분');
  assert.equal(cardStats(t, 'seconds', {entries: [E('2026-10-06', {sport: 'run', meters: 1, seconds: 4200})]}, TODAY).periods[0].text, '1시간 10분');
  assert.equal(cardStats(t, 'count', {entries: run}, TODAY).periods[0].text, '2번');
  const swim = cardStats(t, 'meters', {entries: [E('2026-10-06', {sport: 'swim', meters: 1500, seconds: 2400})]}, TODAY);
  assert.equal(swim.periods[0].text, '1,500m');
  // 다른 습관의 기록 줄은 섞이지 않는다
  assert.equal(cardStats(t, 'count', {entries: [{...run[0], track_id: 'other'}]}, TODAY).periods[0].value, null);
});

test('체크 모양: 한 날 수, 숫자·시간 칸이 있으면 합', () => {
  const t = T('check', {fields: {number_unit: '잔', minutes: true}});
  assert.deepEqual(metricsOf(t).map(m => m.id), ['days', 'num', 'minutes']);
  assert.deepEqual(metricsOf(T('check')).map(m => m.id), ['days']);
  const done = new Set(['2026-10-04', '2026-10-05', '2026-10-06']);
  const checks = new Map([['2026-10-05', {num: 6, minutes: 30}], ['2026-10-06', {num: 4.5, minutes: null}], ['2026-10-04', {num: null, minutes: 20}]]);
  assert.equal(cardStats(t, 'days', {done, checks}, TODAY).periods[0].text, '2일');
  assert.equal(cardStats(t, 'days', {done, checks}, TODAY).periods[1].text, '1일');
  assert.equal(cardStats(t, 'num', {done, checks}, TODAY).periods[0].text, '10.5잔');
  assert.equal(cardStats(t, 'minutes', {done, checks}, TODAY).periods[0].text, '30분');
});

test('모르는 지표 id는 첫 지표로, 시험 도우미(periodValue·buildCtx·fmtMetric) 일관성', () => {
  const t = T('meal');
  assert.equal(metricById(t, 'nope').id, 'kcal');
  const ctx = buildCtx(t, {entries: [meal('2026-10-05', 500), meal('2026-10-06', 700)]});
  const m = metricById(t, 'kcal');
  assert.equal(periodValue(m, ctx, '2026-10-05', '2026-10-06'), 600);
  assert.equal(periodValue(m, ctx, '2026-09-01', '2026-09-02'), null);
  assert.equal(fmtMetric(m, null), '–');
});

test('걸음 카드(요청 4424): 숫자 칸 하루 목표가 있으면 숫자 지표가 하루 평균이 되고 기간·막대마다 목표 대비, 없으면 합계 그대로', () => {
  const checks = new Map([['2026-10-05', {num: 12000}], ['2026-10-06', {num: 8000}]]);
  const walk = T('check', {fields: {number_unit: '보', goal: {num: 10000}}});
  const s = cardStats(walk, 'num', {checks, done: new Set(checks.keys())}, TODAY);
  assert.equal(s.goal, 10000);
  assert.equal(s.periods[0].value, 10000);
  assert.equal(s.periods[0].gap.text, '±0%');
  assert.equal(s.bars.at(-1).gap.text, '−20%');
  assert.equal(s.bars.at(-2).gap.text, '+20%');
  assert.equal(goalOf(walk, 'num'), 10000);
  const none = cardStats(T('check', {fields: {number_unit: '보'}}), 'num', {checks, done: new Set(checks.keys())}, TODAY);
  assert.equal(none.goal, null);
  assert.equal(none.metric.agg, 'sum');
  assert.equal(none.periods[0].value, 20000);
});
