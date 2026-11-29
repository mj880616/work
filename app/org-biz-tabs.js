// NAV-조직사업합침(2026-11-28 사용자 결정): [조직·사업] 큰 탭 줄 [조직 관리][사업 관리][주간 보고]의 유일한 renderer.
// 뜻(탭 목록·보일 탭·밀기 판정)은 org-biz-tabs.mjs 한 곳. 이 모듈은 세 칸 맨 위 자리(index.html [data-orgbiz-tabs])에 같은 줄을 그리고
// 좌우 밀기를 붙이기만 한다. 탭 단추는 [일정] 칸 위 [달력|할 일|하루 기록]과 같은 공용 ⑤ 보기 바꾸기(.ds-seg)이고 data-view라서,
// 누르기·처음 받기 기다림·주소·뒤로가기는 라우터(app-router.js)와 loader-v2.js의 [data-view] 길 그대로다(뒤로가기 = 이전 탭).
// loader-v2.js가 첫 화면을 열기 전에 부르므로(고친 이름·기능 답을 받은 뒤) 탭 줄은 칸이 처음 보일 때 이미 최종 모양이다.
// [주간 보고]는 업무일지 칸(#homeView)의 주간 쪽이라 그 칸의 자리는 화면이 weekly일 때만 보인다(홈 [하루]에는 탭 줄이 없다).
import {word} from './brand/brand.mjs';
import {visibleTabs, stepTab} from './org-biz-tabs.mjs';
import {bindTabSwipe} from './tab-swipe.js';

// 서버 기능 목록(app_my_features 답). loader-v2.js의 고친 이름 약속이 같이 준다(기다려도 이미 끝나 있음). 없으면 null = 빼지 않음.
const boot = globalThis.__KPTU_CUSTOM_WORDS__;
const got = boot && typeof boot.then === 'function' ? await boot.catch(() => null) : null;
const features = Array.isArray(got?.features) ? got.features : null;

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
export const tabLabel = tab => word(tab.text, 'tab');
/** 탭 줄 안쪽 단추들. current = 이 칸의 탭 id. */
export function tabsHtml(current, list = visibleTabs(features)) {
  return list.map(tab => `<button type="button" class="ds-seg-btn" data-view="${esc(tab.view)}" aria-pressed="${tab.id === current}">${esc(tabLabel(tab))}</button>`).join('');
}

const slots = () => [...document.querySelectorAll('#appView [data-orgbiz-tabs]')];
function paint() {
  for (const slot of slots()) {
    slot.classList.add('orgbiz-tabs', 'ds-seg');
    slot.setAttribute('role', 'group');
    slot.setAttribute('aria-label', '조직·사업');
    slot.innerHTML = tabsHtml(slot.dataset.orgbizTabs);
  }
}
// 업무일지 칸의 자리: [주간 보고]일 때만. 라우터가 칸을 보이기 바로 그때(같은 일 안) 맞춘다 — 늦게 생기거나 남지 않게.
function placeHome(view = window.KPTURouter?.current) {
  const slot = document.querySelector('#homeView [data-orgbiz-tabs]');
  if (slot) slot.hidden = view !== 'weekly';
}

// 좌우 밀기: 공용 tab-swipe.js 한 곳(NAV-파일안브리핑에서 [파일] 하위 탭 줄과 함께 쓰려고 옮김, 동작 그대로).
const bindSwipe = (panel, viewNow) => bindTabSwipe(panel, viewNow, (view, dir) => stepTab(view, dir, features));
const onView = names => () => { const v = window.KPTURouter?.current; return names.includes(v) ? v : null; };

paint();
placeHome();
bindSwipe(document.querySelector('#teamView'), onView(['team']));
bindSwipe(document.querySelector('#meetingsView'), onView(['meetings']));
bindSwipe(document.querySelector('#homeView'), onView(['weekly']));
window.addEventListener('kptu:view-changed', event => placeHome(event.detail?.view));
