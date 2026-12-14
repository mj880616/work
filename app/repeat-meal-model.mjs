// HAB-식사음주(요청 4184, 설계 docs/design/repeat-tracks.md 2-2·5-3·5-4·12·13절): 식사·음주 숫자·글자 계산 한 곳(순수 함수, DOM·서버 없음).
// 기록 줄 data 모양은 서버 검사 private.app_repeat_data_ok(migration 20261212110000)와 같다:
//   meal  = {slot:'breakfast'|'lunch'|'dinner'|'snack', items:[{name 1~40, amount? ≤20, kcal? 0~5000, carb_g?·protein_g?·fat_g? 0~1000, ref? 1~30}]} 15줄까지
//   drink = {items:[{type:'beer'|'soju'|'wine'|'makgeolli'|'other', unit:'glass'|'bottle'|'can', n 0.5~50(0.5 단위)}]} 1~6줄
// 숫자는 화면이 기록 줄에서 계산한다(합계·주간). 목표·연속·경고는 두지 않는다(음주는 합계만).
import {addDays, weekStartOf, MEAL_GOAL_KEYS, MEAL_GOAL_NAMES} from './repeat-model.mjs';

export const SLOTS = Object.freeze([
  Object.freeze({id: 'breakfast', name: '아침'}), Object.freeze({id: 'lunch', name: '점심'}),
  Object.freeze({id: 'dinner', name: '저녁'}), Object.freeze({id: 'snack', name: '간식'}),
]);
export const AMOUNTS = Object.freeze(['½인분', '1인분', '1½인분', '2인분']);
export const MEAL_PHOTOS_MAX = 4; // 한 번에 보낼 사진 장수(서버 meal-photo.ts MEAL_IMAGES_MAX와 같다)
export const MEAL_ITEMS_MAX = 15, FOOD_NAME_MAX = 40, AMOUNT_MAX = 20, RECENT_FOODS = 6;
export const DRINK_TYPES = Object.freeze([
  Object.freeze({id: 'beer', name: '맥주'}), Object.freeze({id: 'soju', name: '소주'}), Object.freeze({id: 'wine', name: '와인'}),
  Object.freeze({id: 'makgeolli', name: '막걸리'}), Object.freeze({id: 'other', name: '기타'}),
]);
export const DRINK_UNITS = Object.freeze([Object.freeze({id: 'glass', name: '잔'}), Object.freeze({id: 'bottle', name: '병'}), Object.freeze({id: 'can', name: '캔'})]);
export const DRINK_ITEMS_MAX = 6, DRINK_N_MAX = 50;

// 끼니는 지금 시각으로 미리 고른다: 11시 전 아침 · 16시 전 점심 · 21시 전 저녁 · 그 밖 간식.
export const slotByHour = h => (h < 4 ? 'snack' : h < 11 ? 'breakfast' : h < 16 ? 'lunch' : h < 21 ? 'dinner' : 'snack');
export const slotName = id => SLOTS.find(s => s.id === id)?.name || '';

const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const r1 = n => Math.round(n * 10) / 10;
export const fmtInt = n => Math.round(Number(n) || 0).toLocaleString('ko-KR');
export const fmtG = n => (Math.round((Number(n) || 0) * 10) / 10).toLocaleString('ko-KR', {maximumFractionDigits: 1});

// 음식 이름: 제어 문자 빼고 빈칸 맞춤, 40자.
export const foodName = v => [...String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim()].slice(0, FOOD_NAME_MAX).join('');

