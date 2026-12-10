// BOARD-사진붙이기 ①(요청 #3673, 사용자 2026-12-11 결정 '추천대로' — 시안 docs/design/approved/board-photo-stack-crop.html ①A):
// 보드 사진 카드 위아래 붙이기(묶음) 계산(화면 없음, 시험 가능). 그리는 곳·저장 길은 note-board.js 한 곳(카드 자리 저장 onMove).
// - 사진 카드를 끌어 다른 사진 카드의 위·아래 가장자리(그 카드 높이의 STACK_EDGE = 1/4)에 놓으면 그 위·아래에 같은 폭으로 붙어 한 묶음이 된다.
//   가운데에 놓으면 지금처럼 자리 바꾸기(B18, note-board-swap-model.mjs). 좌우로 붙이기는 하지 않는다(사용자 결정 ④).
// - 저장 모양: 카드 자리 값(노트 metadata.boards[보드], note-board-model.mjs placeShape)에 묶음 표시 stack = 's' + 영문 소문자·숫자 6~12자.
//   같은 보드에서 stack이 같은 사진 카드 2장 이상 = 한 묶음. 묶음 안 순서는 위(y)에서 아래로. 1장만 남은 표시는 묶음이 아니다(그냥 카드).
//   새 표·새 칸·새 권한 없음(노트 metadata는 owner RLS 그대로, DB 검사는 object인지뿐). 기기 저장 없음.
// - 묶음은 같은 폭(붙는 대상 카드의 폭)이고 높이는 각 사진 비율대로, 빈틈 없이 위에서 아래로 쌓는다.
// - 묶음 안 사진을 끌면 묶음째 옮긴다. 이미 고른 사진(한 번 눌러 막대가 뜬 사진)을 다시 끌면 그 한 장만 묶음에서 빠진다(남은 묶음은 빈틈을 메움).
//   막대 [묶음에서 빼기]도 같은 계산(pullPlan)으로 묶음 오른쪽 옆에 놓는다.
import { clampCoord } from './note-board-coord.mjs';
import { CARD_W, CARD_H, CARD_W_MIN, CARD_W_MAX, CARD_H_MIN, CARD_H_MAX } from './note-board-model.mjs';

export const STACK_RE = /^s[0-9a-z]{6,12}$/;
export const STACK_EDGE = 0.25; // 가장자리 = 붙는 카드 높이의 1/4
export const PULL_GAP = 24; // [묶음에서 빼기]로 뺀 사진을 묶음 오른쪽 옆으로 띄우는 틈(판 px)

export const stackIdOk = v => typeof v === 'string' && STACK_RE.test(v);
const sizeOf = p => ({w:Number.isInteger(p?.w) ? p.w : CARD_W, h:Number.isInteger(p?.h) ? p.h : CARD_H});
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(v)));

// 새 묶음 표시(지금 보드에 쓰는 것과 겹치지 않게). random은 시험에서 바꿔 넣는다.
export function newStackId(places, random = Math.random) {
  const used = new Set([...(places?.values?.() || [])].map(p => p?.stack).filter(Boolean));
  for (let i = 0; i < 50; i++) {
    let id = 's';
    while (id.length < 9) id += Math.floor(random() * 36).toString(36);
    if (stackIdOk(id) && !used.has(id)) return id;
  }
  throw new Error('사진을 붙이지 못했어요. 다시 시도해 주세요.');
}

// id가 든 묶음의 카드 id들(위에서 아래로). 묶음이 아니면(표시 없음·1장뿐) [id]. isPhoto(id) = 사진 카드인가(사진 아닌 카드는 묶음에 넣지 않는다).
export function stackIdsOf(places, id, isPhoto = () => true) {
  const p = places.get(id);
  if (!p || !stackIdOk(p.stack) || !isPhoto(id)) return [id];
  const ids = [...places].filter(([k, q]) => q?.stack === p.stack && isPhoto(k)).map(([k]) => k);
  if (ids.length < 2) return [id];
  return ids.sort((a, b) => places.get(a).y - places.get(b).y || String(a).localeCompare(String(b)));
}
export const inStack = (places, id, isPhoto) => stackIdsOf(places, id, isPhoto).length > 1;

// 판 좌표 point가 카드 칸 rect의 위·아래 가장자리에 있나: 'before'(위 1/4) | 'after'(아래 1/4) | null(가운데·칸 밖).
export function stackZone(rect, point) {
  if (!rect || !point || point.x < rect.x || point.x > rect.x + rect.w || point.y < rect.y || point.y > rect.y + rect.h) return null;
  const edge = rect.h * STACK_EDGE;
  if (point.y <= rect.y + edge) return 'before';
  if (point.y >= rect.y + rect.h - edge) return 'after';
  return null;
}

