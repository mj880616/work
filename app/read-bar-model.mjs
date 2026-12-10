// RTB2(2026-12-10 사용자 결정, 요청 이슈 3992 "D안 + 고르기는 C안처럼 제목에서"): [읽기] 칸의 아래 떠 있는 막대·머리 제목 고르기의 순수 계산.
// DOM·네트워크 없음(node --test로 시험). 그리기는 read-bar.js(아래 막대·고르기 창)와 read-title.js(머리 제목 단추) 둘이 이 결과대로만 한다.
// - 아래 막대 한 줄: [읽을 거리 · 저장한 글 · 밑줄 · 메모]. 맨 위 하위 탭 줄([읽을 거리·추천·저장한 글·아스날])은 없다(menu-model.mjs bottomBar).
// - '읽을 거리' 안에서 [전체 · 추천 · 아스날]을 고른다: 머리 제목 '읽을 거리 ▾'를 누르면 바로 고르기 창. 고른 것이 제목에 보인다('추천 ▾').
// - 밑줄·메모 = 내가 남긴 것 모아 보기(읽을 거리·저장한 글 어디서 남겼든) — 저장한 글 화면(reading)의 밑줄·메모 보기 한 곳이 그린다.
// - 라우터 화면 이름·주소(?view=outside|recs|reading|arsenal, reading ?tab=marks|memos)는 그대로라 옛 주소·뒤로가기가 그대로 새 자리로 열린다.
import {subsOf} from './menu-model.mjs';

// 읽을 거리 안 고르기(라우터 화면 이름 → 보이는 이름). 전체 = 읽을 거리 화면(outside).
const PICK_LABEL = Object.freeze({outside: '전체', recs: '추천', arsenal: '아스날'});
export const FEED_VIEWS = Object.freeze(Object.keys(PICK_LABEL));
export const READ_VIEWS = Object.freeze([...FEED_VIEWS, 'reading']);
export const isReadView = view => READ_VIEWS.includes(view);
export const isFeedView = view => FEED_VIEWS.includes(view);

/** 이 사람이 고를 수 있는 읽을 거리 칸(서버 기능 목록으로 빼기 — 메뉴 표 subsOf 한 곳). features null = 모름(빼지 않음). */
export const feedPicks = (features = null) => subsOf('read', features).filter(s => isFeedView(s.view)).map(s => ({view: s.view, label: PICK_LABEL[s.view]}));

/** 아래 막대 칸. 읽을 거리 칸은 고를 칸이 하나라도 있을 때만(운영자 기능이 없는 사람은 [저장한 글 · 밑줄 · 메모]). */
export function barItems(features = null) {
  const items = [];
  if (feedPicks(features).length) items.push({id: 'feed', label: '읽을 거리'});
  items.push({id: 'saved', label: '저장한 글'}, {id: 'marks', label: '밑줄'}, {id: 'memos', label: '메모'});
  return items;
}

/** 지금 화면(view)·저장한 글 보기(tab) → 아래 막대에서 눌려 있는 칸. 읽기 화면이 아니면 null. */
export function barOf(view, tab = '') {
  if (isFeedView(view)) return 'feed';
  if (view !== 'reading') return null;
  return tab === 'marks' || tab === 'memos' ? tab : 'saved';
}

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

/** 머리 제목. 읽을 거리 칸은 고르기 단추(pick: true) — 전체면 '읽을 거리', 아니면 고른 이름. 나머지는 그 이름(고르기 없음). */
export function titleOf(view, tab = '') {
  if (isFeedView(view)) return {text: view === 'outside' ? '읽을 거리' : PICK_LABEL[view], pick: true};
  if (view !== 'reading') return null;
  return {text: tab === 'marks' ? '밑줄' : tab === 'memos' ? '메모' : '저장한 글', pick: false};
}
