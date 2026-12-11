// S71-49 NOTE-보드붙여넣기(사용자 결정 2026-11-26 "보드 위에 좌클릭 후, CTRL + V 하면 클립보드에 저장된 이미지, 텍스트 붙여넣어지는거"):
// 노트 보드 붙여넣기 계산(화면 없음, 시험 가능). 붙이는 흐름은 note-board.js 하나.
// - PC에서 보드 빈 곳을 왼쪽 클릭한 자리 = 붙일 자리(판 좌표). 그 자리가 지금 보이는 판 밖이면 보이는 판 가운데.
// - 글자: 배경 없는 글자 칸 하나. 줄바꿈은 그대로, 탭은 빈칸, 다른 제어 문자는 뺀다. 칸 한도(TEXT_MAX자)를 넘으면 앞부분만(cut).
// - BOARD-키지우기·복붙(사용자 2026-11-28 "이 상태에서 ctrl c, ctrl v 하면 저 글 상자가 복붙 돼야 함", 21:27 "선택 가능한 모든 것이 복붙이 가능해야 해",
//   21:28 "노트, 사진 등을 보드에서 복붙하더라도 실제 파일이나 노트가 2개 3개 되는 건 아냐"): 고른 것(상자·글자·도형과 그 아래 가지, 노트·사진 카드,
//   고른 칸끼리 이어진 선·점 끝 선)을 클립보드에 앱 전용 표시(BOARD_CLIP 종류) + 보통 글자(다른 앱에 붙이면 이것)로 싣는다.
//   카드는 노트 id와 그 보드 자리만 싣는다 — 붙이면 같은 노트를 그 보드에 한 번 더 놓을 뿐 노트·파일을 새로 만들지 않는다.
//   붙일 때는 이 파일 readClip이 다시 거른다(클립보드는 바깥 입력 — 아는 칸만, 서버 check와 같은 범위만). 새 자리 계산도 여기.
// 기기 저장 없음.
import { TEXT_MAX, TEXT_LIMIT, validateText } from './note-board-links-model.mjs';
import { childrenOf, nodeShape } from './note-board-mindmap-model.mjs';
import { parseLink, isPointEnd, LINK_LIMIT } from './note-board-links-model.mjs';
import { placeShape, clampPos, placeFields, CARD_W, CARD_H } from './note-board-model.mjs';
import { clampCoord, okCoord } from './note-board-coord.mjs';

// 클립보드 글자 → {body, cut} 또는 null(넣을 글이 없음).
export function pastedText(raw, max = TEXT_MAX) {
  if (typeof raw !== 'string') return null;
  const clean = raw.replace(/\r\n?/g, '\n').replace(/\t/g, ' ')
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f​﻿]/g, '')
    .split('\n').map(line => line.replace(/\s+$/, '')).join('\n')
    .replace(/^[ \n]+|[ \n]+$/g, '');
  if (!clean) return null;
  const chars = [...clean];
  if (chars.length <= max) return {body:clean, cut:false};
  return {body:chars.slice(0, max).join('').replace(/[ \n]+$/, ''), cut:true};
}

// 붙일 자리: 누른 자리(at, 판 좌표)가 보이는 판(area = {x, y, w, h}, 판 좌표) 안이면 그 자리, 아니면 null(→ 부르는 쪽이 판 가운데).
export function pastePlace(at, area) {
  if (!at || !Number.isFinite(at.x) || !Number.isFinite(at.y) || !area) return null;
  const inside = at.x >= area.x && at.y >= area.y && at.x <= area.x + area.w && at.y <= area.y + area.h;
  return inside ? {x:at.x, y:at.y} : null;
}

// 같은 자리에 또 붙이면 조금씩 비켜 놓는다(사진 여러 장 넣기와 같은 24px).
export const PASTE_STEP = 24;
export const DUP_STEP = 16; // 복제(Ctrl+D·[복제]) = 원래 자리에서 16px 옆(BOARD-공통동작, 옛 상자 [복제]와 같은 거리)
export const nextPastePlace = at => (at ? {x:at.x + PASTE_STEP, y:at.y + PASTE_STEP} : null);

