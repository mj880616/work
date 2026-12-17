// UI-상세칸고정(2026-11-03 사용자 요청, S49-8): PC(761px~) '목록 | 상세' 화면에서 왼쪽 목록을 아래로 내려도 오른쪽 상세 칸은 제자리에 있다.
// 이 부품이 붙인 칸(.kptu-follow-pane)은 화면 위쪽(기본 12px)에 붙고(sticky), 내용이 화면보다 길면 그 칸만 따로 스크롤한다
// (최대 높이 = 화면 높이 - 위 자리 - 12px). 왼쪽 목록·그 밖의 칸은 화면 스크롤 하나 그대로다(UI-칸안스크롤하나로, 2026-10-30).
// 앞 규칙(긴 칸이 칸 끝까지 같이 내려가는 따라오기)은 이 요청으로 바뀌었다. 두 규칙은 docs/design-decisions.md 'UI-상세칸고정'에 한 줄씩.
// 모양(position:sticky·top·max-height·overflow)은 desktop-ui.css의 .kptu-follow-pane 한 곳이 정하고, 이 모듈은 칸에 이름을 붙이고
// 칸마다 --follow-top(위 자리)과 --follow-max(칸 최대 높이 = 화면 높이 - 칸이 지금 있는 자리 - 12px) 두 값만 정한다.
// 칸이 아직 제자리 위(자연 위치)로 오르기 전에는 칸 아래쪽 줄([저장] 등)이 화면 밖으로 나가지 않게 최대 높이를 그 자리에 맞춘다.
// 새 항목을 그려 다시 부르면(reset) 칸 안 스크롤을 맨 위로 되돌린다. 서버·기기 저장 없음.
// BIZ-결과칸작음(11/10 사용자 요청): 칸 자리는 화면 스크롤·창 크기 말고도 바뀐다(위쪽 '이번 주 주간보고'를 접고 펴기, 목록을 새로 그림, 글 길이 바뀜).
// 그래서 칸이 든 화면 묶음(.view-panel, 없으면 칸 바로 위 틀) 하나의 크기 변화를 ResizeObserver 한 곳에서 본다(S56-17 고침).
// 크기 변화로 깨어나면 '화면에 그려져 있고 위쪽 위치가 지난번과 달라진 칸'만 최대 높이를 다시 쓴다(같은 값이면 안 씀, 한 프레임에 한 번,
// 스크롤·초점은 건드리지 않음). 칸이 화면에서 빠지면 그 칸 몫의 보기를 멈춘다. body 전체는 보지 않는다(앞 판은 body를 봐서
// 앱 어디서든 크기가 바뀔 때마다 모든 칸을 다시 재며 숨은 화면 칸까지 건드렸다).
const GAP = 12;
// S51-13 TODO-폴드목록상세: 폴드 펼침(600~760px, 폰 틀)에서도 붙일 칸은 narrow로 부른다. 그 폭은 아래에 입력칸·전환 줄·하단바가
// 떠 있으므로 그 높이(bottom, px를 돌려주는 함수)만큼 칸 최대 높이를 줄인다. 모양은 desktop-ui.css .kptu-follow-narrow 한 곳.
// FOLD-넓은화면 2차(S59-19): bottom을 주지 않으면 아래에 떠 있는 줄(하단바·전환 줄·빠른 입력칸)의 높이 합(dockBottom)을 쓴다.
/** 폰 틀에서 화면 아래에 떠 있는 줄(하단바 + 전환 줄 + 빠른 입력칸)의 높이 합(px). 공용 CSS 변수를 읽는다.
 *  빠른 입력칸 높이(--kptu-quick-dock)는 입력칸이 지금 화면에 그려져 있을 때만 더한다(변수는 다른 화면으로 가도 남아 있다). */
