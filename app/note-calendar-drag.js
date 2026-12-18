// NTP-달력2(요청 3640번 ⑤, 설계 docs/design/note-properties.md 4절 나, 표준 동작 D1~D4): [달력] 칸 안 노트 제목을 다른 날 칸으로 끌어 그 노트의 기준 날짜를 바꾼다.
// PC 마우스만(폰은 칸에 수만 있어 끌 손잡이가 없다). 상태는 끄는 동안의 화면 메모리뿐(기기 저장 없음).
// D1 반투명 조각(공용 drag-ghost.js)·글자 선택 막기, D2 놓을 칸 강조(.nt-cal-drop), D3 칸 가장자리 굴리기(공용 createEdgeScroll), D4 Esc = 취소(저장 없음).
// 끌기가 끝난 뒤 따라오는 click은 한 번 삼킨다(칸 '그날 고르기'가 끌기 끝에 켜지지 않게). 저장은 부르는 쪽(onDrop)이 한다.
import {createDragGhost} from './drag-ghost.js';
import {createEdgeScroll} from './drag-edge-scroll.js';
import {dropDay} from './note-calendar.mjs';

export const DRAG_SLOP = 6;
export const moved = (x0, y0, x, y, slop = DRAG_SLOP) => Math.hypot(x - x0, y - y0) > slop;

export function mountCalendarDrag(root, {titleOf = () => '', onDrop = () => {}, enabled = () => true} = {}) {
  const doc = root.ownerDocument, ghost = createDragGhost(doc), edge = createEdgeScroll({});
  let g = null;
  const cellAt = (x, y) => { const el = doc.elementFromPoint(x, y)?.closest?.('[data-nt-cal-cell]'); return el && root.contains(el) ? el : null; };
  const mark = cell => {
    root.querySelectorAll('.nt-cal-drop').forEach(el => { if (el !== cell) el.classList.remove('nt-cal-drop'); });
    cell?.classList.add('nt-cal-drop');
  };
  const swallow = e => { e.stopPropagation(); e.preventDefault(); };
  function finish() {
    if (!g) return;
    doc.removeEventListener('pointermove', onMove, true); doc.removeEventListener('pointerup', onUp, true);
    doc.removeEventListener('pointercancel', onCancel, true); doc.removeEventListener('keydown', onKey, true);
    edge.stop(); ghost.hide(); mark(null);
    g.chip.classList.remove('is-dragging'); root.querySelector('.nt-cal')?.classList.remove('is-dragging');
    if (g.started) { doc.addEventListener('click', swallow, {capture: true, once: true}); setTimeout(() => doc.removeEventListener('click', swallow, true), 0); }
    g = null;
  }
  function onMove(e) {
    if (!g || e.pointerId !== g.id) return;
    if (!g.started) {
      if (!moved(g.x, g.y, e.clientX, e.clientY)) return;
      g.started = true; g.chip.classList.add('is-dragging'); root.querySelector('.nt-cal')?.classList.add('is-dragging');
      doc.getSelection?.()?.removeAllRanges();
    }
    e.preventDefault();
    ghost.show(g.title, e.clientX, e.clientY); ghost.move(e.clientX, e.clientY);
    mark(cellAt(e.clientX, e.clientY)); edge.update(e.clientX, e.clientY);
  }
  function onUp(e) {
    if (!g || e.pointerId !== g.id) return;
    const was = g, cell = was.started ? cellAt(e.clientX, e.clientY) : null;
    finish();
    const to = dropDay(was.from, cell?.dataset.ntCalCell);
    if (to) onDrop(was.noteId, to, was.from);
  }
  function onCancel(e) { if (g && e.pointerId === g.id) finish(); }
  function onKey(e) { if (g && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(); } }
  root.addEventListener('pointerdown', e => {
    if (g || e.button !== 0 || e.pointerType !== 'mouse' || !enabled()) return;
    const chip = e.target.closest?.('[data-nt-cal-drag]'); if (!chip || !root.contains(chip)) return;
    const cell = chip.closest('[data-nt-cal-cell]'); if (!cell) return;
    e.preventDefault(); // 글자 선택·브라우저 끌기 시작을 막는다
    g = {id: e.pointerId, x: e.clientX, y: e.clientY, chip, noteId: chip.dataset.ntCalNote, from: cell.dataset.ntCalCell, title: titleOf(chip.dataset.ntCalNote), started: false};
    doc.addEventListener('pointermove', onMove, true); doc.addEventListener('pointerup', onUp, true);
    doc.addEventListener('pointercancel', onCancel, true); doc.addEventListener('keydown', onKey, true);
  });
  return {destroy: finish, active: () => !!g?.started};
}