// ---- 고른 것 복사·붙여넣기(BOARD-키지우기·복붙) ----
export const BOARD_CLIP = 'application/x-workon-board'; // 앱 전용 클립보드 종류(같은 브라우저 안 다른 보드·다른 탭에서 읽힘)
const CLIP_V = 'workon-board-1';
export const CARD_CLIP_LIMIT = 200; // 한 번에 싣는 카드 수(화면에서만 막음)
// 실어 나르는 칸: 글·자리 + 생각 지도·틀·꾸미기 칸(노트 카드 부모 parent_note는 번호 pc로 따로 — 붙인 곳에 그 카드가 함께 놓일 때만 잇는다).
const CLIP_KEYS = ['kind', 'color', 'shape', 'font', 'w', 'h', 'z', 'stroke', 'stroke_w', 'dash', 'alpha', 'bold', 'align', 'ink', 'ord', 'side', 'collapsed', 'pinned', 'photo_src', 'photo_key']; // 사진 칸은 같은 사진을 가리키는 칸 하나 더(사진은 그대로 하나)
// 선 칸(끝은 번호 {t: 상자 번호}·{c: 카드 번호}·{x, y: 판 위 점}으로 따로).
const LINE_CLIP_KEYS = ['from_side', 'to_side', 'shape', 'dash', 'ends', 'label', 'bend_x', 'bend_y', 'color', 'width'];
const at = clampCoord; // S71-52: 판 좌표는 ±1,000,000(note-board-coord.mjs 한 곳, 음수 포함)
const pick = (t, keys) => { const out = {}; for (const k of keys) if (t[k] !== undefined && t[k] !== null) out[k] = t[k]; return out; };