export function dockBottom() {
  const cs = getComputedStyle(document.documentElement), v = n => parseFloat(cs.getPropertyValue(n)) || 0;
  const quick = [...document.querySelectorAll('#appView .home-quick[data-home-quick]')].some(el => el.getClientRects().length > 0);
  return v('--kptu-mobile-tab-height') + v('--kptu-switch-dock') + (quick ? v('--kptu-quick-dock') : 0);
}
const panes = new Map(); // el -> {top(부른 쪽이 준 위 자리), bottom, node(보는 틀), lastTop(지난번 잰 위쪽 위치)}
// UI-PC스크롤묶음 ①(2026-11-10): PC 맨 위 줄(.app-topline)은 화면 맨 위에 붙어 있다. 부른 쪽이 주는 top은 '그 줄 아래에서' 몇 px인지이고,
// 칸이 실제로 붙는 자리는 그 줄이 차지하는 높이(맨 위 띠 + 줄 + 아래 간격)를 더한 값이다. 폰·폴드 접힘(~760px)은 줄이 없어 0.
/** 맨 위에 붙은 줄이 화면 위에서 차지하는 높이(px). 줄이 없거나 붙어 있지 않으면 0. */
export function stickTop() {
  const line = document.querySelector('#appView>.app-topline');
  if (!line) return 0;
  const s = getComputedStyle(line);
  if (s.display === 'none' || s.position !== 'sticky') return 0;
  return (parseFloat(s.top) || 0) + line.offsetHeight + (parseFloat(s.marginBottom) || 0);
}

