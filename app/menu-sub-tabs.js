// NAV-파일·읽기합침(2026-11-28·11-29 사용자 결정): 폰(760px 이하, 펼친 폴드 포함)에서 [파일]·[읽기] 메뉴 칸 안 하위 화면을 오가는 줄의 유일한 renderer.
// PC(761px~)는 왼쪽 메뉴 칸 아래 하위 줄(.nav-sub, topbar-actions.js)이 맡으므로 이 줄을 화면에 두지 않는다([일정]의 [달력|할 일|하루 기록] 전환이 PC에서 없는 것과 같다).
// 뜻(하위 줄 목록·운영자 기능 줄 빼기)은 menu-model.mjs subsOf 한 곳. 단추는 공용 ⑤ 보기 바꾸기(.ds-seg)이고 data-view라서, 누르기·처음 받기 기다림·주소·뒤로가기는
// 라우터(app-router.js)와 loader-v2.js의 [data-view] 길 그대로다(뒤로가기 = 이전 하위 화면).
// 자리: 그 화면 칸 맨 위 첫 줄([조직·사업] 큰 탭 줄과 같은 자리). 아래 전환 줄 자리는 저장한 글 [안 읽음|전체|밑줄]·읽을 거리 보기 줄 등 화면 자기 줄이 이미 쓴다.
// FILES-머리한줄(2026-11-29 사용자 결정 "한줄화 제안" → "ㄱ", docs/design/approved/files-head-one-line.md): 화면이 자기 머리 줄 하나에 data-sub-tabs-slot을 달아 두면
//   탭 줄은 그 줄 맨 앞(왼쪽)에 들어가고 그 줄의 단추(저장소 그림 단추·보기 단추·[폴더 ▾][분류 ▾])는 같은 줄 오른쪽에 선다 — 탭 줄 한 줄 + 화면 머리 한 줄이던 두 줄이 한 줄.
//   자리가 없는 화면(브리핑 룸·읽기 칸)은 지금처럼 칸 맨 위 자기 줄. 줄 모양(왼쪽 탭·오른쪽 맞춤·줄바꿈)은 ui-standard.css [data-sub-tabs-slot] 한 곳.
//   좁은 폭에서 한 줄에 안 들어가면 탭 글자만 짧은 이름(menu-model.mjs short — '업무'·'브리핑', 읽기 이름은 긴 이름). 들어가는지는 폭을 재어 정한다:
//   긴 이름으로 놓아 본 뒤 그 줄에 같이 서야 하는 단추([data-sub-tabs-line])가 아래로 밀렸거나 줄이 옆으로 넘치면 짧은 이름. 같은 일 안의 계산이라 깜박임이 없다.
//   짧은 이름으로도 안 들어가면(사람이 아주 긴 이름을 쓸 때 등) 단추들이 다음 줄로 내려간다(글자를 자르지 않음).
// 라우터가 칸을 보이는 바로 그 일 안(kptu:view-changed)에서 줄을 맞추므로 칸이 보일 때 줄은 이미 최종 모양이다(늦게 생기거나 항목 수가 바뀌지 않음).
// 서버 기능 목록은 loader-v2.js가 첫 그리기 전에 받아 둔 답(고친 이름 약속과 같은 답)을 쓴다. 없으면 null = 빼지 않음(org-biz-tabs.js와 같은 규칙).
import {ITEMS, subsOf} from './menu-model.mjs';
import {OPS_CLASS, isOpsEntry} from './ops-mark.mjs';
import {bindTabSwipe} from './tab-swipe.js';

const boot = globalThis.__KPTU_CUSTOM_WORDS__;
const got = boot && typeof boot.then === 'function' ? await boot.catch(() => null) : null;
const features = Array.isArray(got?.features) ? got.features : null;

