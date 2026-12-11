// RTB2(2026-12-10 사용자 결정, 요청 이슈 3992 "D안 + 고르기는 C안처럼 제목에서"): [읽기] 칸 화면(읽을 거리·추천·아스날·저장한 글)의
// 아래 떠 있는 막대 [읽을 거리 · 저장한 글 · 밑줄 · 메모]와 머리 제목 고르기 창 [전체 · 추천 · 아스날]의 유일한 그리는 주인.
// - 뜻(칸 목록·눌린 칸·갈 곳·기능 키로 빼기)은 read-bar-model.mjs 한 곳. 제목 단추는 topbar-actions.js가 read-title.js 마디로 그린다(누르면 여기서 창을 연다).
// - 막대는 공용 ⑤ 보기 바꾸기(.ds-seg)이고, 자리는 노트 보기 막대와 같은 공용 전환 줄 규칙(ui-standard.css — 폰·펼친 폴드 하단바 바로 위 가운데).
//   막대 요소 하나를 지금 보이는 읽기 화면 칸 안으로 옮겨 둔다(칸이 숨으면 같이 숨는다 — 따로 보이기 판정 없음).
// - RBP1(2026-12-10 사용자 "pc에서 하단 탭을 보여주면 어떡해"): 막대는 폰 틀(760px 이하 — 하단바가 있는 폭, 펼친 폴드 포함)에만 둔다.
//   PC 틀(761px~)은 왼쪽 메뉴 [읽기] 아래 줄 넷(RLN1)이 같은 일을 하므로 막대를 화면에 넣지 않는다(숨김이 아니라 문서에서 뺀다 — menu-sub-tabs.js와 같은 기준·같은 방식).
//   창 폭이 바뀌면(폴드 펼침·창 크기) 같은 판정으로 넣고 뺀다.
// - 누르기: [읽을 거리] = 마지막으로 고른 읽을 거리 칸(화면 메모리), [저장한 글]·[밑줄]·[메모] = 저장한 글 화면의 그 보기. 다른 화면이면 라우터 한 걸음
//   (뒤로가기 = 앞 화면), 저장한 글 안 보기 바꾸기는 주소 칸만 고친다(기록 칸을 늘리지 않음 — 저장한 글 보기 규칙 그대로). 좌우 밀기로 옮기지 않는다(RSW1).
// - 옛 주소(?view=recs·arsenal·reading&tab=marks …)는 라우터 화면 이름이 그대로라 새 자리(그 칸이 눌린 막대·그 이름 제목)로 열린다.
// 서버 기능 목록은 loader-v2.js가 첫 그리기 전에 받아 둔 답을 쓴다(menu-sub-tabs.js와 같은 규칙, 없으면 null = 빼지 않음). 기기 저장 없음.
import {barItems, barOf, targetOf, feedPicks, isReadView, isFeedView} from './read-bar-model.mjs';
import {readingTab} from './read-title.js';
import {createAnchoredMenu} from './anchored-menu.js';

const boot = globalThis.__KPTU_CUSTOM_WORDS__;
const got = boot && typeof boot.then === 'function' ? await boot.catch(() => null) : null;
const features = Array.isArray(got?.features) ? got.features : null;

// 폰 틀 판정: 앱 틀(하단바 ↔ 왼쪽 메뉴)의 경계 — menu-sub-tabs.js·org-overview.js와 같은 값.
const PHONE = window.matchMedia('(max-width:760px)');
const PANEL = Object.freeze({outside: 'outsideView', recs: 'recsView', reading: 'readingView', arsenal: 'arsenalView'});
// 막대를 둘 칸: 화면 칸 안. 읽을 거리는 글 칸 상태(data-detail)를 가진 #outsideRoot 안 — 좁은 폰에서 글을 열면 CSS가 같은 칸 상태로 막대를 둔다/뺀다(now.css).
const hostOf = (view, panel) => (view === 'outside' ? panel.querySelector('#outsideRoot') || panel : panel);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
let lastFeed = ''; // 마지막으로 본 읽을 거리 칸(화면 메모리만)