/** 순수 계산(tests/follow-pane-math.test.mjs): 칸이 화면 위에서 rectTop에 있을 때 화면 안에 다 들어오는 최대 높이. 칸이 붙으면(rectTop<=top) top 기준. */
export function followMax({ view, top = GAP, rectTop }) {
  return Math.max(160, Math.floor(view - Math.max(top, rectTop) - GAP));
}
// UI-두칸높이(2026-11-26 사용자 결정, S71-60): PC 칸 높이는 고정 숫자로 묶지 않고 창 남은 높이를 다 쓴다 — 최대 높이(--follow-max)를
// 최소 높이로도 써서(desktop-ui.css) 칸 아래 끝이 늘 창 아래 끝(틈 12px)에 온다. 내용이 짧아도 칸 아래 빈 화면이 남지 않고, 길면 그 칸 안에서만 스크롤.
function paint(el, at) {
  const below = typeof at.bottom === 'function' ? Math.max(0, Number(at.bottom()) || 0) : 0;
  const top = Math.round(at.top + stickTop());
  const t = `${top}px`;
  if (el.style.getPropertyValue('--follow-top') !== t) el.style.setProperty('--follow-top', t);
  // 윗선 맞춤(under): 칸 위끝을 왼쪽 칸 머리 줄 아래(그 줄의 아래 끝)에 둔다. 두 요소가 같은 틀 안에서 함께 내려가므로 틀 위끝과의 차이만 잰다(붙은 상태와 상관없음).
  // 띄움(margin)이 칸 위치를 옮기므로 칸 높이보다 먼저 정한다(FOLLOW-높이재는때 S71-79: 뒤에 정하면 칸을 띄움만큼 짧게 재고 다음 틀에 다시 쟀다 — 통화·텔레그램 32px).
  if (at.under) {
    const u = at.under(), box = el.parentElement;
    let off = 0;
    if (u && box && u.getClientRects().length) {
      const b = box.getBoundingClientRect(), cs = getComputedStyle(box);
      off = underOffset({ underBottom: u.getBoundingClientRect().bottom, boxTop: b.top + (parseFloat(cs.borderTopWidth) || 0) + (parseFloat(cs.paddingTop) || 0) });
    }
    const o = `${off}px`;
    if (el.style.getPropertyValue('--follow-offset') !== o) el.style.setProperty('--follow-offset', o);
  }
  const rectTop = el.getBoundingClientRect().top;
  at.lastTop = rectTop;
  const v = `${followMax({ view: window.innerHeight - below, top, rectTop })}px`;
  if (el.style.getPropertyValue('--follow-max') !== v) el.style.setProperty('--follow-max', v);
  return top;
}
/** 순수 계산(tests/follow-pane-math.test.mjs): 윗선 맞춤 — 칸을 틀 위끝(boxTop)에서 왼쪽 머리 줄 아래 끝(underBottom)까지 내릴 거리(px, 0 이상). */
export function underOffset({ underBottom, boxTop }) {
  return Math.max(0, Math.round(underBottom - boxTop));
}
/** 순수 계산(tests/follow-pane-math.test.mjs): 크기 변화로 깨어났을 때 이 칸을 다시 잴지. 그려져 있고 위쪽 위치가 1px 넘게 바뀐 때만. */
export function moved({ shown, lastTop, rectTop }) {
  if (!shown) return false;
  return typeof lastTop !== 'number' || Math.abs(rectTop - lastTop) > 0.5;
}
let queued = false, all = false;
function refresh() {
  queued = false;
  const every = all; all = false;
  for (const [el, at] of panes) {
    if (!el.isConnected) { forget(el); continue; }
    if (every) { paint(el, at); continue; }
    // 크기 변화만으로 깨어난 때: 숨은 화면의 칸·자리가 그대로인 칸은 건드리지 않는다.
    const shown = el.getClientRects().length > 0;
    if (shown && moved({ shown, lastTop: at.lastTop, rectTop: el.getBoundingClientRect().top })) paint(el, at);
  }
}
function queue() { all = true; schedule(); }
function schedule() { if (!queued) { queued = true; requestAnimationFrame(refresh); } }
let listening = false;
function listen() {
  if (listening) return;
  listening = true;
  window.addEventListener('scroll', queue, { passive: true });
  window.addEventListener('resize', queue, { passive: true });
}
// 칸 위치를 옮길 수 있는 틀(칸이 든 화면 묶음)의 크기 변화를 본다. 같은 틀은 한 번만 보고, 그 틀을 쓰는 칸이 모두 빠지면 보기를 멈춘다.
let sizes = null;
const watched = new Map(); // 틀 -> 그 틀로 보는 칸 Set
/** 순수 계산(tests/follow-pane-math.test.mjs): 칸 el의 크기 변화를 볼 틀 — 화면 묶음(.view-panel), 없으면 칸 바로 위 틀. */
export function watchTarget(el) {
  return el?.closest?.('.view-panel') || el?.parentElement || null;
}
function watch(el, at) {
  if (typeof ResizeObserver !== 'function') return;
  const node = watchTarget(el);
  if (at.node === node) return;
  unwatch(el, at);
  if (!node) return;
  sizes ||= new ResizeObserver(schedule);
  let users = watched.get(node);
  if (!users) { users = new Set(); watched.set(node, users); sizes.observe(node); }
  users.add(el); at.node = node;
}
function unwatch(el, at) {
  const node = at?.node; if (!node) return;
  at.node = null;
  const users = watched.get(node); users?.delete(el);
  if (!users?.size) { watched.delete(node); sizes?.unobserve(node); }
}
function forget(el) { unwatch(el, panes.get(el)); panes.delete(el); }

