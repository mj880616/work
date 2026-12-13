// EDGRIP2 노트 편집기 줄 손잡이 양쪽(요청 4326, 2026-12-13 사용자 결정 "왼쪽 오른쪽 양쪽 선택해서 켜고 끄고"): 폰 줄 손잡이를 어느 쪽에 둘지의 뜻(화면 없음, 시험 가능).
// 기본은 양쪽. 끈 쪽만 서버 화면 기억 view_prefs.ed_grips_off(끈 쪽 이름 배열 'left'·'right', 겹침 없이 1~2개, 없으면 양쪽 켬)에 둔다. 모든 기기 같음, 기기 저장 없음.
// 모양은 DB 검사(migration 20261213110000_profile_view_prefs_ed_grips_off)와 같다. 적용 전에는 쓰기가 400이라 rejectable로 되돌리고 이번 접속만 기억한다.
export const GRIP_SIDES = Object.freeze(['left', 'right']);
export const GRIP_SIDE_LABEL = Object.freeze({left: '왼쪽', right: '오른쪽'});
// 서버 값 → 끈 쪽 목록(아는 쪽만, 같은 쪽 한 번. 모양이 틀리면 빈 목록 = 양쪽 켬).
export function offSides(value) {
  if (!Array.isArray(value)) return [];
  return GRIP_SIDES.filter(s => value.includes(s));
}
// 서버 값이 DB 검사와 같은 모양인가(view-prefs.js 쓰기 검사).
export const gripsOffOk = value => Array.isArray(value) && value.length >= 1 && value.length <= GRIP_SIDES.length
  && new Set(value).size === value.length && value.every(s => GRIP_SIDES.includes(s));
// 끈 쪽 목록 → 켠 쪽 {left, right}.
export const sidesOn = value => { const off = offSides(value); return {left: !off.includes('left'), right: !off.includes('right')}; };
// 한 쪽을 켜거나 끈 새 끈 쪽 목록. 모르는 쪽이면 그대로.
export function toggledSide(value, side, on) {
  const now = offSides(value);
  if (!GRIP_SIDES.includes(side)) return now;
  return GRIP_SIDES.filter(s => (s === side ? !on : now.includes(s)));
}
export const savedOffSides = list => (list.length ? list : null); // 둘 다 켬 = 기본이라 칸을 지운다(null)
