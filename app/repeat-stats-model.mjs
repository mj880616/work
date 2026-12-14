// HABITCARD(요청 4314): 습관 카드의 숫자 통계 계산 한 곳(순수 함수, DOM·서버·저장 없음).
// 습관마다 '볼 숫자'(metric) 목록 → 이번 주·지난주·30일 값 + 최근 14일 막대 + 목표 대비 %.
// 입력은 화면이 이미 읽어 둔 서버 기록뿐이다: 했음 줄(done: Set<day>, checks: Map<day,{num,minutes}>)과 기록 줄(entries).
// 날짜는 서울 날짜 글자 'YYYY-MM-DD', 주는 월요일 시작(repeat-model.mjs). 새 모양(걷기 등)은 metricsOf·goalOf에 한 칸만 더하면 같은 카드에 들어간다.
import {addDays, weekStartOf, mealGoalOf, checkGoalOf} from './repeat-model.mjs';

export const BAR_DAYS = 14;
const num = v => (Number.isFinite(Number(v)) ? Number(v) : 0);
const r1 = v => Math.round(v * 10) / 10;
const fmtInt = v => Math.round(v).toLocaleString('ko-KR');

// 값 하나를 글자로(단위 포함). 값이 null이면 '–'.
const FMT = {
  int: (v, u) => `${fmtInt(v)}${u}`,
  one: (v, u) => `${r1(v).toLocaleString('ko-KR', {maximumFractionDigits: 1})}${u}`,
  km: v => `${(Math.round(v / 10) / 100).toLocaleString('ko-KR', {maximumFractionDigits: 2})}km`,
  min: v => { const m = Math.round(v / 60); return m >= 60 ? `${Math.floor(m / 60)}시간${m % 60 ? ` ${m % 60}분` : ''}` : `${m}분`; },
};
export const fmtMetric = (metric, v) => (v == null ? '–' : FMT[metric.fmt](v, metric.unit || ''));

// agg: 'sum' 합 · 'avg' 기록한 날 하루 평균 · 'max' 가장 큰 날 값.
// day: (ctx, day) → 그날 값(기록 없으면 null). ctx = {track, done, checks, entriesByDay}.
const entriesOn = (ctx, day) => ctx.entriesByDay.get(day) || [];
const sumItems = (list, key) => list.reduce((a, e) => a + (e.data?.items || []).reduce((b, it) => b + num(it[key]), 0), 0);
const sumEntries = (key, pick) => (ctx, day) => { const l = entriesOn(ctx, day); return l.length ? l.reduce((a, e) => a + pick(e.data, key), 0) : null; };
const mealDay = key => (ctx, day) => { const l = entriesOn(ctx, day); return l.length ? sumItems(l, key) : null; };
const doneDay = (ctx, day) => (ctx.done.has(day) ? 1 : null);
const DAYS = {id: 'days', name: '한 날', agg: 'sum', fmt: 'int', unit: '일', day: doneDay};
const setsOf = d => (Array.isArray(d?.sets) ? d.sets : []);

// swimOnly: 거리·시간 습관에 수영 기록만 있으면 거리를 m로 보인다(그 밖에는 km).
export function metricsOf(track, {swimOnly = false} = {}) {
  switch (track?.shape) {
    case 'sets': return [
      {id: 'volume', name: '볼륨', agg: 'sum', fmt: 'int', unit: 'kg', day: sumEntries('', d => setsOf(d).reduce((b, s) => b + num(s.kg) * num(s.reps), 0))},
      {id: 'sets', name: '세트', agg: 'sum', fmt: 'int', unit: '세트', day: sumEntries('', d => setsOf(d).length)},
      {id: 'maxKg', name: '최고 무게', agg: 'max', fmt: 'one', unit: 'kg', day: (c, d) => { const l = entriesOn(c, d); return l.length ? Math.max(0, ...l.flatMap(e => setsOf(e.data).map(s => num(s.kg)))) : null; }},
      {...DAYS, name: '운동한 날'},
    ];
    case 'distance': return [
      {id: 'meters', name: '거리', agg: 'sum', fmt: swimOnly ? 'int' : 'km', unit: swimOnly ? 'm' : '', day: sumEntries('meters', (d, k) => num(d?.[k]))},
      {id: 'seconds', name: '시간', agg: 'sum', fmt: 'min', unit: '', day: sumEntries('seconds', (d, k) => num(d?.[k]))},
      {id: 'count', name: '횟수', agg: 'sum', fmt: 'int', unit: '번', day: (c, d) => entriesOn(c, d).length || null},
    ];
    case 'meal': return [
      {id: 'kcal', name: '열량', agg: 'avg', fmt: 'int', unit: 'kcal', day: mealDay('kcal')},
      {id: 'carb_g', name: '탄수화물', agg: 'avg', fmt: 'one', unit: 'g', day: mealDay('carb_g')},
      {id: 'protein_g', name: '단백질', agg: 'avg', fmt: 'one', unit: 'g', day: mealDay('protein_g')},
      {id: 'fat_g', name: '지방', agg: 'avg', fmt: 'one', unit: 'g', day: mealDay('fat_g')},
    ];
    case 'drink': return [
      {id: 'n', name: '잔 수', agg: 'sum', fmt: 'one', unit: '잔', day: (c, d) => { const l = entriesOn(c, d); return l.length ? sumItems(l, 'n') : null; }},
      {...DAYS, name: '마신 날'},
    ];
    default: {
      const f = track?.fields || {}, out = [{...DAYS}];
      if ('number_unit' in f) {
        const unit = typeof f.number_unit === 'string' ? f.number_unit : '';
        out.push({id: 'num', name: unit || '숫자', agg: checkGoalOf(track) ? 'avg' : 'sum', // 목표가 있으면 '하루 평균'(목표는 하루 기준, 합계엔 목표 대비를 만들지 않는다)
           fmt: unit === '보' ? 'int' : 'one', unit, day: (c, d) => { const k = c.checks.get(d); return k && k.num != null && k.num !== '' ? num(k.num) : null; }});
      }
      if ('minutes' in f) out.push({id: 'minutes', name: '시간', agg: 'sum', fmt: 'min', unit: '', day: (c, d) => { const k = c.checks.get(d); return k && k.minutes != null ? num(k.minutes) * 60 : null; }});
      return out;
    }
  }
}
export function metricById(track, id, opts) { const list = metricsOf(track, opts); return list.find(m => m.id === id) || list[0]; }

