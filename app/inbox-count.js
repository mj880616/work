// HOME-점잊지말기만(2026-11-29 사용자 결정 "이제 잊지 말기 밖에 없어"): '잊지 말기' 처리 전 줄 수를 세는 곳은 여기 한 곳이다.
// 홈 점·PC 메뉴 '홈' 숫자(home-summary.js)와 잊지 말기 목록(forget-list.js openCount)이 같은 함수 forgetOpenCount를 부른다.
// 세는 것 = 잊지 말기 목록(forget-list.js items())이 처리 전 줄로 그리는 출처뿐:
//   처리 전 제안(텔레그램 요청 포함, 이미 할 일로 만든 제목은 뺌) · 가족 제안(가족 기능이 있을 때) · 처리 전 소식(통화·텔레그램 기능이 있을 때)
//   · 미분류 업데이트 줄(보류한 것은 빼고 — 목록의 업데이트 줄과 같은 visibleNotes 'unclassified').
// 남이 하기로 한 일(약속 줄)은 세지 않는다. 목록에 없는 출처는 여기서도 세지 않는다 — 목록에서 출처를 빼면 이 함수에서도 같이 뺀다.
import {readBasket, visibleNotes} from './basket-data.js';
import {readOpenCandidates, notPlanned} from './todo-radar-data.js';
import {openNews} from './forget-news-data.js';

// 미분류 업데이트 줄 수: 잊지 말기 목록 업데이트 줄(basket.js updateItems)과 같은 판정.
export const unsortedUpdates = (notes, links, docs = []) => visibleNotes(notes || [], links || [], 'unclassified', docs || []).length;
// 처리 전 제안 줄: status open, 이미 할 일로 만든 제목은 뺀다(todo-radar 결정 5). 목록이 그리는 줄과 같은 거르기.
export const openCandidates = (rows, taskTitles = []) => notPlanned((rows || []).filter(r => r?.status === 'open'), taskTitles);
// 순수: 목록 재료 → 처리 전 줄 수. 제안·업데이트를 모르면 null(표시를 내린다). family·news는 기능이 없거나 못 읽으면 null(0으로 셈).
export function forgetOpenCount({candidates, taskTitles = [], family = null, news = null, newsPicks = true, updates} = {}) {
  if (!Array.isArray(candidates) || !Number.isInteger(updates) || updates < 0) return null;
  return openCandidates(candidates, taskTitles).length + (Array.isArray(family) ? family.length : 0)
    + (Array.isArray(news) ? openNews(news, newsPicks).length : 0) + updates;
}
// 홈이 세는 재료 중 두 읽기(잊지 말기 업데이트 줄 + 제안 줄). PERF-첫로딩 요청 합치기(S48-59): 홈이 업무일지의 같은 읽기와 함께 시작하므로
// runtime single flight가 같은 주소를 한 번만 보낸다.
export const readInboxParts = (rt = window.KPTURuntime) => Promise.all([readBasket(rt), readOpenCandidates(rt)]);
// 두 읽기(parts) + 가족·소식 줄로 forgetOpenCount. 제안 표가 아직 없으면 0줄, 어느 읽기든 실패하면 null.
// parts: readInboxParts로 미리 시작한 읽기(빼야 할 할 일 제목은 나중에야 알므로).
export async function readForgetCount(rt = window.KPTURuntime, {taskTitles = [], parts = null, family = null, news = null} = {}) {
  try {
    const [basket, open] = await (parts || readInboxParts(rt));
    if (!open.missing && !open.ok) return null;
    return forgetOpenCount({candidates: open.missing ? [] : open.rows, taskTitles, family, news: news?.rows || null, newsPicks: !!news?.picks,
      updates: unsortedUpdates(basket.notes, basket.links, basket.docs)});
  } catch { return null; }
}
