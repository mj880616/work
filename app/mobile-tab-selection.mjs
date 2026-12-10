// UI-모바일메뉴순서: 폰 하단바의 선택 표시를 정하는 곳은 여기 하나다.
// 규칙: 하단바에서 진하게 켜지는 칸은 많아야 하나. [메뉴] 창이 열려 있으면 [메뉴], 닫혀 있으면 지금 보는 화면의 칸.
// UI-화면정리 C5(요청함 10/28 20:03, S48-30): 메뉴 창으로 들어가는 화면(자료실·통화·원장 …)과 노트는 하단바에 칸이 없으므로 아무 칸도 칠하지 않는다.
// 지금 메뉴는 위쪽 머리줄 제목이 알려 준다([메뉴]가 고른 것처럼 칠해지던 것을 그만, 펼친 폭의 위쪽 탭 줄도 같은 하단바 부품이라 같다).
// 진하게 보이는 모양은 CSS가 aria-current="page" 하나만 보고 그린다(aria-expanded는 접근성 표시일 뿐 모양을 켜지 않는다).
// MENU-HOME-편집: 하단바 칸 구성은 사용자가 정하므로(menu-model.mjs) 어느 화면이 어느 칸인지도 그 구성(layout)에서 읽는다. layout을 안 주면 기본 구성이다.
import {defaultLayout, barItemForView, barItemIn, menuSheetViews} from './menu-model.mjs';
export const MENU_SHEET_VIEWS = Object.freeze(menuSheetViews(defaultLayout()));

// view: 라우터가 정한 화면 이름(별칭 적용 뒤). 돌려주는 값: 'menu' | 'schedule' | 'home' | 'basket' | 'projects' | 'team' | null.
// bar: 그려진 하단바 칸 목록(펼친 폴드면 +2칸 포함, menu-layout.js phone()). 안 주면 layout의 저장된 하단바다.
export function selectedMobileTab({view = null, noteMode = false, menuOpen = false, layout = null, bar = null} = {}) {
  const shape = layout || defaultLayout();
  if (menuOpen) return 'menu';
  const own = Array.isArray(bar) ? barItemIn(bar, view, noteMode) : barItemForView(shape, view, noteMode);
  if (own) return own === 'calendar' ? 'schedule' : own;
  return null;
}

// 하단바 버튼 하나가 어느 칸인지.
export function mobileTabKey(button) {
  if (!button) return null;
  if (button.id === 'mobileMenuTab') return 'menu';
  if ('mobileScheduleTab' in button.dataset) return 'schedule';
  if (button.dataset.basketKindNav) return button.dataset.basketKindNav;
  // NAV-파일·읽기합침: 하위 줄이 있는 칸([파일]·[읽기])은 여는 화면이 사람마다 달라(읽기 → 읽을 거리|저장한 글) 칸 이름(data-menu-id)으로 읽는다.
  if (button.dataset.menuId) return button.dataset.menuId;
  return button.dataset.view || null;
}

// 라우터(화면이 바뀔 때)와 메뉴 창(열고 닫을 때)이 같은 길로 호출한다. 마지막 화면은 여기서 기억해 둔다.
let last = {view: null, noteMode: false};
export function paintMobileTabs(root = document, state = {}) {
  last = {...last, ...state};
  const selected = selectedMobileTab({...last, menuOpen: !!window.KPTUMobileMenu?.isOpen?.(), layout: window.KPTUMenuLayout?.current?.() || null, bar: window.KPTUMenuLayout?.phone?.()?.bar || null});
  root.querySelectorAll('.mobile-tabs button').forEach(button => {
    const own = mobileTabKey(button) === selected;
    button.classList.toggle('active', own);
    if (own) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  });
  return selected;
}
export const repaintMobileTabs = (root = document) => paintMobileTabs(root, {});
if (typeof window !== 'undefined') {
  window.KPTUMobileTabs = {paint: paintMobileTabs, repaint: repaintMobileTabs, selected: selectedMobileTab};
  // 라우터가 먼저 떠서 이미 한 번 화면을 정했다면, 이 모듈이 뜬 지금 다시 그려 달라고 한다(순서가 어느 쪽이어도 같은 결과).
  window.KPTURouter?.syncNavigation?.();
}
