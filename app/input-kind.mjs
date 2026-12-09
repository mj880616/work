// UI-PC줄⋯없앰(S73-137, 2026-12-01 사용자 결정 "그냥 pc에선 우클릭하면 되니깐 없애든지" → CC 제안 "ㄱ"): 줄 끝 ⋯(줄 메뉴 단추)를
// 그릴지 정하는 공용 판정 한 곳.
// PCM2(2026-12-09 16:21 사용자 결정 "2번 대신 꾹누르면 우클릭으로 작동 (선택이랑 겹치는 경우 있으면 대안제시)", 조사 #3507의 ②):
// **넓은 화면(PC 크기, 761px~ — 우클릭 앱 메뉴·두 칸 화면과 같은 PC/폰 경계)이면 줄 ⋯를 그리지 않는다.** 그 대신 메뉴로 가는 길은
//  · 마우스·터치패드가 하나라도 있으면(any-pointer:fine — 터치 노트북 포함) 우클릭·Shift+F10·메뉴 키,
//  · 그 줄이 '꾹 누르기 = 메뉴'를 켠 줄이면(holdMenu, row-menu.js bindHoldMenu) 손가락 꾹 누르기.
// 둘 다 없는 넓은 화면(마우스 없는 펼친 폴드에서 꾹 누르기가 이미 고르기(C6·P4)인 줄)은 ⋯를 남긴다 — 메뉴로 갈 길이 없어지면 안 되기 때문
// (겹침 표와 대안은 PR·결정 장부 C11).
// 좁은 화면(760px 이하)은 지금처럼 입력 방식으로 가른다: 마우스만 있는 기기(좁은 PC 창)는 ⋯ 없이 우클릭, 손가락 기기(폰)는 ⋯ 그대로.
// 화면을 연 뒤 폭·입력 방식이 바뀌면(창 크기·마우스 꽂음) 지금 그려진 줄은 그대로 두고 다음에 그릴 때 따른다(화면 한 번에 그리기 — 열린 화면의
// 줄을 나중에 덮어쓰지 않는다). 어느 쪽이든 우클릭·Shift+F10·메뉴 키 길은 늘 있어 그 사이에도 메뉴를 못 여는 일은 없다.
export const MOUSE_QUERY = '(hover:hover) and (pointer:fine)';
export const ANY_TOUCH_QUERY = '(any-pointer:coarse)';
export const ANY_FINE_QUERY = '(any-pointer:fine)';
// PC/폰 경계: context-menu.js WIDE·row-menu.js appMenuPoint·두 칸 화면과 같은 값(결정 장부 C11·X1의 '761px~').
export const WIDE_QUERY = '(min-width:761px)';
// 화면 없이 시험: {mouse: MOUSE_QUERY 맞음, anyTouch: ANY_TOUCH_QUERY 맞음} → 마우스만 있는 기기인가.
export const mouseOnlyFrom = ({mouse, anyTouch} = {}) => !!mouse && !anyTouch;
// 화면 없이 시험: 줄 ⋯를 그리는가. wide = 넓은 화면, anyFine = 마우스·터치패드가 하나라도 있음, holdMenu = 그 줄이 꾹 누르기 = 메뉴.
export const rowDotsFrom = ({wide, mouse, anyTouch, anyFine, holdMenu = false} = {}) =>
  wide ? !(anyFine || mouse || holdMenu) : !mouseOnlyFrom({mouse, anyTouch});
const mq = q => (typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(q).matches : false);
// 지금 이 기기가 마우스만 있는 기기인가(좁은 창에서도 우클릭 = 앱 메뉴). 그릴 때마다 묻는다.
export const mouseOnly = () => mouseOnlyFrom({mouse: mq(MOUSE_QUERY), anyTouch: mq(ANY_TOUCH_QUERY)});
// 넓은 화면인가(PC 크기).
export const wideScreen = () => mq(WIDE_QUERY);
// 마우스·터치패드가 하나라도 있는가(터치 노트북 포함 — 우클릭 길이 있다).
export const anyMouse = () => mq(ANY_FINE_QUERY) || mq(MOUSE_QUERY);
// 줄 ⋯를 그리는가 — 그리는 곳은 이 한 줄로 묻는다. holdMenu: 그 줄이 꾹 누르기 = 메뉴(bindHoldMenu)를 켰는가.
export const rowDotsShown = ({holdMenu = false} = {}) =>
  rowDotsFrom({wide: wideScreen(), mouse: mq(MOUSE_QUERY), anyTouch: mq(ANY_TOUCH_QUERY), anyFine: mq(ANY_FINE_QUERY), holdMenu});
