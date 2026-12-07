// 화면 칸 맨 위 탭 줄의 좌우 밀기 한 곳(결정 장부 P1 '한 화면 안의 보기 전환은 좌우로 밀어 옮긴다').
// [조직·사업] 큰 탭 줄(org-biz-tabs.js)과 [파일] 하위 탭 줄(menu-sub-tabs.js, NAV-파일안브리핑)이 같이 쓴다.
// 칸 안 어디서든 옆으로 밀면 옆 탭. 세로 굴리기와 구분은 swipeStep(org-biz-tabs.mjs, DOM 없는 판정 한 곳).
// 줄 위에서 시작한 밀기는 줄 밀기가 먼저, 칸 폭 경계·손잡이를 끈 손짓도 넘기지 않는다(gesture-claim.js claimedSince, 손을 뗄 때 물음).
// 화면 자기 보기 줄 밀기가 이 손짓으로 옮겼으면(gesture-claim.js swipeUsed) 넘기지 않는다 — 끝에서 못 옮길 때만 옆 하위 탭으로.
// 입력 칸·글 쓰는 칸·옆으로 굴러가는 표 안·창 안에서는 넘기지 않는다.
import {swipeStep} from './org-biz-tabs.mjs';

const SKIP = 'input,textarea,select,[contenteditable=""],[contenteditable="true"],.modal,[role="dialog"],[data-no-tab-swipe]';
function sideScrolls(el, stop) {
  for (let node = el; node && node !== stop; node = node.parentElement) {
    if (node.scrollWidth > node.clientWidth + 1 && /(auto|scroll)/.test(getComputedStyle(node).overflowX)) return true;
  }
  return false;
}
/**
 * panel: 화면 칸(한 번만 붙는다). viewNow(): 이 칸이 지금 화면이면 그 화면 이름, 아니면 null.
 * step(view, dir): 옆 탭 화면 이름(끝이면 null). enabled(): 밀기를 받을 때인가(없으면 늘).
 */
export function bindTabSwipe(panel, viewNow, step, enabled = () => true) {
  if (!panel || panel.dataset.tabSwipe) return;
  panel.dataset.tabSwipe = '1';
  let start = null;
  panel.addEventListener('touchstart', e => {
    start = null;
    if (e.touches.length !== 1 || !enabled() || !viewNow()) return;
    const target = e.target instanceof Element ? e.target : null;
    if (!target || target.closest(SKIP) || sideScrolls(target, panel)) return;
    const rows = target.closest('[data-row-swipe]'); // 줄 밀기(row-swipe.js)가 붙은 목록의 줄 위에서 시작한 밀기는 줄 밀기가 먼저다(숨기기·보관·수정·삭제)
    if (rows?.dataset.rowSwipeRow && target.closest(rows.dataset.rowSwipeRow)) return;
    start = {x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now()};
  }, {passive: true});
  panel.addEventListener('touchcancel', () => { start = null; }, {passive: true});
  panel.addEventListener('touchend', e => {
    const s = start; start = null;
    const view = viewNow();
    if (!s || !view || window.getSelection?.()?.toString()) return;
    const t = e.changedTouches[0], dir = swipeStep({x0: s.x, y0: s.y, x1: t.clientX, y1: t.clientY});
    const next = dir ? step(view, dir) : null;
    if (!next) return;
    // 손짓 주인 표(줄 밀기·칸 폭 경계·손잡이가 적는 곳, gesture-claim.js). 첫 화면 사슬을 늘리지 않게 여기서 부른다.
    void import('./gesture-claim.js').then(({claimedSince, swipeUsed}) => {
      if (claimedSince(s.t) || swipeUsed(e) || window.KPTURouter?.current !== view) return;
      const open = window.KPTUDeferredFeatures?.openView;
      if (open) void open(next); else window.KPTURouter?.go?.(next, {source: 'delegated'});
    }).catch(err => console.error('tab swipe', err));
  }, {passive: true});
}
