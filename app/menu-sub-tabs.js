// NAV-파일·읽기합침(2026-11-28·11-29 사용자 결정): 폰(760px 이하, 펼친 폴드 포함)에서 [파일]·[읽기] 메뉴 칸 안 하위 화면을 오가는 줄의 유일한 renderer.
// PC(761px~)는 왼쪽 메뉴 칸 아래 하위 줄(.nav-sub, topbar-actions.js)이 맡으므로 이 줄을 화면에 두지 않는다([일정]의 [달력|할 일|하루 기록] 전환이 PC에서 없는 것과 같다).
// 뜻(하위 줄 목록·운영자 기능 줄 빼기)은 menu-model.mjs subsOf 한 곳. 단추는 공용 ⑤ 보기 바꾸기(.ds-seg)이고 data-view라서, 누르기·처음 받기 기다림·주소·뒤로가기는
// 라우터(app-router.js)와 loader-v2.js의 [data-view] 길 그대로다(뒤로가기 = 이전 하위 화면).
// 자리: 그 화면 칸 맨 위 첫 줄([조직·사업] 큰 탭 줄과 같은 자리). 아래 전환 줄 자리는 저장한 글 [안 읽음|전체|밑줄]·읽을 거리 보기 줄 등 화면 자기 줄이 이미 쓴다.
// 라우터가 칸을 보이는 바로 그 일 안(kptu:view-changed)에서 줄을 맞추므로 칸이 보일 때 줄은 이미 최종 모양이다(늦게 생기거나 항목 수가 바뀌지 않음).
// 서버 기능 목록은 loader-v2.js가 첫 그리기 전에 받아 둔 답(고친 이름 약속과 같은 답)을 쓴다. 없으면 null = 빼지 않음(org-biz-tabs.js와 같은 규칙).
import {ITEMS, subsOf} from './menu-model.mjs';
import {bindTabSwipe} from './tab-swipe.js';

const boot = globalThis.__KPTU_CUSTOM_WORDS__;
const got = boot && typeof boot.then === 'function' ? await boot.catch(() => null) : null;
const features = Array.isArray(got?.features) ? got.features : null;

const PHONE = window.matchMedia('(max-width:760px)');
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
// 화면 이름 → 그 화면이 속한 메뉴 칸(하위 줄이 둘 이상인 칸만 — 하위 줄 하나뿐인 [파일]은 칸 화면 + 그 하위 화면을 함께 오간다).
const GROUPS = ITEMS.filter(item => item.sub).map(item => {
  const list = subsOf(item.id, features);
  const tabs = item.firstSub ? list : [{view: item.view, label: item.label}, ...list];
  return {id: item.id, label: item.label, tabs};
}).filter(group => group.tabs.length > 1);
const groupOf = view => GROUPS.find(group => group.tabs.some(tab => tab.view === view)) || null;
// NAV-파일안브리핑: [브리핑 룸](brief) 칸 #briefView는 brief-room.js가 처음 열 때 만든다 — 라우터가 그 칸을 보이는 일 안에서 줄을 맞추므로 그때는 이미 있다.
const PANEL = {files: 'filesView', library: 'libraryView', brief: 'briefView', outside: 'outsideView', reading: 'readingView', arsenal: 'arsenalView'};
// 좌우 밀기로 옆 하위 탭(NAV-파일안브리핑 "좌우 스와이프로 탭 이동"): [파일] 칸만. [읽기]의 읽을 거리·저장한 글은 화면 자기 보기 줄 밀기가 이미 있어 겹치므로 붙이지 않는다.
const SWIPE_GROUPS = new Set(['files']);
const stepIn = (view, dir) => { const tabs = groupOf(view)?.tabs || [], at = tabs.findIndex(tab => tab.view === view); return at < 0 ? null : tabs[at + dir]?.view || null; };

/** 줄 안쪽 단추들(시험이 같은 글자를 본다). */
export const tabsHtml = (group, current) => group.tabs.map(tab => `<button type="button" class="ds-seg-btn" data-view="${esc(tab.view)}" aria-pressed="${tab.view === current}">${esc(tab.label)}</button>`).join('');

function place(view = window.KPTURouter?.current) {
  // 폰이 아니면 줄을 두지 않는다(화면 칸의 첫 줄을 바꾸지 않게 — PC는 왼쪽 메뉴 하위 줄).
  if (!PHONE.matches) { document.querySelectorAll('#appView [data-menu-sub-tabs]').forEach(el => el.remove()); return; }
  const group = groupOf(view), panel = document.getElementById(PANEL[view] || '');
  if (!group || !panel) return;
  if (SWIPE_GROUPS.has(group.id)) bindTabSwipe(panel, () => (window.KPTURouter?.current === view && PHONE.matches ? view : null), stepIn);
  let strip = panel.querySelector(':scope > [data-menu-sub-tabs]');
  if (!strip) {
    strip = document.createElement('div');
    strip.className = 'menu-sub-tabs ds-seg';
    strip.setAttribute('role', 'group');
    strip.dataset.menuSubTabs = group.id;
  }
  strip.setAttribute('aria-label', group.label);
  const html = tabsHtml(group, view);
  if (strip.innerHTML !== html) strip.innerHTML = html;
  if (panel.firstElementChild !== strip) panel.prepend(strip);
}

window.addEventListener('kptu:view-changed', event => place(event.detail?.view));
PHONE.addEventListener?.('change', () => place());
place();