// 같은 폭 w로 맞춘 높이(사진 비율 그대로, 범위 안).
export function fitHeight(p, w) {
  const s = sizeOf(p);
  return clamp(s.h * w / Math.max(1, s.w), CARD_H_MIN, CARD_H_MAX);
}
// ids(위에서 아래로)를 x·top에서 폭 w로 빈틈 없이 쌓은 자리. → Map id → {x, y, w, h}
export function packColumn(places, ids, x, top, w) {
  const out = new Map(); let y = top;
  for (const id of ids) { const h = fitHeight(places.get(id), w); out.set(id, {x:clampCoord(Math.round(x)), y:clampCoord(Math.round(y)), w, h}); y += h; }
  return out;
}

// 붙이기 계산. drag = 끄는 카드 id들(위에서 아래로 — 한 장 또는 한 묶음), target = 붙을 사진 카드, zone = 'before'|'after'.
// 돌려주는 값: {changes: Map id → 바꿀 칸 {x, y, w, h, stack}(stack null = 묶음 표시 지움), order: 새 묶음 id 순서, stack} 또는 null(붙일 수 없음).
// 붙는 카드는 제자리이고, 그 위로 붙는 카드는 위로, 아래로 붙는 카드는 아래로 쌓인다(묶음 아래쪽 카드는 그만큼 밀림). 폭 = 붙는 카드 폭.
export function stackPlan(places, drag, target, zone, {isPhoto = () => true, random = Math.random} = {}) {
  const ids = [...new Set(drag || [])];
  if (!ids.length || !places.has(target) || ids.includes(target) || (zone !== 'before' && zone !== 'after')) return null;
  if (!isPhoto(target) || ids.some(id => !places.has(id) || !isPhoto(id))) return null;
  const group = stackIdsOf(places, target, isPhoto).filter(id => !ids.includes(id));
  const at = group.indexOf(target);
  const order = zone === 'before' ? [...group.slice(0, at), ...ids, ...group.slice(at)] : [...group.slice(0, at + 1), ...ids, ...group.slice(at + 1)];
  const t = places.get(target), w = clamp(sizeOf(t).w, CARD_W_MIN, CARD_W_MAX);
  // 붙는 카드(target)의 y는 그대로: 그 위 카드들 높이만큼 위에서 시작.
  const ti = order.indexOf(target);
  const above = order.slice(0, ti).reduce((s, id) => s + fitHeight(places.get(id), w), 0);
  const packed = packColumn(places, order, t.x, t.y - above, w);
  const old = places.get(target).stack, keep = group.length > 1 && stackIdOk(old) ? old : null;
  const stack = keep || newStackId(places, random);
  const changes = new Map([...packed].map(([id, r]) => [id, {...r, stack}]));
  // 끄는 카드가 있던 다른 묶음(일부만 끌어 왔을 때)은 남은 카드끼리 빈틈을 메운다.
  for (const id of ids) {
    const from = stackIdsOf(places, id, isPhoto);
    if (from.length < 2 || from.every(k => ids.includes(k))) continue;
    for (const [k, r] of closeGap(places, from, ids)) if (!changes.has(k)) changes.set(k, r);
  }
  return {changes, order, stack};
}

// 묶음 from(위에서 아래로)에서 out을 뺀 나머지를 묶음 맨 위 자리부터 빈틈 없이(폭 그대로). 1장만 남으면 묶음 표시를 지운다.
export function closeGap(places, from, out) {
  const rest = from.filter(id => !out.includes(id)), res = new Map();
  if (!rest.length) return res;
  const top = places.get(from[0]), w = sizeOf(places.get(rest[0])).w;
  const packed = packColumn(places, rest, top.x, top.y, w);
  const lone = rest.length < 2;
  for (const [id, r] of packed) res.set(id, {...r, stack:lone ? null : places.get(id).stack});
  return res;
}

// 한 장 빼기. id = 뺄 카드, to = 뺀 카드가 갈 자리 {x, y}(없으면 묶음 오른쪽 옆, 그 카드 높이 그대로). 묶음이 아니면 null.
// 돌려주는 값: Map id → 바꿀 칸(뺀 카드는 stack null, 크기 그대로).
export function pullPlan(places, id, {to = null, isPhoto = () => true} = {}) {
  const from = stackIdsOf(places, id, isPhoto);
  if (from.length < 2) return null;
  const p = places.get(id), s = sizeOf(p), top = places.get(from[0]);
  const at = to || {x:top.x + s.w + PULL_GAP, y:p.y};
  const changes = closeGap(places, from, [id]);
  changes.set(id, {x:clampCoord(Math.round(at.x)), y:clampCoord(Math.round(at.y)), w:s.w, h:s.h, stack:null});
  return changes;
}

// 바꿀 칸을 자리 값에 입힌 새 자리(stack null = 묶음 표시 지움, crop null = 자르지 않음).
export function applyStack(place, change) {
  const next = {...place, ...change};
  if (!stackIdOk(next.stack)) delete next.stack;
  if (!next.crop) delete next.crop; // ③ crop null = 원래대로
  return next;
}
// 묶음 바깥 테두리(판 좌표 {x, y, w, h}). 묶음이 아니면 null.
export function stackFrame(places, id, isPhoto) {
  const ids = stackIdsOf(places, id, isPhoto); if (ids.length < 2) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const k of ids) { const p = places.get(k), s = sizeOf(p); x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x + s.w); y1 = Math.max(y1, p.y + s.h); }
  return {x:x0, y:y0, w:x1 - x0, h:y1 - y0};
}

