// HOME-점잊지말기만(2026-11-29 사용자 결정 "이제 잊지 말기 밖에 없어"): '잊지 말기' 처리 전 줄 수를 세는 곳은 여기 한 곳이다.
// 홈 점·PC 메뉴 '홈' 숫자(home-summary.js)와 잊지 말기 목록(forget-list.js openCount)이 같은 함수 forgetOpenCount를 부른다.
// 세는 것 = 잊지 말기 목록(forget-list.js items())이 처리 전 줄로 그리는 출처뿐:
//   다가오는 것(일정 준비 + 곧 기한 할 일, FW111-4a) · 가족 제안(가족 기능이 있을 때) · 미분류 업데이트 줄(보류한 것은 빼고 — 목록의 업데이트 줄과 같은 visibleNotes 'unclassified').
// FORGETWORK(2026-12-14 사용자 결정, 요청 4411): 업무 쪽 잊지 말기 제안(챙길 것·텔레그램 요청 후보, 통화·텔레그램 소식)은 목록에서 뺐으므로
//   여기서도 세지 않는다(서버 표의 쌓인 줄은 그대로). 목록에 없는 출처는 여기서도 세지 않는다 — 목록에서 출처를 빼면 이 함수에서도 같이 뺀다.
import {readBasket, visibleNotes} from './basket-data.js';

// 미분류 업데이트 줄 수: 잊지 말기 목록 업데이트 줄(basket.js updateItems)과 같은 판정.
export const unsortedUpdates = (notes, links, docs = []) => visibleNotes(notes || [], links || [], 'unclassified', docs || []).length;
// 순수: 목록 재료 → 처리 전 줄 수. 업데이트를 모르면 null(표시를 내린다). family는 기능이 없거나 못 읽으면 null(0으로 셈).
// FW111-4a: upcoming = '다가오는 것' 줄 수(forget-upcoming-model.mjs upcomingCount, 모르면 null → 0으로 셈).
// FORGETWORK ①-c: waiting = '기다리는 것' 중 기다림이 끝난(지난) 줄 수(forget-waiting-model.mjs waitingLateCount, 모르면 null → 0으로 셈). 아직인 줄은 세지 않는다.
export function forgetOpenCount({family = null, updates, upcoming = null, waiting = null} = {}) {
  if (!Number.isInteger(updates) || updates < 0) return null;
  const n = v => (Number.isInteger(v) && v > 0 ? v : 0);
  return (Array.isArray(family) ? family.length : 0) + updates + n(upcoming) + n(waiting);
}
// 홈이 세는 재료 중 잊지 말기 업데이트 줄 읽기. PERF-첫로딩 요청 합치기(S48-59): 홈이 업무일지의 같은 읽기와 함께 시작하므로
// runtime single flight가 같은 주소를 한 번만 보낸다.
export const readInboxParts = (rt = window.KPTURuntime) => readBasket(rt);
// 업데이트 읽기(parts) + 가족 줄로 forgetOpenCount. 읽기가 실패하면 null.
// parts: readInboxParts로 미리 시작한 읽기.
export async function readForgetCount(rt = window.KPTURuntime, {parts = null, family = null, upcoming = null, waiting = null} = {}) {
  try {
    const basket = await (parts || readInboxParts(rt));
    return forgetOpenCount({family, updates: unsortedUpdates(basket.notes, basket.links, basket.docs), upcoming, waiting});
  } catch { return null; }
}