// '½인분'·'1인분'·'1½인분'·'1.5인분'·'2인분' → 몇 배. 그 밖은 null(서버 meal-photo.ts servings와 같은 규칙).
export function servings(amount) {
  const m = /^(\d+(?:\.\d+)?)?\s*(½)?\s*인분$/.exec(String(amount ?? '').trim());
  if (!m || (!m[1] && !m[2])) return null;
  const n = (m[1] ? Number(m[1]) : 0) + (m[2] ? 0.5 : 0);
  return n > 0 && n <= 10 ? n : null;
}
// 양 글자 '숫자 + 단위'(1병·½병·1½조각·2인분·200g) → {n, unit}. 숫자·단위가 없으면 null. 단위는 글자만(숫자·빈칸 없이 1~8자).
export function parseAmount(amount) {
  const m = /^(\d+(?:\.\d+)?)?\s*(½)?\s*([^\d½\s.,][^\d½\s]{0,7})$/.exec(String(amount ?? '').trim());
  if (!m || (!m[1] && !m[2])) return null;
  const n = (m[1] ? Number(m[1]) : 0) + (m[2] ? 0.5 : 0);
  return n > 0 && n <= AMOUNT_N_MAX ? {n, unit: m[3]} : null;
}
export const AMOUNT_N_MAX = 5000; // 넣을 수 있는 숫자(g·ml 같은 큰 단위까지). 직접 넣기 칸의 상한은 화면이 단위별로 따로 둔다
// 숫자 → 양 글자의 숫자 부분: 0.5 단위는 ½로(1½), 그 밖 소수는 한 자리.
export const fmtAmountN = n => (n * 2 === Math.round(n * 2) ? fmtCount(n) : String(Math.round(n * 10) / 10));
export const amountText = (n, unit) => `${fmtAmountN(n)}${unit}`;
// 단위별로 고르는 값(요청 issue 4344): 병·캔·잔은 ½~4, 조각·개 같은 셈 단위는 1~4, 인분·그릇 같은 접시 단위는 ½~2. 모르는 단위는 작은 수(≤10)일 때만 ½~2.
const STEPS_DRINK = [0.5, 1, 1.5, 2, 3, 4], STEPS_PIECE = [1, 2, 3, 4], STEPS_PLATE = [0.5, 1, 1.5, 2];
const UNIT_STEPS = new Map([
  ...['병', '캔', '잔', '컵'].map(u => [u, STEPS_DRINK]),
  ...['조각', '개', '알', '장', '줄', '마리', '봉지', '토막'].map(u => [u, STEPS_PIECE]),
  ...['인분', '그릇', '공기', '접시', '판', '대접'].map(u => [u, STEPS_PLATE]),
]);
// 그 줄의 양 고르기 목록(글자들): 그 줄의 단위로 만들고, 지금 값이 목록에 없으면 알맞은 자리에 끼워 넣는다.
// 단위를 알 수 없는 글자('큰 거')는 지금 값 + 인분 목록. 'g'처럼 큰 수는 지금 값만.
export function amountOptions(amount) {
  const cur = String(amount || '1인분').trim() || '1인분', p = parseAmount(cur);
  if (!p) return [...new Set([cur, ...AMOUNTS])];
  const steps = UNIT_STEPS.get(p.unit) || (p.n <= 10 ? STEPS_PLATE : []);
  const ns = [...new Set([...steps, p.n])].sort((a, b) => a - b);
  const out = ns.map(n => (n === p.n ? cur : amountText(n, p.unit)));
  return [...new Set(out)];
}
// 양을 바꾸면 숫자도 같은 비율로(같은 단위일 때만 — 1병 → 2병, 1인분 → 2인분). 단위가 다르거나 모르면 양 글자만 바꾼다.
export function scaleItem(item, amount) {
  const a = parseAmount(item.amount || '1인분'), b = parseAmount(amount);
  const out = {...item, amount};
  if (!a || !b || a.unit !== b.unit) return out;
  const k = b.n / a.n;
  for (const key of ['kcal', 'carb_g', 'protein_g', 'fat_g']) if (typeof item[key] === 'number') out[key] = key === 'kcal' ? Math.min(5000, Math.round(item[key] * k)) : Math.min(1000, r1(item[key] * k));
  return out;
}
// 참고 표 한 줄 + 양 → 기록 줄 한 칸(숫자는 그때 값을 복사, ref는 식품코드만).
export function itemFromRef(ref, amount = '1인분') {
  const sv = servings(amount) || 1, grams = (Number(ref.serving_g) || Number(ref.base_g) || 100) * sv, k = grams / (Number(ref.base_g) || 100);
  return {name: foodName(ref.name), amount, kcal: Math.min(5000, Math.round(num(+ref.kcal) * k)), carb_g: Math.min(1000, r1(num(+ref.carb_g) * k)),
    protein_g: Math.min(1000, r1(num(+ref.protein_g) * k)), fat_g: Math.min(1000, r1(num(+ref.fat_g) * k)), ref: String(ref.code)};
}
// 서버 AI 답(이미 서버가 검사함)을 한 번 더 기록 줄 모양으로 거른다 — 맞지 않는 줄은 버림.
export function cleanItems(items) {
  const ok = (v, hi) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= hi;
  return (Array.isArray(items) ? items : []).slice(0, MEAL_ITEMS_MAX).map(it => {
    const name = foodName(it?.name), amount = typeof it?.amount === 'string' ? [...it.amount.trim()].slice(0, AMOUNT_MAX).join('') : '';
    if (!name || !ok(it?.kcal, 5000) || !ok(it?.carb_g, 1000) || !ok(it?.protein_g, 1000) || !ok(it?.fat_g, 1000)) return null;
    const out = {name, amount: amount || '1인분', kcal: Math.round(it.kcal), carb_g: r1(it.carb_g), protein_g: r1(it.protein_g), fat_g: r1(it.fat_g)};
    if (typeof it.ref === 'string' && /^[A-Za-z0-9_-]{1,30}$/.test(it.ref)) out.ref = it.ref;
    return out;
  }).filter(Boolean);
}
// 같은 음식 이름(빈칸·대소문자 무시)이 겹치면 첫 줄만(사진 여러 장에서 같은 음식이 여러 번 나온 경우 — 서버도 같은 규칙으로 한 번 거른다).
export function dedupeItems(items) {
  const seen = new Set();
  return (items || []).filter(it => { const k = foodName(it.name).replace(/\s+/g, '').toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
}
// 끼니 하나(그날 그 끼니 줄들) 합계 글자: '점심 600kcal · 탄 …'. 줄이 없으면 0.
export const slotTotalText = (slot, entries) => `${slotName(slot)} ${totalText(mealTotals(entries.filter(e => e?.data?.slot === slot)))}`;
// 칸 하나 고치기: 숫자 칸은 범위 안 숫자(빈칸 = 0), 이름은 1~40자(비우면 그대로 둠).
export function editItem(item, key, raw) {
  if (key === 'name') { const n = foodName(raw); return n ? {...item, name: n} : item; }
  if (key === 'amount') return scaleItem(item, [...String(raw ?? '').trim()].slice(0, AMOUNT_MAX).join('') || '1인분');
  const hi = key === 'kcal' ? 5000 : 1000, v = Number(String(raw ?? '').replace(',', '.'));
  const val = !String(raw ?? '').trim() ? 0 : Number.isFinite(v) ? Math.min(hi, Math.max(0, key === 'kcal' ? Math.round(v) : r1(v))) : item[key] ?? 0;
  return {...item, [key]: val};
}

// 하루(또는 줄 묶음) 합계.
export function mealTotals(entries) {
  const t = {kcal: 0, carb_g: 0, protein_g: 0, fat_g: 0};
  for (const e of entries) for (const it of e?.data?.items || []) for (const k of Object.keys(t)) t[k] += num(it[k]);
  return t;
}
export const totalText = t => `${fmtInt(t.kcal)}kcal · 탄 ${fmtG(t.carb_g)} · 단 ${fmtG(t.protein_g)} · 지 ${fmtG(t.fat_g)}g`;
export const itemMacroText = it => `탄 ${fmtG(it.carb_g)} · 단 ${fmtG(it.protein_g)} · 지 ${fmtG(it.fat_g)}g`;
// 최근 먹은 음식(그날과 그 앞 기록에서, 새것부터, 이름 하나에 한 번) — 누르면 그때 숫자 그대로 한 줄.
// 오늘 다른 끼니에 넣은 것도 뜬다(요청 4424). 지금 고른 끼니(slot)에 이미 있는 음식은 뺀다. 그날 뒤 기록은 보지 않는다.
export function recentFoods(entries, day, slot = null, n = RECENT_FOODS) {
  const out = [], seen = new Set();
  if (slot) for (const e of entries) if (e.day === day && e.data?.slot === slot) for (const it of e.data?.items || []) seen.add(foodName(it.name).toLowerCase());
  for (const e of [...entries].filter(x => x.day <= day).sort((a, b) => (b.day + (b.created_at || '')).localeCompare(a.day + (a.created_at || '')))) {
    for (const it of [...(e.data?.items || [])].reverse()) {
      const key = foodName(it.name).toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key); out.push(it);
      if (out.length >= n) return out;
    }
  }
  return out;
}
// ---- MEALPHOTO(요청 4344) 하루 목표 대비: 홈 칸 '오늘' 줄·시트 주간 줄이 함께 쓰는 계산 한 곳. 성과 = 목표 대비 %(4314 결정). ----
// goal = repeat-model.mjs mealGoalOf(track)(없으면 null). 칸마다 {key, name, cur, goal(없으면 null), pct(목표 대비 %, 없으면 null), over(넘김)}.
export function goalProgress(totals, goal) {
  return MEAL_GOAL_KEYS.map(key => {
    const cur = num(totals?.[key]), g = Number(goal?.[key]) > 0 ? Number(goal[key]) : null;
    return {key, name: MEAL_GOAL_NAMES[key], cur, goal: g, pct: g ? Math.round((cur / g) * 100) : null, over: !!g && cur > g};
  });
}
export const hasGoal = goal => !!goal && MEAL_GOAL_KEYS.some(k => Number(goal[k]) > 0);
// 칸 하나 글자: 'kcal 1,799 / 2,000'(목표 있음) · 'kcal 1,799'(없음) · '탄 199/250' · '탄 199g'.
export function goalPartText(p) {
  if (p.key === 'kcal') return p.goal ? `kcal ${fmtInt(p.cur)} / ${fmtInt(p.goal)}` : `kcal ${fmtInt(p.cur)}`;
  return p.goal ? `${p.name} ${fmtG(p.cur)}/${fmtG(p.goal)}` : `${p.name} ${fmtG(p.cur)}g`;
}
// '오늘' 줄 글자: 목표가 없으면 지금 모양 그대로('오늘 1,850kcal · 탄 … g'), 있으면 'kcal 1,799 / 2,000 · 탄 199/250 · …'.
export function dayGoalText(totals, goal) {
  if (!hasGoal(goal)) return `오늘 ${totalText(totals)}`;
  return `오늘 ${goalProgress(totals, goal).map(goalPartText).join(' · ')}`;
}
// 막대 폭(%) — 0~100으로 자른다(넘으면 가득 + 넘김 표시).
export const goalBar = pct => Math.max(0, Math.min(100, Number(pct) || 0));

// ---- MEALPHOTO 사진 가리키기: 기록 줄 photo 칸(서버 검사 private.app_repeat_photo_ok와 같은 모양) ----
// 'ph' = 폰 사진첩 번호(폰 앱에서만 그림), 'att' = 하루 기록 첨부 '<노트 id>:<파일 id>', 'gd' = 내 사진 목록 사진(이번 화면은 그리지 않음).
export const MEAL_PHOTO_REFS_MAX = 4;
const PHONE_ID = /^\d{1,18}$/, REF_ID = /^[^\s\u0000-\u001f\u007f]{1,300}$/;
export function photoRefs(photo) {
  const list = Array.isArray(photo) ? photo : photo && typeof photo === 'object' ? [photo] : [];
  return list.filter(r => r && typeof r === 'object' && typeof r.id === 'string'
    && ((r.src === 'ph' && PHONE_ID.test(r.id)) || ((r.src === 'att' || r.src === 'gd') && REF_ID.test(r.id)))).slice(0, MEAL_PHOTO_REFS_MAX).map(r => ({src: r.src, id: r.id}));
}
// 하루 기록 첨부 열쇠 나누기: '<노트 id>:<파일 id>' → {note, file} (틀리면 null).
export function attRef(id) {
  const m = /^([0-9a-f-]{36}):([A-Za-z0-9_-]{1,255})$/i.exec(String(id || ''));
  return m ? {note: m[1], file: m[2]} : null;
}
export const attId = (noteId, fileId) => `${noteId}:${fileId}`;
// 저장할 값: 고른 순서대로(빈 칸 빼고) 1~4개, 없으면 null.
export function photoValue(refs) {
  const list = photoRefs(refs);
  return list.length ? list : null;
}

// MEALFIX4: 사진 한 장 빼기 — i번째 가리키기만 지운 새 값(다 빠지면 null). 폰 원본·하루 기록 첨부 파일은 건드리지 않는다(번호만 지움).
export function photoWithout(photo, i) {
  return photoValue(photoRefs(photo).filter((_, k) => k !== i));
}

// 이번 주 식사: 기록한 날 수와 하루 평균 kcal.
export function weekMeal(entries, today) {
  const from = weekStartOf(today), to = addDays(from, 6), days = new Map();
  for (const e of entries) if (e.day >= from && e.day <= to) days.set(e.day, (days.get(e.day) || 0) + mealTotals([e]).kcal);
  const total = [...days.values()].reduce((a, b) => a + b, 0);
  return {days: days.size, avg: days.size ? Math.round(total / days.size) : 0};
}
// 시트 주간 줄: '이번 주 3일 기록 · 하루 평균 1,850kcal'(+ kcal 목표가 있으면 ' · 목표 대비 93%'). 계산은 goalProgress 한 곳.
export function weekMealText(w, goal) {
  if (!w.days) return '이번 주 없음';
  const base = `이번 주 ${w.days}일 기록 · 하루 평균 ${fmtInt(w.avg)}kcal`;
  const k = goalProgress({kcal: w.avg}, goal)[0];
  return k.goal ? `${base} · 목표 대비 ${k.pct}%` : base;
}

// ---- 음주 ----
export const fmtCount = n => { const w = Math.floor(n), h = n - w >= 0.5; return w ? `${w}${h ? '½' : ''}` : h ? '½' : '0'; };
export const drinkTypeName = id => DRINK_TYPES.find(t => t.id === id)?.name || '기타';
export const drinkUnitName = id => DRINK_UNITS.find(u => u.id === id)?.name || '잔';
export const drinkItemText = it => `${drinkTypeName(it.type)} ${fmtCount(it.n)}${drinkUnitName(it.unit)}`;
export const drinkText = items => (items || []).map(drinkItemText).join(' · ');
// 지난번 종류·단위: 가장 최근 줄의 마지막으로 더한 칸. 기록이 없으면 null(처음 한 번은 종류 칩을 연다).
export function lastDrink(entries) {
  const e = [...entries].filter(x => x.data?.items?.length).sort((a, b) => ((b.updated_at || b.created_at || '') + b.day).localeCompare((a.updated_at || a.created_at || '') + a.day))[0];
  const it = e?.data?.items?.at(-1);
  return it ? {type: it.type, unit: it.unit} : null;
}
// 그 종류의 지난번 단위(없으면 소주 = 병, 그 밖 = 잔).
export function unitFor(entries, type) {
  for (const e of [...entries].sort((a, b) => (b.day + (b.created_at || '')).localeCompare(a.day + (a.created_at || '')))) {
    const it = [...(e.data?.items || [])].reverse().find(x => x.type === type);
    if (it) return it.unit;
  }
  return type === 'soju' ? 'bottle' : 'glass';
}
// n잔 더하기(같은 종류·단위 줄에 합침, 맨 뒤로 옮겨 '지난번'이 되게). 줄이 6개 넘거나 50 넘으면 그대로(null).
export function drinkAdd(items, type, unit, n = 1) {
  const list = (items || []).map(x => ({...x})), i = list.findIndex(x => x.type === type && x.unit === unit);
  if (i >= 0) {
    const cur = list.splice(i, 1)[0], next = cur.n + n;
    if (next > DRINK_N_MAX) return null;
    if (next < 0.5) return list;
    return [...list, {...cur, n: next}];
  }
  if (n < 0.5) return list;
  if (list.length >= DRINK_ITEMS_MAX) return null;
  return [...list, {type, unit, n}];
}
// i번째 줄의 단위를 바꾼다(요청 issue 4344): 같은 종류·단위 줄이 이미 있으면 합치고(맨 뒤로 옮겨 '지난번'이 되게), 합이 50을 넘으면 null.
export function drinkRetag(items, i, unit) {
  const list = (items || []).map(x => ({...x})), cur = list[i];
  if (!cur || cur.unit === unit) return list;
  const j = list.findIndex((x, k) => k !== i && x.type === cur.type && x.unit === unit);
  if (j < 0) { list[i] = {...cur, unit}; return [...list.slice(0, i), ...list.slice(i + 1), list[i]]; }
  const n = list[j].n + cur.n;
  if (n > DRINK_N_MAX) return null;
  return [...list.filter((_, k) => k !== i && k !== j), {...list[j], n}];
}
// 잔 → 병 → 캔 → 잔.
export const nextDrinkUnit = id => DRINK_UNITS[(DRINK_UNITS.findIndex(u => u.id === id) + 1) % DRINK_UNITS.length].id;
// 이번 주 음주: 종류·단위별 합 + 마신 날 수.
export function weekDrink(entries, today) {
  const from = weekStartOf(today), to = addDays(from, 6), days = new Set(), sum = new Map();
  for (const e of entries) if (e.day >= from && e.day <= to && e.data?.items?.length) {
    days.add(e.day);
    for (const it of e.data.items) { const k = it.type + '/' + it.unit; sum.set(k, {type: it.type, unit: it.unit, n: (sum.get(k)?.n || 0) + it.n}); }
  }
  const items = DRINK_TYPES.flatMap(t => DRINK_UNITS.map(u => sum.get(t.id + '/' + u.id)).filter(Boolean));
  return {days: days.size, items};
}
export const weekDrinkText = w => (w.days ? `이번 주 ${drinkText(w.items)} · ${w.days}일` : '이번 주 없음');
// 그날 칩 글자: 식사 '1,850kcal', 음주 '맥주 2잔'(종류 하나일 때) · '3잔'(여럿).
export function chipExtraMd(shape, dayEntries) {
  if (!dayEntries.length) return '';
  if (shape === 'meal') { const t = mealTotals(dayEntries); return t.kcal ? `${fmtInt(t.kcal)}kcal` : ''; }
  if (shape === 'drink') {
    const items = dayEntries.flatMap(e => e.data?.items || []);
    if (!items.length) return '';
    const sum = new Map();
    for (const it of items) { const k = it.type + '/' + it.unit; sum.set(k, {...it, n: (sum.get(k)?.n || 0) + it.n}); }
    const last = items.at(-1), main = sum.get(last.type + '/' + last.unit);
    return drinkItemText(main) + (sum.size > 1 ? ' 외' : '');
  }
  return '';
}
