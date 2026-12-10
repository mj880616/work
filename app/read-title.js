// RTB2(2026-12-10 사용자 결정, 요청 3992): [읽기] 화면의 머리 제목 한 칸을 만드는 부품. 그리는 주인은 topbar-actions.js 하나(폰 앱 머리 줄 이름 칸,
// PC 맨 위 위치 줄 마지막 칸)이고, 이 파일은 그 칸에 넣을 마디만 만든다(뜻은 read-bar-model.mjs titleOf 한 곳).
// - 읽을 거리 칸(전체·추천·아스날): 단추 '읽을 거리 ▾'(고른 것이면 '추천 ▾'). 누르면 read-bar.js가 바로 아래에 [전체 · 추천 · 아스날] 고르기 창을 연다.
// - 저장한 글·밑줄·메모: 글자만(고르기 없음).
// ▾는 CSS(.read-title-pick::after)라 글자(textContent — 화면 이름을 읽는 곳들)는 이름 그대로다.
import {titleOf, isReadView} from './read-bar-model.mjs';

/** 저장한 글 화면의 지금 보기(주소 ?tab= — reading.js setFilter가 적는 한 곳). */
export const readingTab = () => String(window.KPTURouter?.place?.('reading')?.tab || '');

/** 읽기 화면이면 제목 {text, pick}, 아니면 null. */
export const readTitle = view => (isReadView(view) ? titleOf(view, view === 'reading' ? readingTab() : '') : null);

/** 제목 마디(단추 또는 글자). page: PC 위치 줄의 '지금 화면' 표시(aria-current). */
export function readTitleNode(title, {page = false} = {}) {
  if (!title?.pick) {
    const s = document.createElement('span');
    s.textContent = title?.text || '';
    if (page) s.setAttribute('aria-current', 'page');
    return s;
  }
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'read-title-pick';
  b.dataset.readPick = '';
  b.setAttribute('aria-haspopup', 'true');
  b.setAttribute('aria-expanded', 'false');
  b.setAttribute('aria-controls', 'readPickMenu');
  if (page) b.setAttribute('aria-current', 'page');
  b.textContent = title.text;
  return b;
}
