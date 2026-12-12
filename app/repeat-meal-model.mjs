// HAB-식사음주(요청 4184, 설계 docs/design/repeat-tracks.md 2-2·5-3·5-4·12·13절): 식사·음주 숫자·글자 계산 한 곳(순수 함수, DOM·서버 없음).
// 기록 줄 data 모양은 서버 검사 private.app_repeat_data_ok(migration 20261212110000)와 같다:
//   meal  = {slot:'breakfast'|'lunch'|'dinner'|'snack', items:[{name 1~40, amount? ≤20, kcal? 0~5000, carb_g?·protein_g?·fat_g? 0~1000, ref? 1~30}]} 15줄까지
//   drink = {items:[{type:'beer'|'soju'|'wine'|'makgeolli'|'other', unit:'glass'|'bottle'|'can', n 0.5~50(0.5 단위)}]} 1~6줄
// 숫자는 화면이 기록 줄에서 계산한다(합계·주간). 목표·연속·경고는 두지 않는다(음주는 합계만).
import {addDays, weekStartOf} from './repeat-model.mjs';

export const SLOTS = Object.freeze([
  Object.freeze({id: 'breakfast', name: '아침'}), Object.freeze({id: 'lunch', name: '점심'}),
  Object.freeze({id: 'dinner', name: '저녁'}), Object.freeze({id: 'snack', name: '간식'}),
]);
export const AMOUNTS = Object.freeze(['½인분', '1인분', '1½인분', '2인분']);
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
// 양을 바꾸면 숫자도 같은 비율로(둘 다 'n인분'일 때만). 아니면 양 글자만 바꾼다.
export function scaleItem(item, amount) {
  const a = servings(item.amount || '1인분'), b = servings(amount);
  const out = {...item, amount};
  if (!a || !b) return out;
  const k = b / a;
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
// 최근 먹은 음식(그날 앞 기록에서, 최근 순, 이름 하나에 한 번) — 누르면 그때 숫자 그대로 한 줄.
export function recentFoods(entries, beforeDay, n = RECENT_FOODS) {
  const out = [], seen = new Set();
  for (const e of [...entries].filter(x => x.day < beforeDay).sort((a, b) => (b.day + (b.created_at || '')).localeCompare(a.day + (a.created_at || '')))) {
    for (const it of [...(e.data?.items || [])].reverse()) {
      const key = foodName(it.name).toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key); out.push(it);
      if (out.length >= n) return out;
    }
  }
  return out;
}
// 이번 주 식사: 기록한 날 수와 하루 평균 kcal.
export function weekMeal(entries, today) {
  const from = weekStartOf(today), to = addDays(from, 6), days = new Map();
  for (const e of entries) if (e.day >= from && e.day <= to) days.set(e.day, (days.get(e.day) || 0) + mealTotals([e]).kcal);
  const total = [...days.values()].reduce((a, b) => a + b, 0);
  return {days: days.size, avg: days.size ? Math.round(total / days.size) : 0};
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