// 숫자 목표(하루 기준). 지금은 식사(fields.goal)만 — 걷기 등 새 카드도 같은 모양({지표 id: 숫자})으로 여기 한 곳에 더한다.
export function goalOf(track, metricId) {
  if (track?.shape === 'meal') { const v = Number(mealGoalOf(track)?.[metricId]); return v > 0 ? v : null; }
  if (track?.shape === 'check' && metricId === 'num') return checkGoalOf(track); // 요청 4424: 걸음 수 같은 숫자 칸의 하루 목표
  return null;
}

// 목표 대비(요청 4314 결정): 넘김/못 넘김이 아니라 목표 대비 얼마나 넘었는지·부족한지(%). 9,900보와 3,000보를 같게 치지 않는다.
// pct = 값/목표 %, gap = pct - 100(음수 = 부족), text = '+12%' · '−7%' · '±0%'.
export function goalGap(value, goal) {
  if (value == null || !(goal > 0)) return null;
  const pct = Math.round((value / goal) * 100), gap = pct - 100;
  return {pct, gap, over: gap > 0, text: gap > 0 ? `+${gap}%` : gap < 0 ? `−${-gap}%` : '±0%'};
}

// 기간: 이번 주(월~오늘) · 지난주(월~일) · 최근 30일(오늘 포함).
export function periodsOf(today) {
  const ws = weekStartOf(today);
  return [
    {id: 'this', name: '이번 주', from: ws, to: today},
    {id: 'last', name: '지난주', from: addDays(ws, -7), to: addDays(ws, -1)},
    {id: 'd30', name: '30일', from: addDays(today, -29), to: today},
  ];
}

export function buildCtx(track, {done, checks, entries} = {}) {
  const entriesByDay = new Map();
  for (const e of entries || []) {
    if (e.track_id !== track.id) continue;
    if (!entriesByDay.has(e.day)) entriesByDay.set(e.day, []);
    entriesByDay.get(e.day).push(e);
  }
  return {track, done: done || new Set(), checks: checks || new Map(), entriesByDay};
}

// 한 기간의 값: 기록 있는 날만 모아 합·평균·최댓값. 기록이 하나도 없으면 null(0과 구분 — 빈 날을 0으로 평균 내지 않는다).
export function periodValue(metric, ctx, from, to) {
  const vals = [];
  for (let d = from; d <= to; d = addDays(d, 1)) { const v = metric.day(ctx, d); if (v != null) vals.push(v); }
  if (!vals.length) return null;
  const sum = vals.reduce((a, b) => a + b, 0);
  return metric.agg === 'avg' ? sum / vals.length : metric.agg === 'max' ? Math.max(...vals) : sum;
}

// 카드 하나의 숫자: 기간마다 {id, name, value, text, gap(목표 있을 때)} + 최근 14일 막대.
// 목표는 하루 기준이라 '하루 평균'(avg) 지표에만 대비를 낸다(합계 지표는 목표 대비를 만들지 않는다).
export function cardStats(track, metricId, data, today) {
  const swimOnly = track?.shape === 'distance' && (data?.entries || []).filter(e => e.track_id === track.id).every(e => e.data?.sport === 'swim')
    && (data?.entries || []).some(e => e.track_id === track.id);
  const metric = metricById(track, metricId, {swimOnly}), ctx = buildCtx(track, data), goal = metric.agg === 'avg' ? goalOf(track, metric.id) : null;
  const periods = periodsOf(today).map(p => {
    const value = periodValue(metric, ctx, p.from, p.to);
    return {id: p.id, name: p.name, value, text: fmtMetric(metric, value), gap: goalGap(value, goal)};
  });
  const days = Array.from({length: BAR_DAYS}, (_, i) => addDays(today, i - (BAR_DAYS - 1)));
  const raw = days.map(d => ({day: d, value: metric.day(ctx, d)}));
  const top = Math.max(0, goal || 0, ...raw.map(b => b.value ?? 0));
  const bars = raw.map(b => ({day: b.day, value: b.value, today: b.day === today, h: top > 0 && b.value != null ? Math.max(4, Math.round((b.value / top) * 100)) : 0, gap: goalGap(b.value, goal)}));
  return {metric, metrics: metricsOf(track, {swimOnly}), periods, bars, goal, goalH: goal && top > 0 ? Math.round((goal / top) * 100) : null,
    empty: raw.every(b => b.value == null) && periods.every(p => p.value == null)};
}