const PHONE = window.matchMedia('(max-width:760px)');
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
// 화면 이름 → 그 화면이 속한 메뉴 칸(하위 줄이 둘 이상인 칸만 — 하위 줄 하나뿐인 [파일]은 칸 화면 + 그 하위 화면을 함께 오간다).
// NAV-조직사업하위줄: [조직·사업](ownTabs)의 폰 큰 탭 줄은 org-biz-tabs.js가 그린다(같은 하위 줄 목록 — 짧은 이름·보기 메뉴·주간 보고 한 줄 머리까지 그 줄이 맡음).
// RTB2: bottomBar 칸([읽기])은 맨 위 탭 줄이 없다 — 아래 막대(read-bar.js)가 그 자리다.
const GROUPS = ITEMS.filter(item => item.sub && !item.ownTabs && !item.bottomBar).map(item => {
  const list = subsOf(item.id, features);
  const tabs = item.firstSub ? list : [{view: item.view, label: item.label}, ...list];
  return {id: item.id, label: item.label, tabs, swipe: item.tabSwipe !== false};
}).filter(group => group.tabs.length > 1);
const groupOf = view => GROUPS.find(group => group.tabs.some(tab => tab.view === view)) || null;
// SUMMARY-자료요약노트 ③: [자료 요약](brief) 줄은 화면 칸이 없는 링크다 — 누르면 라우터가 노트의 '자료 요약' 폴더로 보낸다(옛 briefView 칸은 없앴다).
const PANEL = {files: 'filesView', library: 'libraryView', outside: 'outsideView', recs: 'recsView', reading: 'readingView', arsenal: 'arsenalView'};
// 좌우 밀기로 옆 하위 탭(NAV-파일안브리핑 "좌우 스와이프로 탭 이동", V89-SW1): 하위 탭이 둘 이상인 묶음(GROUPS)은 같은 규칙으로 받는다(묶음 이름 목록을 두지 않음).
// 받지 않는 묶음은 메뉴 표(menu-model.mjs)의 tabSwipe: false 한 곳이 정한다 — RSW1(2026-12-10 사용자 결정, 요청 3976번): [읽기]는 눌러서만 옮긴다.
const stepIn = (view, dir) => { const tabs = groupOf(view)?.tabs || [], at = tabs.findIndex(tab => tab.view === view); return at < 0 ? null : tabs[at + dir]?.view || null; };

/** 줄 안쪽 단추들(시험이 같은 글자를 본다). short = 짧은 이름(있는 탭만, 읽기 이름은 긴 이름). */
export const tabsHtml = (group, current, short = false) => group.tabs.map(tab => {
  const text = short && tab.short ? tab.short : tab.label;
  return `<button type="button" class="ds-seg-btn${isOpsEntry(tab) ? ` ${OPS_CLASS}` : ''}" data-view="${esc(tab.view)}" aria-pressed="${tab.view === current}"${text !== tab.label ? ` aria-label="${esc(tab.label)}"` : ''}>${esc(text)}</button>`;
}).join('');
// 화면 머리 줄(자리)에 같이 서야 하는 단추가 모두 탭 줄과 같은 줄에 있고 줄 오른쪽 끝 안에 있는가. 보이지 않는 단추는 따지지 않는다.
// (줄의 scrollWidth는 단추마다 붙은 44px 누르는 범위(::after)까지 세어 쓰지 않는다 — 보이는 단추 자리로만 본다.)
function fits(slot, strip) {
  const s = strip.getBoundingClientRect(), end = slot.getBoundingClientRect().right + 1;
  return [...slot.querySelectorAll('[data-sub-tabs-line]')].every(el => {
    if (!el.getClientRects().length) return true;
    const r = el.getBoundingClientRect();
    return r.top < s.bottom - 1 && r.bottom > s.top + 1 && r.right <= end;
  });
}
// 단추를 갈아 끼울 때 초점이 이 줄의 탭에 있었으면 같은 탭에 돌려준다(폭이 바뀌어 짧은/긴 이름으로 다시 그려도 초점이 빠지지 않게).
function paint(strip, html, short = false) {
  // 짧은 이름 표시(좁은 칸 여백, ui-standard.css)는 글자와 같이 바꾼다 — 긴 이름을 좁은 여백으로 재면 들어간다고 잘못 잰다.
  strip.toggleAttribute('data-sub-tabs-short', short);
  if (strip.innerHTML === html) return;
  const had = strip.contains(document.activeElement) ? document.activeElement.closest('[data-view]')?.dataset.view : null;
  strip.innerHTML = html;
  if (had) strip.querySelector(`[data-view="${CSS.escape(had)}"]`)?.focus({preventScroll: true});
}

