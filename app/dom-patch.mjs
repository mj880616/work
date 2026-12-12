// FILES-기억목록(요청 4266): 목록·나무를 '같은 줄은 그대로, 바뀐 줄만' 고쳐 그리는 공용 부품.
// 화면은 지금처럼 그릴 HTML 글자를 통째로 만든다. 이 부품이 그 글자와 지금 DOM을 견주어
// - 지금 모양이 새 글자와 똑같은 줄(형제 중 같은 HTML)은 그 DOM 노드를 그대로 두고(초점·스크롤·눌림이 튀지 않게),
// - 새로 생긴 줄만 만들어 그 자리에 끼우고, 없어진 줄만 빼고,
// - 모양이 바뀐 줄은 같은 자리의 같은 태그 노드를 그대로 쓰며 속성·안쪽만 같은 방법으로 고친다.
// 결과 DOM 모양은 innerHTML 통째 갈아 끼우기와 같다(그린 뒤 다른 코드가 줄 안쪽에 붙인 작은 그림 등은 그대로 남는다 — 아래 SRC).
// 기기 저장은 쓰지 않는다(메모리의 노드만 견줌).

// 줄이 마지막으로 그려진 HTML(이 부품이 그린 노드에만). 그린 뒤 다른 코드가 안쪽에 붙인 것(작은 그림 등)은 같은 줄로 보고 그대로 둔다 —
// 작은 그림을 다시 붙이지 않고, 바뀌지 않은 줄 안쪽은 다시 견주지 않는다. 줄 자체의 속성이 바뀌었으면(고른 표시 등) 그대로 두지 않고 고친다.
const SRC = '__dpSrc';
const srcNew = n => (n.nodeType === 1 ? n.outerHTML : n.nodeType === 3 ? '#t' + n.nodeValue : n.nodeType === 8 ? '#c' + n.nodeValue : '#' + n.nodeType);
const srcOld = n => (n.nodeType === 1 && n[SRC] !== undefined ? n[SRC] : srcNew(n));
// 고쳐 쓸 줄을 찾는 거리(앞으로 몇 줄까지). 수천 줄이 모두 바뀐 때도 줄 수에 비례하는 시간만 쓰게 한다.
const LOOK_AHEAD = 12;
const likeness = (o, n) => { if (o.nodeType !== 1) return 0; let k = 0; for (const a of n.attributes) if (o.getAttribute(a.name) === a.value) k++; return k; };
const sameKind = (a, b) => a.nodeType === b.nodeType && (a.nodeType !== 1 || a.tagName === b.tagName);

function syncAttrs(el, from) {
  for (const a of [...el.attributes]) if (!from.hasAttribute(a.name)) el.removeAttribute(a.name);
  for (const a of from.attributes) if (el.getAttribute(a.name) !== a.value) el.setAttribute(a.name, a.value);
}

// old 노드를 new 노드 모양으로(같은 종류일 때만 부름). 같은 노드를 그대로 쓴다.
function patchNode(old, neu, src) {
  if (old.nodeType !== 1) { if (old.nodeValue !== neu.nodeValue) old.nodeValue = neu.nodeValue; return; }
  syncAttrs(old, neu);
  patchChildren(old, neu);
  old[SRC] = src;
}
function attrsSame(o, n) {
  if (o.nodeType !== 1) return true;
  if (o.attributes.length !== n.attributes.length) return false;
  for (const a of n.attributes) if (o.getAttribute(a.name) !== a.value) return false;
  return true;
}

// parent의 자식들을 from의 자식들 모양으로.
function patchChildren(parent, from) {
  const olds = [...parent.childNodes], news = [...from.childNodes];
  const used = new Set(), bySrc = new Map();
  olds.forEach(o => { const s = srcOld(o); if (!bySrc.has(s)) bySrc.set(s, []); bySrc.get(s).push(o); });
  // 1) 모양이 똑같은 옛 줄(차례대로)과 먼저 짝짓는다 — 그대로 둘 줄.
  const plan = news.map(n => {
    const src = srcNew(n), same = bySrc.get(src)?.find(o => !used.has(o) && attrsSame(o, n));
    if (same) used.add(same);
    return {n, src, node: same || null, keep: !!same};
  });
  // 2) 짝이 없는 새 줄은 앞뒤 '그대로 둘 줄' 사이에 남은 같은 종류 옛 줄을 고쳐 쓴다(바뀐 줄 = 같은 노드). 없으면 새로 만든다.
  const at = new Map(olds.map((o, i) => [o, i]));
  let cursor = 0;
  for (const p of plan) {
    if (p.keep) { cursor = Math.max(cursor, at.get(p.node) + 1); continue; }
    // 다음 '그대로 둘 줄'은 넘지 않는다(차례가 섞이지 않게). 그 사이에서는 속성이 가장 많이 같은 줄(같은 열쇠 data-* 등)을 고른다 —
    // 한 줄이 빠지고 다음 줄이 바뀐 때 빠진 줄 노드가 엉뚱하게 바뀐 줄이 되지 않게.
    let best = -1, bestScore = -1;
    for (let i = cursor; i < olds.length && i < cursor + LOOK_AHEAD; i++) {
      const o = olds[i];
      if (used.has(o)) break;
      if (!sameKind(o, p.n)) continue;
      const score = likeness(o, p.n);
      if (score > bestScore) { best = i; bestScore = score; }
    }
    if (best >= 0) { const o = olds[best]; used.add(o); patchNode(o, p.n, p.src); p.node = o; cursor = best + 1; }
    if (!p.node) { p.node = p.n; if (p.n.nodeType === 1) p.n[SRC] = p.src; }
  }
  // 3) 쓰지 않은 옛 줄은 뺀다.
  for (const o of olds) if (!used.has(o)) o.remove();
  // 4) 새 차례대로 놓는다(이미 제자리인 노드는 움직이지 않음 — 초점이 풀리지 않게).
  let ref = parent.firstChild;
  for (const p of plan) {
    if (p.node === ref) { ref = ref.nextSibling; continue; }
    parent.insertBefore(p.node, ref);
  }
}

// box 안을 html 모양으로. 반환: 그대로 둔(옮기지도 고치지도 않은) 맨 위 줄 수(시험·재기용).
export function patchHtml(box, html) {
  if (!box) return 0;
  const tpl = box.ownerDocument.createElement('template');
  tpl.innerHTML = html;
  if (!box.firstChild) { for (const c of tpl.content.children) c[SRC] = c.outerHTML; box.append(tpl.content); return 0; }
  const before = new Set(box.childNodes);
  patchChildren(box, tpl.content);
  let kept = 0;
  for (const c of box.childNodes) if (before.has(c)) kept++;
  return kept;
}
