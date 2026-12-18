// 화면 머리 줄 다시 보기(요청 4203번, 2026-12-12 사용자 "사진을 아래로 스크롤할 땐 머리 줄이 사라지고, 위로 스크롤할 땐 잠깐 다시 보여야"):
// 화면 단추가 사는 머리 줄 — 폰·폴드(~760px) = 앱 머리 줄(#appView > .mobile-shell-header), PC 틀 = 화면 안 첫 줄(screen-tools.js lineSlot) —
// 을 글 읽기 머리 다시 보기(RH, read-head-reveal.js)와 같은 부품·같은 판정으로 붙인다: 아래로 밀면 위로 사라지고, 위로 조금(약 28px) 밀면 맨 위에 붙어 다시 보이고,
// 맨 위까지 올라가면 제자리. 화면마다 따로 만들지 않는다(standard-interactions.md RH3) — 화면은 이 함수 하나만 부르고 들어올 때 on, 나갈 때 off.
// - 머리 줄은 sticky라 자리를 그대로 차지한다: 보이고 숨을 때 목록이 밀리지 않고, 처음 열 때(맨 위)는 지금 모양 그대로다(깜박임 없음).
// - picking(): 그 화면의 고르는 중(고르기 막대가 맨 위에 붙어 있음) — 머리 줄을 새로 보이지 않는다(막대와 겹치지 않게). 바뀌면 화면이 refresh()를 부른다.
// - rebase(): 화면 코드가 보던 사진을 제자리에 두려고 스크롤을 옮긴 직후 부른다(손으로 민 것이 아니니 머리 줄 보임/숨김은 그대로).
// 서버·기기 저장 없음(보이고 숨는 것은 그때그때의 화면 상태).
import {bindReadHeadReveal} from './read-head-reveal.js';
import {lineSlot} from './screen-tools.js';

const PC = '(min-width:761px)';

export function createScreenHeadReveal(view, {picking = null} = {}) {
  let bound = null, head = null, on = false;
  const headFor = () => (window.matchMedia(PC).matches ? lineSlot(view) : document.querySelector('#appView > .mobile-shell-header'));
  function unbind() { bound?.destroy(); bound = null; head = null; }
  function bind() {
    const h = headFor();
    if (h === head && bound) { bound.refresh(); return; }
    unbind();
    if (!h || h.parentElement?.firstElementChild !== h) return; // 머리 줄은 그 칸의 첫 자식이어야 제자리를 잴 수 있다
    head = h; bound = bindReadHeadReveal(null, {head: h, picking});
  }
  const again = () => { if (on) bind(); };
  return {
    on() {
      if (!on) { on = true; window.matchMedia(PC).addEventListener?.('change', again); window.addEventListener('kptu:screen-line', again); }
      bind();
    },
    off() {
      if (on) { on = false; window.matchMedia(PC).removeEventListener?.('change', again); window.removeEventListener('kptu:screen-line', again); }
      unbind();
    },
    refresh() { bound?.refresh(); },
    rebase() { bound?.rebase(); },
  };
}
