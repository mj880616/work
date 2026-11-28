// S71-49 NOTE-보드붙여넣기(사용자 결정 2026-11-26 "보드 위에 좌클릭 후, CTRL + V 하면 클립보드에 저장된 이미지, 텍스트 붙여넣어지는거"):
// 노트 보드 붙여넣기 계산(화면 없음, 시험 가능). 붙이는 흐름은 note-board.js 하나.
// - PC에서 보드 빈 곳을 왼쪽 클릭한 자리 = 붙일 자리(판 좌표). 그 자리가 지금 보이는 판 밖이면 보이는 판 가운데.
// - 글자: 배경 없는 글자 칸 하나. 줄바꿈은 그대로, 탭은 빈칸, 다른 제어 문자는 뺀다. 칸 한도(TEXT_MAX자)를 넘으면 앞부분만(cut).
// - BOARD-키지우기·복붙(사용자 2026-11-28 "이 상태에서 ctrl c, ctrl v 하면 저 글 상자가 복붙 돼야 함"): 고른 상자(여럿이면 모두)와 그 아래 가지를
//   클립보드에 앱 전용 표시(BOARD_CLIP 종류) + 보통 글자(상자 글만, 다른 앱에 붙이면 이것)로 싣는다. 붙일 때는 이 파일 readClip이 다시 거른다
//   (클립보드는 바깥 입력 — 아는 칸만, 서버 check와 같은 범위만). 새 상자 자리 계산도 여기.
// 기기 저장 없음.
import { TEXT_MAX, TEXT_LIMIT, validateText } from './note-board-links-model.mjs';
import { childrenOf, nodeShape } from './note-board-mindmap-model.mjs';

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
export const nextPastePlace = at => (at ? {x:at.x + PASTE_STEP, y:at.y + PASTE_STEP} : null);

// ---- 상자 복사·붙여넣기(BOARD-키지우기·복붙) ----
export const BOARD_CLIP = 'application/x-workon-board'; // 앱 전용 클립보드 종류(같은 브라우저 안 다른 보드·다른 탭에서 읽힘)
const CLIP_V = 'workon-board-1';
// 실어 나르는 칸: 글·자리 + 생각 지도·틀·꾸미기 칸(노트 카드 부모 parent_note는 싣지 않는다 — 붙인 곳에 그 카드가 없을 수 있다).
const CLIP_KEYS = ['kind', 'color', 'shape', 'font', 'w', 'h', 'z', 'stroke', 'stroke_w', 'dash', 'alpha', 'bold', 'align', 'ink', 'ord', 'side', 'collapsed', 'pinned'];
const at = v => (Number.isFinite(v) ? Math.max(0, Math.min(100000, Math.round(v))) : 0);
const pick = (t, keys) => { const out = {}; for (const k of keys) if (t[k] !== undefined && t[k] !== null) out[k] = t[k]; return out; };

// 고른 상자 → {data(BOARD_CLIP에 실을 것), text(보통 글자)} 또는 null. 생각 지도 관례대로 '고른 상자와 그 아래 가지'(접힌 가지도).
// 고른 상자가 다른 고른 상자의 아래 가지면 그 위 상자 쪽에 함께 들어간다(두 번 싣지 않음).
// 맨 위로 실리는 상자(뿌리)는 지금 보이는 자리(rectOf)에 혼자 선 상자로, 그 아래는 부모 번호(p = 앞 줄 번호)로 잇는다.
export function copyBoxes({ids = [], tree, byId, rectOf = () => null, board = null, seed = Math.random()} = {}) {
  const ok = id => byId?.has(id) && !byId.get(id).pending;
  const chosen = new Set(ids.filter(ok));
  const under = id => { let p = tree.parentOf.get(id); while (p) { if (chosen.has(p)) return true; p = tree.parentOf.get(p); } return false; };
  const items = [], index = new Map(), lines = [];
  const add = (id, p, depth) => {
    const t = byId.get(id); index.set(id, items.length);
    const r = p === null ? rectOf(id) : null;
    items.push({p, body:t.body, ...pick(t, CLIP_KEYS), ...(p === null ? {x:at(r?.x ?? t.x), y:at(r?.y ?? t.y), side:null, ord:0, pinned:false} : {x:at(t.x), y:at(t.y)})});
    lines.push(t.body);
    for (const k of childrenOf(tree, id)) if (ok(k.id) && !index.has(k.id) && items.length < TEXT_LIMIT) add(k.id, index.get(id), depth + 1);
  };
  for (const id of chosen) if (!under(id) && !index.has(id) && items.length < TEXT_LIMIT) add(id, null, 0);
  if (!items.length) return null;
  return {data:{v:CLIP_V, c:String(seed).slice(2, 12) || 'c', board, items}, text:lines.filter(Boolean).join('\n')};
}

// 클립보드 글(BOARD_CLIP 종류) → {c, board, items} 또는 null. 모양이 다르면 통째로 받지 않는다.
export function readClip(raw) {
  let got; try { got = typeof raw === 'string' && raw.length < 2000000 ? JSON.parse(raw) : null; } catch { return null; }
  if (!got || got.v !== CLIP_V || !Array.isArray(got.items) || !got.items.length || got.items.length > TEXT_LIMIT) return null;
  const items = [];
  for (const [i, row] of got.items.entries()) {
    if (!row || typeof row !== 'object') return null;
    const p = row.p === null || row.p === undefined ? null : row.p;
    if (p !== null && !(Number.isInteger(p) && p >= 0 && p < i)) return null; // 부모는 늘 앞 줄
    let body;
    if (row.kind === 'shape' && row.body === '') body = '';
    else { try { body = validateText(row.body); } catch { return null; } if (!body) return null; }
    const n = nodeShape({id:`c${i}`, board_id:'c', body, x:at(row.x), y:at(row.y)}, {...row, parent_id:p === null ? null : `c${p}`, parent_note:null, parent_card:false});
    items.push({p, body, x:n.x, y:n.y, ...pick(n, CLIP_KEYS)});
  }
  return {c:typeof got.c === 'string' ? got.c.slice(0, 20) : '', board:typeof got.board === 'string' ? got.board.slice(0, 80) : null, items};
}

// 맨 위 상자들의 왼쪽 위(붙일 자리 기준점).
export function clipOrigin(items) {
  const roots = items.filter(it => it.p === null);
  return {x:Math.min(...roots.map(it => it.x)), y:Math.min(...roots.map(it => it.y))};
}
// 붙일 자리: 기준점(clipOrigin)을 to로 옮긴 만큼 모든 상자를 옮긴다(손으로 둔 가지 자리도 같이). 판 밖으로 나가지 않게.
export function placeClip(items, to) {
  const o = clipOrigin(items), dx = Math.round(to.x - o.x), dy = Math.round(to.y - o.y);
  return items.map(it => ({...it, x:at(it.x + dx), y:at(it.y + dy)}));
}
