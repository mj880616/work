// PF2-요약표빠르게: 요약표 첫 칸(양식 묶음) 계산 한 곳. 입력은 '양식의 내 줄' {area(첫 칸), task(세부 과제 칸)} 목록뿐이다.
// - 한글 파일을 연 쪽(weekly-hwpx/draft.mjs areaGroups)은 바탕에서 내 줄을 뽑아 이 함수를 부른다.
// - 사업 관리·주간 보고 요약표는 바탕 파일을 내려받기 전에, 서버에 이미 있는 그 주 첫 초안 칸(draft.proposed, 열쇠 = '첫 칸›세부 과제')에서
//   같은 내 줄 목록을 읽어 이 함수를 부른다(savedRows). 같은 줄 목록이면 같은 묶음이다 — 계산이 둘로 갈라지지 않는다.
// 가벼운 모듈(한글 파일 부품을 부르지 않음). 글은 로그에 쓰지 않는다. 브라우저 저장소 없음.
import {sameName, splitSummaryKey} from './weekly-cell-names.mjs';

// 양식에 자리가 없는 사업영역의 고른 자리(places: Map 또는 객체, 열쇠 = 사업영역 이름) → {area, task} 또는 null.
export function placeOf(places, area) {
  if (!places) return null;
  const list = places instanceof Map ? [...places] : Object.entries(places);
  const hit = list.find(([k]) => sameName(k, area))?.[1];
  return hit && String(hit.area ?? '').trim() && String(hit.task ?? '').trim() ? {area: String(hit.area).trim(), task: String(hit.task).trim()} : null;
}

// mine: 양식의 내 줄(표 순서) [{area, task}] — 앱이 더한 빈 줄은 넣지 않는다. names: 내 사업영역 이름(순서대로).
// 반환: Map(사업영역 이름 → 양식 첫 칸 이름) 또는 null(내 줄이 없음·첫 칸이 모두 사업영역 이름 그대로 — 화면은 지금 모양).
export function groupsOfRows(mine, names, {places = null} = {}) {
  const rows = (mine ?? []).map(r => ({area: String(r?.area ?? '').trim(), task: String(r?.task ?? '')}));
  if (!rows.length) return null;
  const out = new Map();
  for (const raw of names ?? []) {
    const area = String(raw ?? '').trim();
    if (!area || out.has(area)) continue;
    const pick = placeOf(places, area);
    const hit = rows.find(e => sameName(e.area, area) && sameName(e.task, area))
      ?? rows.find(e => sameName(e.task, area))
      ?? rows.find(e => sameName(e.area, area))
      ?? (pick ? rows.find(e => sameName(e.area, pick.area) && sameName(e.task, pick.task)) : null);
    if (hit && hit.area) out.set(area, hit.area);
  }
  return [...out].some(([area, group]) => !sameName(area, group)) ? out : null;
}

// 서버에 있는 그 주 첫 초안 칸(readProposed 결과) → 양식의 내 줄 목록. 그 초안이 지금 바탕 파일(docId)에서 만든 것일 때만 —
// 다른 바탕(다른 파일·개인본·파일 올리기)에서 만든 초안이면 null(부르는 쪽이 바탕을 열어 계산한다).
export function savedRows(proposed, docId) {
  if (!proposed || !docId || proposed.base?.document_id !== String(docId)) return null;
  return proposedRows(proposed);
}
// 지난주에 Web2가 만들어 확정한 파일이 이번 주 바탕일 때: 그 파일의 내 줄은 지난주 초안 칸 열쇠 그대로다(앱이 더한 빈 줄은 어느 쪽이든 묶음에 영향 없음).
// prev = 지난주 draft(서버 그대로), prevProposed = 그 draft 의 readProposed 결과. 확정 파일 id 가 지금 바탕 파일(docId)과 같을 때만.
export function confirmedRows(prev, prevProposed, docId) {
  if (!prev || !docId || String(prev.confirmed?.document_id ?? '') !== String(docId)) return null;
  return proposedRows(prevProposed);
}
// 첫 초안 칸 → 내 줄 목록(표 순서, 같은 열쇠는 한 번). 앱이 더한 빈 줄(세부 과제 칸 없음, 열쇠 '사업영역›')은 양식 줄이 아니므로 뺀다.
export function proposedRows(proposed) {
  if (!proposed || !Array.isArray(proposed.cells)) return null;
  const rows = [], seen = new Set();
  for (const c of proposed.cells) {
    if (c?.section !== 'summary' || seen.has(c.key)) continue;
    seen.add(c.key);
    const [area, task] = splitSummaryKey(c.key);
    if (!String(task).trim()) continue;
    rows.push({area, task});
  }
  return rows;
}
