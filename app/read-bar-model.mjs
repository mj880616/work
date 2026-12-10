// RTB2(2026-12-10 사용자 결정, 요청 이슈 3992 "D안 + 고르기는 C안처럼 제목에서"): [읽기] 칸의 아래 떠 있는 막대·머리 제목 고르기의 순수 계산.
// DOM·네트워크 없음(node --test로 시험). 그리기는 read-bar.js(아래 막대·고르기 창)와 read-title.js(머리 제목 단추) 둘이 이 결과대로만 한다.
// - 아래 막대 한 줄: [읽을 거리 · 저장한 글 · 밑줄 · 메모]. 맨 위 하위 탭 줄([읽을 거리·추천·저장한 글·아스날])은 없다(menu-model.mjs bottomBar).
// - '읽을 거리' 안에서 [전체 · 추천 · 아스날]을 고른다: 머리 제목 '읽기' 옆 작은 '전체 ▾'를 누르면 바로 고르기 창. 고른 것이 그 자리에 보인다('추천 ▾', RLB1).
// - 밑줄·메모 = 내가 남긴 것 모아 보기(읽을 거리·저장한 글 어디서 남겼든) — 저장한 글 화면(reading)의 밑줄·메모 보기 한 곳이 그린다.
// - 라우터 화면 이름·주소(?view=outside|recs|reading|arsenal, reading ?tab=marks|memos)는 그대로라 옛 주소·뒤로가기가 그대로 새 자리로 열린다.
// RLN1(2026-12-10, 요청 4014): 막대 칸 목록·눌린 칸은 메뉴 표의 [읽기] 줄 목록(menu-model.mjs navRowsOf·navRowAt) 한 곳 — PC 왼쪽 하위 줄과 같은 목록.
import {subsOf, navRowsOf, navRowAt} from './menu-model.mjs';

// 읽을 거리 안 고르기(라우터 화면 이름 → 보이는 이름). 전체 = 읽을 거리 화면(outside).
const PICK_LABEL = Object.freeze({outside: '전체', recs: '추천', arsenal: '아스날'});
export const FEED_VIEWS = Object.freeze(Object.keys(PICK_LABEL));
export const READ_VIEWS = Object.freeze([...FEED_VIEWS, 'reading']);
export const isReadView = view => READ_VIEWS.includes(view);
export const isFeedView = view => FEED_VIEWS.includes(view);

/** 이 사람이 고를 수 있는 읽을 거리 칸(서버 기능 목록으로 빼기 — 메뉴 표 subsOf 한 곳). features null = 모름(빼지 않음). */
export const feedPicks = (features = null) => subsOf('read', features).filter(s => isFeedView(s.view)).map(s => ({view: s.view, label: PICK_LABEL[s.view]}));

/** 아래 막대 칸 = 메뉴 표 [읽기] 줄 목록. 읽을 거리 칸은 고를 칸이 하나라도 있을 때만(운영자 기능이 없는 사람은 [저장한 글 · 밑줄 · 메모]). */
export const barItems = (features = null) => navRowsOf('read', features).map(r => ({id: r.id, label: r.label}));

/** 지금 화면(view)·저장한 글 보기(tab) → 아래 막대에서 눌려 있는 칸. 읽기 화면이 아니면 null. */
export const barOf = (view, tab = '') => (isReadView(view) ? navRowAt('read', view, tab || '') : null);

/** 아래 막대 칸 → 갈 곳 {view, tab}. feed = 마지막으로 고른 읽을 거리 칸(없거나 이 사람에게 없으면 첫 칸). */
export function targetOf(id, {lastFeed = '', features = null} = {}) {
  if (id === 'feed') {
    const picks = feedPicks(features);
    const hit = picks.find(p => p.view === lastFeed) || picks[0];
    return hit ? {view: hit.view, tab: null} : null;
  }
  if (id === 'saved') return {view: 'reading', tab: null};
  if (id === 'marks' || id === 'memos') return {view: 'reading', tab: id};
  return null;
}

/** 머리 제목. RLB1(2026-12-10 사용자 결정, 요청 4014 "머리 제목은 네 화면 모두 '읽기' 고정, 읽을 거리 화면만 옆에 작은 '전체 ▾'"):
 *  글자는 늘 '읽기'(text), 읽을 거리 칸(전체·추천·아스날)에서만 옆 작은 고르기 단추(pick = 고른 이름). 저장한 글·밑줄·메모는 pick 없음(막대가 그 칸을 보인다). */
export function titleOf(view) {
  if (isFeedView(view)) return {text: '읽기', pick: PICK_LABEL[view]};
  if (view !== 'reading') return null;
  return {text: '읽기', pick: ''};
}
