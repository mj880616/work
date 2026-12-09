// BOARD-자리바꾸기(요청 #3675, 2026-12-09 사용자 결정 "시안대로 확정"): 보드에서 칸 하나를 끌어 다른 칸 위(가운데)에 놓으면
// 두 칸이 자리를 서로 바꾸고, 각자에 붙어 있던 선도 맞바꿔 이어받는다(A 자리에 붙어 있던 선은 이제 그 자리에 온 B에, B 쪽 선은 A에).
// 화면 없음(시험 가능). 그리기·저장 길은 note-board.js 한 곳(swapItems)이고, 저장은 서버(상자 줄·카드 자리·선 끝 칸)뿐이다.
//
// 칸 하나(node) = {id, card, rect:{x,y,w,h}, parent, parentCard, ord, side, pinned, own}
//   card: 노트·사진·파일 카드(노트의 보드 자리) / 아니면 상자·글자·도형(app_note_board_texts 줄)
//   rect: 지금 그려진 칸(판 좌표). 크기가 달라도 두 칸은 '가운데 맞춤'으로 자리를 바꾼다.
//   parent·ord·side·pinned: 생각 지도 가지 자리(카드는 늘 뿌리 — parent 없음). own: 자기 x·y로 서는 칸(뿌리·손으로 둔 가지·카드).
// '자리' = 칸이 서 있던 곳 + 그 자리의 가지 관계(부모·순서·쪽). 그래서 가지 선(부모 ↔ 아래 가지)도 자리를 따라간다:
//   A가 B 자리로 가면 A의 부모는 B의 옛 부모, B의 옛 아래 가지는 A 아래로(반대도 같음). A가 B의 부모였어도 같은 규칙(맞바꾼 id)으로 풀린다.
// 선(app_note_board_links)은 끝 id만 맞바꾼다 — 변(from_side·to_side)·테두리 위 자리(비율)·휘기·꾸미기는 그대로 이어받는다.
import { clampCoord } from './note-board-coord.mjs';

const centerOf = r => ({x:r.x + r.w / 2, y:r.y + r.h / 2});
const endOf = (l, side) => l[`${side}_note`] || l[`${side}_text`] || null;

// 자리를 바꿀 수 있나. 카드는 가지가 될 수 없으므로 가지(부모 있는) 상자 ↔ 카드는 바꾸지 않는다(그때는 예전처럼 카드 아래 가지로).
// 가지 관계를 다시 달아야 하는데 서버에 그 칸이 없으면(canMap false) 바꾸지 않는다.
export function canSwap(a, b, {canMap = true, kidsOf = () => []} = {}) {
  if (!a || !b || a.id === b.id) return false;
  if ((a.card && b.parent) || (b.card && a.parent)) return false;
  const rehang = !!(a.parent || b.parent || kidsOf(a.id).length || kidsOf(b.id).length);
  return !rehang || !!canMap;
}

// 바꿀 것: {texts:[{id, patch}], cards:[{id, x, y}], links:[{id, patch}]}. 같은 손짓 한 번에 보내면 되돌리기·다시 실행도 한 번이다.
// map = 생각 지도 칸(부모·순서·쪽)이 있는 서버, frame = 손으로 둔 가지 칸(pinned)이 있는 서버.
export function swapPlan(a, b, {kidsOf = () => [], links = [], map = true, frame = true} = {}) {
  const other = id => (id === a.id ? b.id : id === b.id ? a.id : id);
  const cardOf = id => (id === a.id ? a.card : id === b.id ? b.card : false);
  const ca = centerOf(a.rect), cb = centerOf(b.rect);
  const texts = [], cards = [];
  // x가 y 자리로: 가운데 맞춤 자리, y의 가지 관계(부모는 맞바꾼 id).
  const into = (x, y, dx, dy) => {
    const at = {x:clampCoord(Math.round(x.rect.x + dx)), y:clampCoord(Math.round(x.rect.y + dy))};
    if (x.card) { cards.push({id:x.id, ...at}); return; }
    const patch = {};
    if (map) {
      const parent = y.parent ? other(y.parent) : null;
      if (parent) Object.assign(patch, {parent_id:parent, parent_card:parent === a.id || parent === b.id ? cardOf(parent) : !!y.parentCard, ord:y.ord ?? null, side:y.side ?? null});
      else Object.assign(patch, {parent_id:null, parent_card:false, side:null});
      if (frame) patch.pinned = !!parent && !!y.pinned;
    }
    if (y.own || !map) Object.assign(patch, at);
    texts.push({id:x.id, patch});
  };
  into(a, b, cb.x - ca.x, cb.y - ca.y);
  into(b, a, ca.x - cb.x, ca.y - cb.y);
  // 아래 가지: A 아래였던 것은 B 아래로, B 아래였던 것은 A 아래로(서로 부모·자식이던 짝은 위 into가 맡음).
  if (map) {
    for (const [from, to] of [[a, b], [b, a]]) for (const k of kidsOf(from.id)) {
      if (k === a.id || k === b.id) continue;
      texts.push({id:k, patch:{parent_id:to.id, parent_card:!!to.card}});
    }
  }
  // 선: 끝 id 맞바꾸기. 바꾼 뒤 같은 방향·같은 두 끝이 다른 선과 겹치면(서버 unique) 그 짝은 그대로 둔다 — 두 선이 서로 자리를 바꾼 것과 같아 보이는 모양이 같다.
  const keyOf = (f, t) => (f && t ? `${f}>${t}` : null);
  const oldKeys = new Map();
  for (const l of links) { const k = keyOf(endOf(l, 'from'), endOf(l, 'to')); if (k && !l.pending) oldKeys.set(k, l.id); }
  const out = [];
  for (const l of links) {
    if (l.pending) continue;
    const f = endOf(l, 'from'), t = endOf(l, 'to');
    if (![f, t].some(id => id === a.id || id === b.id)) continue;
    const nf = other(f), nt = other(t), nk = keyOf(nf, nt), ok = keyOf(f, t);
    if (nk && nk !== ok && oldKeys.has(nk) && oldKeys.get(nk) !== l.id) continue;
    const patch = {};
    for (const [side, id] of [['from', f], ['to', t]]) {
      if (id !== a.id && id !== b.id) continue;
      const n = other(id), card = cardOf(n);
      patch[`${side}_note`] = card ? n : null; patch[`${side}_text`] = card ? null : n;
    }
    out.push({id:l.id, patch});
  }
  return {texts, cards, links:out};
}
