// NAV-조직사업합침(2026-11-28 사용자 결정): [조직·사업] 큰 탭 줄 [조직 관리][사업 관리][주간 보고]의 유일한 renderer.
// 뜻(탭 목록·보일 탭·밀기 판정)은 org-biz-tabs.mjs 한 곳. 이 모듈은 세 칸 맨 위 자리(index.html [data-orgbiz-tabs])에 같은 줄을 그리고
// 좌우 밀기를 붙이기만 한다. 탭 단추는 [일정] 칸 위 [달력|할 일|하루 기록]과 같은 공용 ⑤ 보기 바꾸기(.ds-seg)이고 data-view라서,
// 누르기·처음 받기 기다림·주소·뒤로가기는 라우터(app-router.js)와 loader-v2.js의 [data-view] 길 그대로다(뒤로가기 = 이전 탭).
// loader-v2.js가 첫 화면을 열기 전에 부르므로(고친 이름·기능 답을 받은 뒤) 탭 줄은 칸이 처음 보일 때 이미 최종 모양이다.
// [주간 보고]는 업무일지 칸(#homeView)의 주간 쪽이라 그 칸의 자리는 화면이 weekly일 때만 보인다(홈 [하루]에는 탭 줄이 없다).
import {word} from './brand/brand.mjs';
import {stripTabs, stepTab, PC_TAB_MENU_QUERY, SHORT_TAB_QUERY, tabText, tabViews, hasViewMenu, tabViewOf, tabViewLabel} from './org-biz-tabs.mjs';
import {bindTabSwipe} from './tab-swipe.js';
import {createAnchoredMenu} from './anchored-menu.js';

// 서버 기능 목록(app_my_features 답). loader-v2.js의 고친 이름 약속이 같이 준다(기다려도 이미 끝나 있음). 없으면 null = 빼지 않음.
const boot = globalThis.__KPTU_CUSTOM_WORDS__;
const got = boot && typeof boot.then === 'function' ? await boot.catch(() => null) : null;
const features = Array.isArray(got?.features) ? got.features : null;

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
export const tabLabel = tab => word(tab.text, 'tab');

// ORG-탭안보기메뉴(docs/design/approved/org-tab-view-menu.md): PC(앱 틀 넓은 폭)만 켜진 큰 탭 안에 지금 보기 이름 + 꺾쇠.
// 보기 상태 주인은 그대로 각 화면(조직 관리 = org-overview.js, 사업 관리 = team.js)이다. 화면은 register(탭, {current, choose})로
// 지금 보기를 읽는 길·바꾸는 길을 알려 주고, 보기가 바뀌면 refresh()를 부른다. 이 모듈은 읽어 그리고 고른 값을 choose로 넘길 뿐이다.
// 화면이 아직 알려 주지 않았으면(첫 그림) 기본값: 조직 관리 '목록'(이번 접속만 기억), 사업 관리 서버 report_view(첫 화면 전에 받은 값).
const pcQuery = typeof matchMedia === 'function' ? matchMedia(PC_TAB_MENU_QUERY) : null;
const isPc = () => !!pcQuery?.matches;
// WEEKLY-머리한줄: 좁은 폭(폰·폴드 접힘)은 큰 탭 짧은 이름('조직'·'사업'), 읽기 이름은 긴 이름. 폭이 바뀌면 다시 그린다(아래 change).
const shortQuery = typeof matchMedia === 'function' ? matchMedia(SHORT_TAB_QUERY) : null;
const providers = new Map();
const fallback = {team: () => 'list', meetings: () => globalThis.window?.KPTUViewPrefs?.get?.('report_view')};
const pending = new Map(); // 화면이 알려 주기 전에 고른 값(화면이 register할 때 가져간다). 그동안은 이 값이 지금 보기다.
const viewNow = tabId => {
  const p = providers.get(tabId);
  if (p) return tabViewOf(tabId, p.current());
  return tabViewOf(tabId, pending.has(tabId) ? pending.get(tabId) : (fallback[tabId] || (() => ''))());
};
const withMenu = (tab, current) => tab.id === current && isPc() && hasViewMenu(tab.id);
// 보기 이름 자리는 가장 긴 보기 이름 폭으로 미리 잡는다(모든 이름을 한 칸에 겹쳐 두고 지금 것만 보임) — 보기를 바꿔도 탭 폭이 그대로.
function viewHtml(tabId) {
  const now = viewNow(tabId), sizers = tabViews(tabId).map(o => `<span class="orgbiz-view-size" aria-hidden="true">${esc(o.label)}</span>`).join('');
  return `<span class="orgbiz-view">${sizers}<span class="orgbiz-view-now" data-orgbiz-view-now>${esc(tabViewLabel(tabId, now))}</span></span><span class="orgbiz-chev" aria-hidden="true"></span>`;
}
// NAV-조직사업하위줄(2026-11-30 사용자 요청 "pc화면에서 조직 사업도 … 다른데처럼 트리 메뉴"): PC는 큰 탭을 왼쪽 메뉴 하위 줄이 맡아
// 이 줄에 탭을 그리지 않는다(stripTabs — [일정]·[파일]처럼, 숨김이 아니라 그리지 않음). 탭 안 보기 메뉴(ORG-탭안보기메뉴)는 그대로 쓰도록
// 보기가 둘 이상인 칸(조직 관리·사업 관리)만 지금 보기 단추 하나('목록 ⌄')를 같은 자리에 둔다 — 누르면 같은 작은 메뉴. 주간 보고는 줄이 비어 자리도 없다.
function pcViewHtml(current) {
  if (!hasViewMenu(current)) return '';
  const name = `보기: ${tabViewLabel(current, viewNow(current))}`;
  return `<button type="button" class="ds-seg-btn orgbiz-view-btn" aria-haspopup="menu" aria-expanded="false" data-orgbiz-menu="${esc(current)}" aria-label="${esc(name)}">${viewHtml(current)}</button>`;
}
/** 탭 줄 안쪽 단추들. current = 이 칸의 탭 id. */
export function tabsHtml(current, list = stripTabs(features, isPc())) {
  if (isPc()) return pcViewHtml(current);
  return list.map(tab => {
    const on = tab.id === current, menu = withMenu(tab, current), long = tabLabel(tab), text = tabText(tab, long, !!shortQuery?.matches);
    const attrs = `${on ? ' aria-current="page"' : ''}${menu ? ` aria-haspopup="menu" aria-expanded="false" data-orgbiz-menu="${esc(tab.id)}"` : ''}${text !== long ? ` aria-label="${esc(long)}"` : ''}`;
    const inner = menu ? `<span class="orgbiz-name">${esc(long)}</span>${viewHtml(tab.id)}` : esc(text);
    return `<button type="button" class="ds-seg-btn" data-view="${esc(tab.view)}" aria-pressed="${on}"${attrs}>${inner}</button>`;
  }).join('');
}