// NSP1 두칸스크롤따로(2026-12-11 사용자 요청 4117번 "왼쪽에서 스크롤 해도 우측에서 스크롤이 먹힘"): 붙은 칸 위에서 미는 손가락·굴린 휠은 그 칸만 움직인다.
// 칸 끝에 닿은 뒤 넘어가는 것은 CSS(desktop-ui.css overscroll-behavior:contain)가 막는다. 그러나 칸에 굴릴 것이 없을 때(짧은 칸)는
// 크롬 판에 따라 칸이 스크롤 사슬에 끼지 않아 contain이 듣지 않고 화면(문서)이 움직였다(사실: CI 크롬에서 짧은 나무를 밀면 문서 470px 내려감,
// 새 크롬에서는 막힘). 그래서 이 칸(과 그 안 요소)이 그 방향으로 더 굴러갈 수 없는 세로 손짓·휠만 기본 동작을 막는다 — 칸이 굴러갈 수 있으면
// 그대로 두고(칸 끝은 CSS가 막음), 옆으로 미는 손짓(탭 넘기기·줄 밀기)·Ctrl+휠(확대)은 건드리지 않는다. 화면 메모리만 쓴다(기기 저장 없음).
/** 순수 계산(tests/follow-pane-math.test.mjs): 스크롤 틀 하나가 dy 방향(양수 = 아래 내용)으로 더 굴러갈 수 있는가. */
export function canRoll({ scrollTop, scrollHeight, clientHeight, dy }) {
  if (!dy) return false;
  return dy > 0 ? scrollTop + clientHeight < scrollHeight - 1 : scrollTop > 0;
}
function rollable(el, dy) {
  const s = getComputedStyle(el);
  return /(auto|scroll|overlay)/.test(s.overflowY) && canRoll({ scrollTop: el.scrollTop, scrollHeight: el.scrollHeight, clientHeight: el.clientHeight, dy });
}
// 손짓이 시작된 요소부터 칸까지 위로 올라가며, 그 방향으로 굴러갈 틀이 하나라도 있으면 막지 않는다.
function stuck(pane, target, dy) {
  for (let el = target instanceof Element ? target : pane; el; el = el.parentElement) {
    if (rollable(el, dy)) return false;
    if (el === pane) break;
  }
  return true;
}
const guarded = new WeakSet();
function guard(el) {
  if (guarded.has(el)) return;
  guarded.add(el);
  const live = () => el.classList.contains('kptu-follow-pane') && getComputedStyle(el).position === 'sticky';
  el.addEventListener('wheel', e => {
    if (e.ctrlKey || e.defaultPrevented || !e.cancelable || Math.abs(e.deltaY) <= Math.abs(e.deltaX) || !live()) return;
    if (stuck(el, e.target, e.deltaY)) e.preventDefault();
  }, { passive: false });
  let at = null; // 손가락 하나의 직전 자리
  el.addEventListener('touchstart', e => { at = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null; }, { passive: true });
  el.addEventListener('touchmove', e => {
    if (!at || e.touches.length !== 1) { at = null; return; }
    const t = e.touches[0], dx = t.clientX - at.x, dy = t.clientY - at.y;
    if (Math.abs(dy) <= Math.abs(dx)) return; // 옆으로 미는 손짓(탭 넘기기)·움직임 없음은 그대로
    at = { x: t.clientX, y: t.clientY };
    if (e.cancelable && live() && stuck(el, e.target, -dy)) e.preventDefault(); // 손가락이 위로(dy<0) = 아래 내용
  }, { passive: false });
  el.addEventListener('touchend', () => { at = null; }, { passive: true });
  el.addEventListener('touchcancel', () => { at = null; }, { passive: true });
}

/** 칸 하나를 화면(위에서 top px)에 붙인다. 같은 칸을 다시 부르면 reset일 때 칸 안 스크롤을 맨 위로.
 *  under(요소를 돌려주는 함수, 선택): 칸 위끝을 그 요소(왼쪽 목록 머리 줄)의 아래 끝에 맞춘다(UI-두칸높이 윗선 맞춤, PC만). */
export function followPane(el, { top = GAP, reset = true, narrow = false, bottom = null, under = null } = {}) {
  if (!el) return;
  el.classList.add('kptu-follow-pane');
  el.classList.toggle('kptu-follow-narrow', !!narrow);
  const at = panes.get(el) || { node: null, lastTop: null };
  at.top = top; at.bottom = narrow ? (bottom || dockBottom) : null; at.under = narrow ? null : under;
  el.toggleAttribute('data-follow-under', !!at.under);
  if (!at.under) el.style.removeProperty('--follow-offset');
  guard(el);
  panes.set(el, at); listen(); watch(el, at); paint(el, at);
  const stuck = Math.round(top + stickTop());
  if (reset) {
    el.scrollTop = 0;
    // 칸 머리가 자기 자리(맨 위 줄 아래 top) 위로 지나가 있으면(칸을 품은 줄 끝 가까이에서 새 항목을 연 때) 그만큼만 화면을 올려 머리를 보인다.
    const over = el.getBoundingClientRect().top - stuck;
    if (over < -1) window.scrollBy({ top: over, behavior: 'instant' });
  }
}
