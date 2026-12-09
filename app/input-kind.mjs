// UI-PC줄⋯없앰(S73-137, 2026-12-01 사용자 결정 "그냥 pc에선 우클릭하면 되니깐 없애든지" → CC 제안 "ㄱ"): 줄 끝 ⋯(줄 메뉴 단추)를
// 그릴지 정하는 공용 판정 한 곳.
// PCM2(2026-12-09 16:21 사용자 결정 "2번 대신 꾹누르면 우클릭으로 작동 (선택이랑 겹치는 경우 있으면 대안제시)", 조사 #3507의 ②):
// **넓은 화면(PC 크기, 761px~ — 우클릭 앱 메뉴·두 칸 화면과 같은 PC/폰 경계)이면 줄 ⋯를 그리지 않는다.** 그 대신 메뉴로 가는 길은
//  · 마우스·터치패드가 있으면 우클릭·Shift+F10·메뉴 키,
//  · 꾹 누르기 = 메뉴인 줄(row-menu.js bindRowMenuInput)은 손가락 꾹 누르기,
//  · 꾹 누르기 = 고르기인 줄(업무 자료·파일·노트·저장한 글)은 고른 뒤 고르기 막대 [메뉴](select-bar.js bindSelectBarMenu).
// PCM3(2026-12-09 사용자 결정, 대안 ① "꾹 누르기 = 고르기 그대로 + 고른 뒤 아래 막대에 [메뉴]"): PCM2가 남겼던 예외(마우스 없는 펼친 폴드에서
// 꾹 누르기가 고르기인 줄은 ⋯를 남김)를 없앴다 — 막대 [메뉴]가 그 줄 메뉴로 가는 길이 되었기 때문(결정 장부 C6·C11 겹침 표).
// PCM4(검증 VF44 뒤 전체 시험): 그 예외 없앰은 '손가락으로 메뉴에 갈 길이 있는 줄'에만 맞다. 그런 길이 없는 줄(노트 보드 목록 줄 — 꾹 누르기 = 끌기,
// [파일] 고정 줄·두 칸 나무 줄 — 고를 수 없음)까지 ⋯를 없애 마우스 없는 넓은 화면에서 메뉴로 갈 길이 사라졌다. 그래서 줄이 손가락 길을 밝힌다:
// touchPath = 꾹 누르기 = 메뉴(bindRowMenuInput)이거나 꾹 눌러 고른 뒤 막대 [메뉴](bindSelectBarMenu)가 그 줄 메뉴를 여는 줄. 그런 줄만 마우스 없는
// 넓은 화면에서도 ⋯가 없고, 나머지는 마우스·터치패드가 있을 때만 ⋯가 없다(PCM2의 holdMenu와 같은 자리, 막대 [메뉴]까지 넓힌 이름).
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
// 화면 없이 시험: 줄 ⋯를 그리는가. wide = 넓은 화면, anyFine = 마우스·터치패드가 하나라도 있음, touchPath = 그 줄에 손가락 메뉴 길이 있음(위).
export const rowDotsFrom = ({wide, mouse, anyTouch, anyFine, touchPath = false} = {}) =>
  (wide ? !(anyFine || mouse || touchPath) : !mouseOnlyFrom({mouse, anyTouch}));
const mq = q => (typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(q).matches : false);
// 지금 이 기기가 마우스만 있는 기기인가(좁은 창에서도 우클릭 = 앱 메뉴). 그릴 때마다 묻는다.
export const mouseOnly = () => mouseOnlyFrom({mouse: mq(MOUSE_QUERY), anyTouch: mq(ANY_TOUCH_QUERY)});
// 넓은 화면인가(PC 크기).
export const wideScreen = () => mq(WIDE_QUERY);
// 마우스·터치패드가 하나라도 있는가(터치 노트북 포함 — 우클릭 길이 있다).
export const anyMouse = () => mq(ANY_FINE_QUERY) || mq(MOUSE_QUERY);
// 줄 ⋯를 그리는가 — 그리는 곳은 이 한 줄로 묻는다. touchPath: 그 줄에 손가락 메뉴 길(꾹 누르기 = 메뉴 또는 고른 뒤 막대 [메뉴])이 있는가.
export const rowDotsShown = ({touchPath = false} = {}) =>
  rowDotsFrom({wide: wideScreen(), mouse: mq(MOUSE_QUERY), anyTouch: mq(ANY_TOUCH_QUERY), anyFine: mq(ANY_FINE_QUERY), touchPath});