const bar = document.createElement('nav');
bar.className = 'rd-bar ds-seg';
bar.dataset.readBar = '';
bar.setAttribute('aria-label', '읽기');

/** 막대 안쪽(시험이 같은 글자를 본다). */
export const barHtml = (current, feats = features) => barItems(feats).map(item =>
  `<button type="button" class="ds-seg-btn" data-read-bar-item="${esc(item.id)}" aria-pressed="${item.id === current}">${esc(item.label)}</button>`).join('');

function place(view = window.KPTURouter?.current) {
  // PC 틀이면 막대를 두지 않는다(왼쪽 메뉴 하위 줄이 맡는다). 폰 틀에서 넣어 둔 막대가 있으면 뺀다.
  // 마지막으로 본 읽을 거리 칸은 폭과 관계없이 기억한다(왼쪽 메뉴 '읽을 거리' 줄도 같은 길 go()로 그 칸을 연다).
  if (isFeedView(view)) lastFeed = view;
  if (!PHONE.matches) { bar.remove(); return; }
  if (!isReadView(view)) return;
  const panel = document.getElementById(PANEL[view]);
  if (!panel) return;
  const host = hostOf(view, panel);
  const html = barHtml(barOf(view, view === 'reading' ? readingTab() : ''));
  if (bar.innerHTML !== html) {
    const had = bar.contains(document.activeElement) ? document.activeElement.dataset.readBarItem : '';
    bar.innerHTML = html;
    if (had) bar.querySelector(`[data-read-bar-item="${CSS.escape(had)}"]`)?.focus({preventScroll: true});
  }
  if (bar.parentElement !== host) host.append(bar);
}

function go(id) {
  const router = window.KPTURouter, cur = router?.current, to = targetOf(id, {lastFeed, features});
  if (!router || !to) return;
  if (to.view === 'reading') {
    if (cur === 'reading') { window.dispatchEvent(new CustomEvent('kptu:reading-tab', {detail: {tab: to.tab}})); return; }
    window.KPTUReadingTabAsk = to.tab || 'all';
    router.go('reading', {source: 'delegated'});
    return;
  }
  if (to.view !== cur) router.go(to.view, {source: 'delegated'});
}
// 누르기는 아래 막대와 PC 왼쪽 메뉴 [읽기] 하위 줄(topbar-actions.js가 같은 줄 목록으로 그리는 링크, RLN1)이 같은 길 하나.
// 링크는 새 탭·가운데 누르기면 브라우저에 맡기고(라우터 같은 규칙), 아니면 주소 이동 없이 이 길로.
document.addEventListener('click', event => {
  const b = event.target.closest?.('[data-read-bar-item]');
  if (!b || (b.matches('a[href]') && window.KPTURouter?.leaveToBrowser?.(event, b))) return;
  if (b.matches('a[href]')) event.preventDefault();
  go(b.dataset.readBarItem);
});

// 머리 제목 '읽을 거리 ▾' → 바로 [전체 · 추천 · 아스날] 고르기 창(누른 단추 아래 — 공용 작은 메뉴 부품, 바깥 누름·Esc·뒤로가기로 닫힘).
const menu = createAnchoredMenu({id: 'readPickMenu', className: 'topline-add-menu read-pick-menu', label: '읽을 거리 선택', historyKey: 'kptuReadPick', key: () => 'pick', boxWidth: 160,
  render: () => {
    const cur = window.KPTURouter?.current;
    return feedPicks(features).map(p => `<button type="button" class="row-act" data-read-pick-view="${esc(p.view)}" aria-pressed="${p.view === cur}">${esc(p.label)}</button>`).join('');
  },
  onAction: button => {
    const view = button.dataset.readPickView;
    if (view && view !== window.KPTURouter?.current) window.KPTURouter?.go(view, {source: 'delegated'});
  }});
document.addEventListener('click', event => {
  const b = event.target.closest?.('[data-read-pick]');
  if (!b) return;
  event.preventDefault();
  menu.open(b);
});

window.addEventListener('kptu:view-changed', event => place(event.detail?.view));
window.addEventListener('kptu:read-place', () => place());
PHONE.addEventListener?.('change', () => place());
place();