// ---- BOARD-사진붙이기 ②(사용자 결정 ② '사진은 비율 유지, 묶음은 함께'): 크기 ----
// 사진 카드는 네 모서리 손잡이만(옆 손잡이 없음 — 찌그러짐 방지), 묶음은 맨 아래 사진의 오른쪽 아래 손잡이 하나.
export const PHOTO_HANDLES = Object.freeze(['nw', 'ne', 'se', 'sw']);
export const STACK_HANDLES = Object.freeze(['se']);
// 카드에 그릴 크기 손잡이: 사진 아님 = all, 혼자 사진 = 네 모서리, 묶음 = 맨 아래 사진만 오른쪽 아래.
export function photoHandles(places, id, isPhoto, all) {
  if (!isPhoto(id)) return all;
  const ids = stackIdsOf(places, id, isPhoto);
  if (ids.length < 2) return PHOTO_HANDLES;
  return ids.at(-1) === id ? STACK_HANDLES : [];
}
const scaleFor = (start, handle, dx, dy) => {
  const w = handle.includes('w') ? start.w - dx : start.w + dx, h = handle.includes('n') ? start.h - dy : start.h + dy;
  const sx = w / Math.max(1, start.w), sy = h / Math.max(1, start.h);
  return Math.abs(sx - 1) >= Math.abs(sy - 1) ? sx : sy; // 더 많이 끈 쪽을 따른다
};
// 비율 그대로 크기(모서리 손잡이). start = {x, y, w, h}, 반대편 모서리는 제자리. lim = {wMin, wMax, hMin, hMax}.
export function ratioResize(start, handle, dx, dy, lim) {
  const lo = Math.max(lim.wMin / start.w, lim.hMin / start.h), hi = Math.min(lim.wMax / start.w, lim.hMax / start.h);
  const s = Math.max(lo, Math.min(Math.max(lo, hi), scaleFor(start, handle, dx, dy)));
  const w = Math.round(start.w * s), h = Math.round(start.h * s);
  return {x:Math.round(handle.includes('w') ? start.x + start.w - w : start.x), y:Math.round(handle.includes('n') ? start.y + start.h - h : start.y), w, h};
}
// 묶음 크기: 오른쪽 아래 손잡이를 (dx, dy)만큼 → 모두 같은 새 폭(높이는 각 사진 비율), 묶음 맨 위 왼쪽은 제자리.
// 돌려주는 값: Map id → {x, y, w, h, stack}. 폭 범위 안, 어느 사진 높이도 범위를 넘지 않게.
export function stackResize(places, ids, dx, dy, lim) {
  if (!ids?.length) return new Map();
  const top = places.get(ids[0]), w0 = sizeOf(top).w;
  const h0 = ids.reduce((s, id) => s + fitHeight(places.get(id), w0), 0);
  const s = scaleFor({w:w0, h:h0}, 'se', dx, dy);
  // 어느 사진도 높이 범위를 넘지 않는 폭 범위(사진마다 높이 = 폭 × 비율).
  let lo = lim.wMin, hi = lim.wMax;
  for (const id of ids) { const z = sizeOf(places.get(id)), r = z.h / Math.max(1, z.w); lo = Math.max(lo, Math.ceil(lim.hMin / r)); hi = Math.min(hi, Math.floor(lim.hMax / r)); }
  const w = Math.max(lo, Math.min(Math.max(lo, hi), Math.round(w0 * s)));
  const packed = packColumn(places, ids, top.x, top.y, w), out = new Map();
  for (const [id, r] of packed) out.set(id, {...r, stack:places.get(id).stack});
  return out;
}

// ---- BOARD-사진붙이기 ③(사용자 결정 ③ '원본 그대로, 자른 자리만 저장'): 자르기 뒤 카드 크기 ----
// 자른 사진(보일 가로/세로 = aspect)은 폭 그대로 높이만 바뀐다. 묶음 안이면 묶음 폭 그대로 그 사진 높이만 바뀌고 아래 사진은 빈틈 없이 따라 움직인다.
// 돌려주는 값: Map id → {x, y, w, h, stack?, crop}(자른 카드만 crop — null = 원래대로).
export function cropPlan(places, id, crop, aspect, isPhoto = () => true) {
  const p = places.get(id); if (!p || !(aspect > 0)) return null;
  const w = sizeOf(p).w, h = clamp(w / aspect, CARD_H_MIN, CARD_H_MAX);
  const ids = stackIdsOf(places, id, isPhoto), out = new Map();
  if (ids.length > 1) {
    const tmp = new Map(places); tmp.set(id, {...p, w, h});
    const top = places.get(ids[0]);
    for (const [k, r] of packColumn(tmp, ids, top.x, top.y, sizeOf(top).w)) out.set(k, {...r, stack:places.get(k).stack});
  } else out.set(id, {x:p.x, y:p.y, w, h});
  out.set(id, {...out.get(id), crop:crop || null});
  return out;
}