function place(view = window.KPTURouter?.current) {
  // 폰이 아니면 줄을 두지 않는다(화면 칸의 첫 줄을 바꾸지 않게 — PC는 왼쪽 메뉴 하위 줄).
  if (!PHONE.matches) { document.querySelectorAll('#appView [data-menu-sub-tabs]').forEach(el => el.remove()); return; }
  const group = groupOf(view), panel = document.getElementById(PANEL[view] || '');
  if (!group || !panel) return;
  if (group.swipe) bindTabSwipe(panel, () => (window.KPTURouter?.current === view && PHONE.matches ? view : null), stepIn);
  let strip = panel.querySelector('[data-menu-sub-tabs]'); // 칸 맨 위 또는 머리 줄 자리 안(FILES-머리한줄)
  if (!strip) {
    strip = document.createElement('div');
    strip.className = 'menu-sub-tabs ds-seg';
    strip.setAttribute('role', 'group');
    strip.dataset.menuSubTabs = group.id;
  }
  strip.setAttribute('aria-label', group.label);
  // FILES-머리한줄: 화면 머리 줄 자리가 있으면 그 줄 맨 앞, 없으면 칸 맨 위.
  const slot = panel.querySelector('[data-sub-tabs-slot]');
  if (slot) { if (slot.firstElementChild !== strip) slot.prepend(strip); }
  else if (panel.firstElementChild !== strip) panel.prepend(strip);
  // 셋째 단계(짧은 이름으로도 안 들어갈 때): 자리에 data-sub-tabs-tight — 화면 CSS가 같은 줄 단추의 안쪽 여백을 좁힌다(글자·단추는 그대로).
  // 넷째 단계(FILES-폴드한줄 S73-120): 그래도 안 들어가고 화면이 두 줄 모양을 갖고 있으면(자리에 data-sub-tabs-can-wrap) 자리에 data-sub-tabs-wrap —
  //   화면 CSS가 정한 두 줄(첫 줄 = 탭 · 같은 줄 단추, 둘째 줄 = 나머지)로 놓고 첫 줄을 처음부터(긴 이름부터) 다시 잰다. 모두 같은 일 안의 계산이라 깜박임이 없다.
  const short = group.tabs.some(tab => tab.short);
  const settle = () => {
    paint(strip, tabsHtml(group, view));
    slot?.removeAttribute('data-sub-tabs-tight');
    if (!slot || !short || !strip.getClientRects().length || fits(slot, strip)) return true;
    paint(strip, tabsHtml(group, view, true), true);
    if (fits(slot, strip)) return true;
    slot.setAttribute('data-sub-tabs-tight', '');
    return fits(slot, strip);
  };
  slot?.removeAttribute('data-sub-tabs-wrap');
  if (!settle() && slot?.hasAttribute('data-sub-tabs-can-wrap')) { slot.setAttribute('data-sub-tabs-wrap', ''); settle(); }
  if (slot) slot.querySelectorAll('[data-sub-tabs-line]').forEach(el => lineSize?.observe(el));
}

window.addEventListener('kptu:view-changed', event => place(event.detail?.view));
// FILES-폴드한줄: 화면이 머리 줄 부품을 바꿔 그렸을 때(위치 길 글자, 단추 보이기·숨기기 — 크기 알림이 오지 않는 바뀜) 그 화면 줄을 다시 잰다. 같은 일 안.
window.addEventListener('kptu:sub-tabs-line-changed', event => { if (PHONE.matches) place(event.detail?.view); });
PHONE.addEventListener?.('change', () => place());
// 같은 줄 단추의 크기가 바뀌면(화면이 처음 그려 출처 단추가 생김·분류 단추 글자가 바뀜) 다시 잰다. 크기 알림은 그림을 그리기 바로 전에 오므로
// 화면이 처음 보이는 그림부터 최종 모양이다. 단추들은 줄어들지 않는 칸(flex:none)이라 탭 글자를 바꿔도 그 크기는 그대로 — 알림이 되풀이되지 않는다.
// 다시 잴 화면은 크기가 바뀐 단추가 있는 칸의 화면이다(라우터의 '지금 화면'이 아직 앞 화면일 수 있는 열기 도중에도 그 칸을 맞춘다).
const VIEW_OF = Object.fromEntries(Object.entries(PANEL).map(([view, id]) => [id, view]));
const lineSize = typeof ResizeObserver === 'function' ? new ResizeObserver(entries => {
  if (!PHONE.matches) return;
  new Set(entries.map(e => VIEW_OF[e.target.closest('.view-panel')?.id]).filter(Boolean)).forEach(view => place(view));
}) : null;
// 폭이 바뀌면(폴드 접기·펴기, 창 크기) 짧은/긴 이름을 다시 잰다. 지금 화면의 줄만, 같은 일 안에서.
window.addEventListener('resize', () => { if (PHONE.matches) place(); });
place();
