// UI-PC줄⋯없앰(S73-137, 2026-12-01 사용자 결정 "그냥 pc에선 우클릭하면 되니깐 없애든지" → CC 제안 "ㄱ"): 줄 끝 ⋯(줄 메뉴 단추)를
// 그릴지 정하는 공용 판정 한 곳. 기준은 화면 폭이 아니라 '주 입력이 마우스인가'다 — 펼친 폴드(673~884px)는 폭이 PC 모양이어도 손가락이라
// 우클릭이 없으니 ⋯가 있어야 하고, 좁은 PC 창은 폭이 좁아도 마우스라 우클릭이 있다.
//
// 마우스 기기 = 주 입력이 마우스(hover:hover · pointer:fine)이고, 손가락 입력이 하나도 없다(any-pointer:coarse 아님).
//  · 터치 노트북(마우스·터치패드 + 터치 화면): 손가락으로 줄을 꾹 누르면 우클릭 메뉴가 아니라 고르기(C6)라 ⋯ 말고는 손가락 메뉴 길이 없다
//    → 손가락 입력이 하나라도 있으면 ⋯를 그린다(마우스 쪽은 우클릭도 그대로 된다).
//  · 키보드·마우스를 붙인 폴드·태블릿: 주 입력은 여전히 화면(손가락)이라 any-pointer:coarse → ⋯ 그대로.
// 화면을 연 뒤 입력 방식이 바뀌면(마우스를 꽂음·뺌) 지금 그려진 줄은 그대로 두고 다음에 그릴 때 따른다(화면 한 번에 그리기 — 열린 화면의
// 줄을 나중에 덮어쓰지 않는다). 어느 쪽이든 우클릭·Shift+F10·메뉴 키 길은 늘 있어 그 사이에도 메뉴를 못 여는 일은 없다.
export const MOUSE_QUERY = '(hover:hover) and (pointer:fine)';
export const ANY_TOUCH_QUERY = '(any-pointer:coarse)';
// 화면 없이 시험: {mouse: MOUSE_QUERY 맞음, anyTouch: ANY_TOUCH_QUERY 맞음} → 줄 ⋯를 그리지 않는가.
export const mouseOnlyFrom = ({mouse, anyTouch} = {}) => !!mouse && !anyTouch;
const mq = q => (typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(q).matches : false);
// 지금 이 기기가 마우스 기기인가(줄 ⋯를 그리지 않는가). 그릴 때마다 묻는다.
export const mouseOnly = () => mouseOnlyFrom({mouse: mq(MOUSE_QUERY), anyTouch: mq(ANY_TOUCH_QUERY)});
// 줄 ⋯를 그리는가 — 그리는 곳은 이 한 줄로 묻는다.
export const rowDotsShown = () => !mouseOnly();