// 고른 것 → {data(BOARD_CLIP에 실을 것), text(보통 글자), skipped(끝이 고른 것 밖이라 싣지 못한 고른 선 수)} 또는 null.
// - ids: 고른 상자. 생각 지도 관례대로 '고른 상자와 그 아래 가지'(접힌 가지도). 고른 상자가 다른 고른 상자의 아래 가지면 위 상자 쪽에 함께(두 번 싣지 않음).
//   맨 위로 실리는 상자(뿌리)는 지금 보이는 자리(rectOf)에 혼자 선 상자로, 그 아래는 부모 번호(p = 앞 줄 번호)로 잇는다.
// - cards: 고른 카드 [{id: 노트 id, place: 그 보드 자리}]. 카드 아래 가지(parent_card)도 함께(뿌리로 싣고 pc = 카드 번호).
// - links: 이 보드 선 전부. 두 끝이 모두 실린 칸(상자·카드)이거나 판 위 점인 선만 싣는다(한쪽만 고른 선은 뺀다). lineIds = 따로 고른 선(끝이 밖이면 skipped).
export function copyBoxes({ids = [], cards = [], links = [], lineIds = [], tree, byId, rectOf = () => null, cardTitle = () => '', board = null, seed = Math.random()} = {}) {
  const ok = id => byId?.has(id) && !byId.get(id).pending;
  const chosen = new Set(ids.filter(ok));
  const cardList = cards.filter(c => c && typeof c.id === 'string' && c.place).slice(0, CARD_CLIP_LIMIT);
  const cardIndex = new Map(cardList.map((c, i) => [c.id, i]));
  const under = id => { let p = tree.parentOf.get(id); while (p) { if (chosen.has(p)) return true; p = tree.parentOf.get(p); } return false; };
  const items = [], index = new Map(), lines = [];
  const add = (id, p, pc = null) => {
    const t = byId.get(id); index.set(id, items.length);
    const r = p === null ? rectOf(id) : null;
    items.push({p, ...(pc === null ? {} : {pc}), body:t.body, ...pick(t, CLIP_KEYS), ...(p === null ? {x:at(r?.x ?? t.x), y:at(r?.y ?? t.y), side:null, ord:0, pinned:false} : {x:at(t.x), y:at(t.y)})});
    if (t.body) lines.push(t.body); // 빈 상자는 보통 글자 복사에서 뺀다
    for (const k of childrenOf(tree, id)) if (ok(k.id) && !index.has(k.id) && items.length < TEXT_LIMIT) add(k.id, index.get(id));
  };
  for (const c of cardList) lines.push(cardTitle(c.id) || '');
  // 카드 아래 가지(카드 바로 아래 상자) → 카드 번호를 단 뿌리로.
  for (const c of cardList) for (const k of childrenOf(tree, c.id)) if (ok(k.id) && !index.has(k.id) && items.length < TEXT_LIMIT) add(k.id, null, cardIndex.get(c.id));
  for (const id of chosen) if (!under(id) && !index.has(id) && items.length < TEXT_LIMIT) add(id, null);
  const end = (l, side) => {
    if (isPointEnd(l, side)) return {x:at(l[`${side}_x`]), y:at(l[`${side}_y`])};
    const t = l[`${side}_text`], n = l[`${side}_note`];
    if (t && index.has(t)) return {t:index.get(t)};
    if (n && cardIndex.has(n)) return {c:cardIndex.get(n)};
    return null;
  };
  const wanted = new Set(lineIds), out = []; let skipped = 0;
  for (const l of links) {
    if (!l || l.pending || out.length >= LINK_LIMIT) continue;
    const from = end(l, 'from'), to = end(l, 'to'), free = isPointEnd(l, 'from') && isPointEnd(l, 'to');
    if (!from || !to || (free && !wanted.has(l.id))) { if (wanted.has(l.id)) skipped++; continue; } // 두 끝이 모두 점인 선은 고른 것만
    out.push({from, to, ...pick(l, LINE_CLIP_KEYS)});
  }
  if (!items.length && !cardList.length && !out.length) return skipped ? {data:null, text:'', skipped} : null;
  return {data:{v:CLIP_V, c:String(seed).slice(2, 12) || 'c', board, items, cards:cardList.map(c => ({n:c.id, ...placeFields(c.place)})), lines:out},
    text:lines.filter(Boolean).join('\n'), skipped};
}