const slots = () => [...document.querySelectorAll('#appView [data-orgbiz-tabs]')];
function paint() {
  for (const slot of slots()) {
    const html = tabsHtml(slot.dataset.orgbizTabs), pc = isPc();
    // 그릴 것이 없으면(PC 주간 보고) 빈 자리 — 줄 모양(.ds-seg)·이름도 붙이지 않는다(빈 줄이 자리·간격을 차지하지 않게).
    slot.classList.toggle('orgbiz-tabs', !!html);
    slot.classList.toggle('ds-seg', !!html);
    slot.classList.toggle('ds-seg-tight', !!html && !pc && !!shortQuery?.matches); // WEEKLY-머리한줄: 짧은 이름 폭은 공용 ⑤ 좁은 판(칸 여백만 좁게)
    if (html) { slot.setAttribute('role', 'group'); slot.setAttribute('aria-label', pc ? '보기' : '조직·사업'); }
    else { slot.removeAttribute('role'); slot.removeAttribute('aria-label'); }
    if (slot.dataset.orgbizPainted === html) continue;
    // 단추를 갈아 끼울 때 초점이 이 줄의 탭에 있었으면 같은 탭에 돌려준다(화면 보기가 늦게 정해져 다시 그리거나, 폭이 바뀌어 짧은/긴 이름으로
    // 다시 그려도 초점이 문서 맨 위로 빠지지 않게 — WEEKLY-머리한줄에서 찾은 ORG-탭안보기메뉴 키보드 시험 흔들림의 원인).
    // PC 보기 단추(data-view 없음)는 data-orgbiz-menu로 찾는다.
    const on = slot.contains(document.activeElement) ? document.activeElement.closest('[data-view],[data-orgbiz-menu]') : null;
    const had = on ? (on.dataset.view ? `[data-view="${CSS.escape(on.dataset.view)}"]` : '[data-orgbiz-menu]') : null;
    slot.dataset.orgbizPainted = html; slot.innerHTML = html;
    if (had) slot.querySelector(had)?.focus({preventScroll: true});
  }
}

