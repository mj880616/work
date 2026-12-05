// WEEKLY-표칸직접고치기(2026-12-05 사용자 요청 "여기 표도 여기 세부내용 표처럼 눌러서 수정하는 걸로 고쳐줘 나머지도"):
// 주간 보고 표(1. 요청사항 1)~3)·2. 1) 요약 표)의 칸을 줄 끝 ⋯ [수정] 창 없이, 2. 2) 세부 내용 표(weekly-detail-tables.js)처럼 눌러서 그 자리에서 고친다.
// 이 모듈은 그 칸 하나의 동작을 한 곳에서 맡는다(표마다 따로 만들지 않음).
// - 칸 = 글만큼 늘어나는 글상자(auto-grow.js). 눌러서 바로 쓴다(빈 칸은 흐린 칸 이름).
// - 저장: 칸을 떠날 때(바깥 누름·Tab) 또는 Enter(Shift+Enter = 줄바꿈, 한 줄 칸은 줄바꿈 없음). 한글 조합 중 Enter는 저장하지 않는다. Esc = 쓰던 글을 버리고 원래 글로.
// - 저장은 서버 저장(각 표의 기존 길 changeWeekDocs 등) — 이 모듈은 브라우저 저장소에 아무것도 두지 않는다. 글은 로그에 쓰지 않는다.
// - 저장은 한 번에 하나씩 차례로(serial). 앞 저장이 도는 동안 떠난 칸의 글은 버리지 않고 이어서 저장한다.
// - 저장 뒤 표를 다시 그려도 쓰던 칸의 초점·글·커서는 그대로(holdCell).
// - 칸 A 를 고치다 칸 B 를 누르면(마우스·터치·Tab): 저장은 A 를 떠나는 순간(focusout)에 시작하고, 그때 초점이 가는 칸 B 의 이름을 적어 둔다(carry).
//   표를 다시 그려 B 가 새 칸으로 바뀌어도 holdCell 이 그 이름으로 새 B 에 초점을 준다 — 한 번 누름으로 B 가 열린다(원인: 전에는 change 에서 바로 저장·다시 그려
//   초점이 가기 전에 B 가 표에서 사라졌고, 초점이 화면 바탕으로 갔다).
import {oneLine} from './auto-grow.js';

// 칸을 떠나며 초점이 옮겨 가는 칸 이름(저장 때문에 표를 다시 그리는 동안만). 누름·키·초점이 새로 생기면 지운다.
let carry = null;
const watched = new WeakSet();
function watch(doc) {
  if (!doc || watched.has(doc)) return;
  watched.add(doc);
  for (const type of ['focusin', 'pointerdown', 'keydown']) doc.addEventListener(type, () => { carry = null; }, true);
}
export const carriedCellKey = () => carry;
export const cellIdOf = key => `wce-${key}`.replace(/[^A-Za-z0-9_-]/g, '-');

export const CELL = Object.freeze({
  saving:'저장하는 중…',
  saveFailed:'저장하지 못했어요. 잠시 뒤 다시 해 주세요.',
});

// 저장을 한 줄로 세운다: run(fn) → 앞 것이 끝난 뒤 fn 을 돌리고 그 결과를 돌려준다(앞 것이 실패해도 이어서).
export function serial() {
  let tail = Promise.resolve();
  return fn => { const next = tail.then(fn, fn); tail = next.catch(() => {}); return next; };
}

// 칸 하나. key = 칸 이름(다시 그린 뒤 같은 칸을 찾는 열쇠, 줄 id + 칸), onCommit(value, el) = 바뀐 글을 넘긴다(같은 글이면 부르지 않음).
// single = 한 줄 칸(줄바꿈 없음). cls = 표 쪽 모양 이름.
export function cellField(doc, {value = '', key, label = '', max = 0, placeholder = '', single = true, cls = '', onCommit}) {
  const t = doc.createElement('textarea');
  t.className = `wce-input${cls ? ` ${cls}` : ''}`; t.rows = 1; t.dataset.autogrow = ''; t.autocomplete = 'off';
  t.dataset.wceCell = ''; if (key) { t.dataset.wceKey = key; t.id = cellIdOf(key); }
  watch(doc);
  if (max) t.maxLength = max;
  t.placeholder = placeholder || label; if (label) t.setAttribute('aria-label', label);
  t.value = value ?? ''; t.dataset.wceOrig = t.value;
  t.addEventListener('keydown', event => {
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); t.value = t.dataset.wceOrig; t.blur(); }
    else if (event.key === 'Enter') {
      if (event.shiftKey && !single) return; // 줄바꿈
      event.preventDefault(); t.blur();
    }
  });
  // 바뀐 글은 change 에서 받아 두고, 칸을 떠나는 순간(focusout)에 저장을 시작한다 — 그때 어느 칸으로 가는지(relatedTarget)를 알아 다시 그린 뒤에도 그 칸을 연다.
  let pending = null;
  t.addEventListener('change', () => {
    const next = single ? oneLine(t.value) : t.value;
    pending = next === t.dataset.wceOrig ? null : next;
  });
  t.addEventListener('focusout', event => {
    if (pending === null) return;
    const next = pending; pending = null;
    carry = event.relatedTarget?.dataset?.wceKey || null;
    onCommit?.(next, t);
    t.dispatchEvent(new CustomEvent('wce-commit', {bubbles:true, detail:{value:next}}));
  });
  return t;
}

// 쓰던 칸(초점·아직 저장 안 한 글·커서)을 잡아 두었다가 다시 그린 뒤 되살린다. root = 다시 그릴 자리.
export function holdCell(root) {
  const doc = root?.ownerDocument, at = doc?.activeElement;
  // 다른 칸으로 옮겨 가는 중이면(carry) 그 칸 이름으로, 아니면 지금 쓰던 칸으로.
  const going = carry;
  if (going) {
    return () => {
      const back = root.querySelector(`[data-wce-key="${CSS.escape(going)}"]`);
      if (!back || back === doc.activeElement) return;
      back.focus({preventScroll:true});
      try { const end = back.value?.length ?? 0; back.setSelectionRange(end, end); } catch { /* 글 칸이 아님(날짜 칸) */ }
    };
  }
  if (!at || !root.contains(at) || !at.dataset?.wceCell || !at.dataset.wceKey) return () => {};
  const key = at.dataset.wceKey, value = at.value, pos = [at.selectionStart, at.selectionEnd];
  return () => {
    const back = root.querySelector(`[data-wce-key="${CSS.escape(key)}"]`);
    if (!back || back === doc.activeElement) return;
    if (back.value !== value) back.value = value;
    back.focus({preventScroll:true});
    try { back.setSelectionRange(pos[0], pos[1]); } catch { /* 글 칸이 아님 */ }
  };
}

// 되돌리기 기록(PC Ctrl+Z, 작은 알림 없이 기록만 — small-notice.js recordUndo). undo 는 앞 글로 다시 저장하는 함수.
export function offerCellUndo(label, undo) {
  // 화면 모듈(small-notice.js)은 필요할 때 불러온다(이 모듈은 node 시험에서도 읽힌다).
  void import('./small-notice.js').then(m => m.recordUndo({label, undo:async () => { await undo(); return {silent:true}; }})).catch(() => { /* 기록만 못 남김 */ });
}