// 클립보드 글(BOARD_CLIP 종류) → {c, board, items, cards, lines} 또는 null. 모양이 다르면 통째로 받지 않는다.
export function readClip(raw) {
  let got; try { got = typeof raw === 'string' && raw.length < 2000000 ? JSON.parse(raw) : null; } catch { return null; }
  if (!got || got.v !== CLIP_V || !Array.isArray(got.items) || got.items.length > TEXT_LIMIT) return null;
  const rawCards = got.cards ?? [], rawLines = got.lines ?? [];
  if (!Array.isArray(rawCards) || !Array.isArray(rawLines) || rawCards.length > CARD_CLIP_LIMIT || rawLines.length > LINK_LIMIT) return null;
  if (!got.items.length && !rawCards.length && !rawLines.length) return null;
  const cards = [];
  for (const row of rawCards) {
    if (!row || typeof row !== 'object' || typeof row.n !== 'string' || !row.n || row.n.length > 80) return null;
    const place = placeShape(row); if (!place) return null;
    cards.push({n:row.n, ...place});
  }
  const items = [];
  for (const [i, row] of got.items.entries()) {
    if (!row || typeof row !== 'object') return null;
    const p = row.p === null || row.p === undefined ? null : row.p;
    if (p !== null && !(Number.isInteger(p) && p >= 0 && p < i)) return null; // 부모는 늘 앞 줄
    const pc = row.pc === null || row.pc === undefined ? null : row.pc;
    if (pc !== null && !(p === null && Number.isInteger(pc) && pc >= 0 && pc < cards.length)) return null; // 카드 부모는 뿌리만, 실린 카드 번호만
    let body;
    if (row.body === '') body = ''; // 빈 상자(도형·자리 잡기 상자)도 그대로 복사
    else { try { body = validateText(row.body); } catch { return null; } if (!body) return null; }
    const n = nodeShape({id:`c${i}`, board_id:'c', body, x:at(row.x), y:at(row.y)}, {...row, parent_id:p === null ? null : `c${p}`, parent_note:null, parent_card:false});
    items.push({p, ...(pc === null ? {} : {pc}), body, x:n.x, y:n.y, ...pick(n, CLIP_KEYS)});
  }
  const lines = [];
  const endOf = e => {
    if (!e || typeof e !== 'object') return undefined;
    if (Number.isInteger(e.t) && e.t >= 0 && e.t < items.length) return {t:e.t};
    if (Number.isInteger(e.c) && e.c >= 0 && e.c < cards.length) return {c:e.c};
    if (okCoord(e.x) && okCoord(e.y)) return {x:Math.round(e.x), y:Math.round(e.y)};
    return undefined;
  };
  // 선 칸은 서버 줄 모양 검사(parseLink)를 그대로 쓴다: 끝을 가짜 칸으로 바꿔 넣고 돌아온 칸만 남긴다.
  const fake = (e, side, k) => ('x' in e ? {[`${side}_x`]:e.x, [`${side}_y`]:e.y} : {[`${side}_text`]:`${k}${'t' in e ? `t${e.t}` : `c${e.c}`}`});
  for (const row of rawLines) {
    const from = endOf(row?.from), to = endOf(row?.to); if (!from || !to) return null;
    const parsed = parseLink({id:'clip', board_id:'all', ...pick(row, LINE_CLIP_KEYS), ...fake(from, 'from', 'e'), ...fake(to, 'to', 'e')});
    if (!parsed) return null;
    lines.push({from, to, ...pick(parsed, LINE_CLIP_KEYS)});
  }
  return {c:typeof got.c === 'string' ? got.c.slice(0, 20) : '', board:typeof got.board === 'string' ? got.board.slice(0, 80) : null, items, cards, lines};
}

// 맨 위 상자들의 왼쪽 위(붙일 자리 기준점). clip을 주면 카드·점 끝도 함께 센다.
export function clipOrigin(items, clip = null) {
  const pts = items.filter(it => it.p === null).map(it => [it.x, it.y]);
  if (clip) {
    for (const c of clip.cards || []) pts.push([c.x, c.y]);
    for (const l of clip.lines || []) for (const e of [l.from, l.to]) if ('x' in e) pts.push([e.x, e.y]);
  }
  if (!pts.length) return {x:0, y:0};
  return {x:Math.min(...pts.map(p => p[0])), y:Math.min(...pts.map(p => p[1]))};
}
// 붙일 자리: 기준점(clipOrigin)을 to로 옮긴 만큼 모든 상자를 옮긴다(손으로 둔 가지 자리도 같이). 판 밖으로 나가지 않게.
export function placeClip(items, to) {
  const o = clipOrigin(items), dx = Math.round(to.x - o.x), dy = Math.round(to.y - o.y);
  return items.map(it => ({...it, x:at(it.x + dx), y:at(it.y + dy)}));
}
// 상자·카드·점 끝을 함께 옮긴 붙일 자료(카드 자리는 카드 칸이 판 안에 들게).
export function placeAll(clip, to) {
  const o = clipOrigin(clip.items, clip), dx = Math.round(to.x - o.x), dy = Math.round(to.y - o.y);
  const mv = e => ('x' in e ? {x:at(e.x + dx), y:at(e.y + dy)} : e);
  return {
    items:clip.items.map(it => ({...it, x:at(it.x + dx), y:at(it.y + dy)})),
    cards:(clip.cards || []).map(c => ({...c, x:clampPos(c.x + dx, c.w ?? CARD_W), y:clampPos(c.y + dy, c.h ?? CARD_H)})),
    lines:(clip.lines || []).map(l => ({...l, from:mv(l.from), to:mv(l.to)})),
  };
}