// 켜진 탭을 다시 누르면 탭 바로 아래 작은 메뉴(공용 createAnchoredMenu — 바깥 누르기·Esc·뒤로가기 닫힘, 한 번에 하나).
// 줄마다 ✓(aria-checked), 위·아래 화살표로 옮기고 Enter로 고른다. 고르면 닫히고 그 화면의 choose → 화면이 다시 그리며 refresh().
const MENU_ID = 'orgbizViewMenu';
const menu = createAnchoredMenu({id: MENU_ID, className: 'orgbiz-view-menu', label: '보기', historyKey: 'kptuOrgBizViewMenu', boxWidth: 140,
  key: trigger => trigger.dataset.orgbizMenu,
  render: tabId => {
    const now = viewNow(tabId);
    return tabViews(tabId).map(o => `<button type="button" class="row-act" role="menuitemradio" aria-checked="${o.value === now}" data-orgbiz-pick="${esc(o.value)}"><span class="orgbiz-check" aria-hidden="true">${o.value === now ? '✓' : ''}</span>${esc(o.label)}</button>`).join('');
  },
  onOpen: (trigger, panel) => { queueMicrotask(() => panel.querySelector('[aria-checked="true"]')?.focus({preventScroll: true})); },
  onAction: (button, {id, trigger}) => choose(id, button.dataset.orgbizPick, trigger.closest('[data-orgbiz-tabs]'))});
const menuPanel = document.getElementById(MENU_ID);
menuPanel?.setAttribute('role', 'menu');
menuPanel?.addEventListener('keydown', e => {
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Home' && e.key !== 'End') return;
  const items = [...menuPanel.querySelectorAll('[data-orgbiz-pick]')], at = items.indexOf(document.activeElement);
  if (!items.length) return;
  e.preventDefault();
  const next = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : Math.max(0, Math.min(items.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)));
  items[next].focus({preventScroll: true});
});
function choose(tabId, value, slot = null) {
  const next = tabViewOf(tabId, value), p = providers.get(tabId);
  if (p) p.choose(next); else pending.set(tabId, next);
  refresh();
  slot?.querySelector('[data-orgbiz-menu]')?.focus({preventScroll: true}); // 다시 그린 탭으로 초점을 돌려준다
}
function bindMenu(slot) {
  if (slot.dataset.orgbizMenuBound) return;
  slot.dataset.orgbizMenuBound = '1';
  // 문서의 [data-view] 길(라우터)보다 먼저 받는다: 켜진 탭을 다시 누름 = 메뉴(같은 화면으로 다시 가기는 아무 일도 없었다).
  slot.addEventListener('click', e => {
    const button = e.target.closest?.('[data-orgbiz-menu]');
    if (!button || !slot.contains(button) || !isPc()) return;
    e.preventDefault(); e.stopPropagation();
    if (menu.active?.trigger === button) menu.close(); else menu.open(button);
  });
  slot.addEventListener('keydown', e => {
    const button = e.target.closest?.('[data-orgbiz-menu]');
    if (!button || e.key !== 'ArrowDown' || !isPc()) return;
    e.preventDefault(); if (menu.active?.trigger !== button) menu.open(button);
  });
}
/** 화면이 보기 상태를 알려 준다. current() = 지금 보기 값, choose(value) = 그 보기로 바꾸기(화면의 기존 길). 돌려준 값 = 먼저 고른 보기(없으면 null). */
export function register(tabId, provider) {
  if (!hasViewMenu(tabId) || typeof provider?.current !== 'function' || typeof provider?.choose !== 'function') return null;
  providers.set(tabId, provider);
  const first = pending.get(tabId) ?? null; pending.delete(tabId);
  refresh();
  return first;
}
/** 화면의 보기가 바뀐 뒤 부른다(같은 모양이면 DOM을 갈지 않는다). */
export function refresh() { if (menu.active) return; paint(); }

// 업무일지 칸의 자리: [주간 보고]일 때만. 라우터가 칸을 보이기 바로 그때(같은 일 안) 맞춘다 — 늦게 생기거나 남지 않게.
function placeHome(view = window.KPTURouter?.current) {
  const slot = document.querySelector('#homeView [data-orgbiz-tabs]');
  if (slot) slot.hidden = view !== 'weekly';
}

// 좌우 밀기: 공용 tab-swipe.js 한 곳(NAV-파일안브리핑에서 [파일] 하위 탭 줄과 함께 쓰려고 옮김, 동작 그대로).
const bindSwipe = (panel, viewNow) => bindTabSwipe(panel, viewNow, (view, dir) => stepTab(view, dir, features));
const onView = names => () => { const v = window.KPTURouter?.current; return names.includes(v) ? v : null; };

paint();
for (const slot of slots()) bindMenu(slot);
placeHome();
pcQuery?.addEventListener?.('change', () => { if (menu.active) void menu.close(() => {}); paint(); });
shortQuery?.addEventListener?.('change', () => paint());
window.addEventListener('kptu:view-prefs-ready', () => refresh());
window.KPTUOrgBizTabs = {register, refresh};
bindSwipe(document.querySelector('#teamView'), onView(['team']));
bindSwipe(document.querySelector('#meetingsView'), onView(['meetings']));
bindSwipe(document.querySelector('#homeView'), onView(['weekly']));
window.addEventListener('kptu:view-changed', event => placeHome(event.detail?.view));
