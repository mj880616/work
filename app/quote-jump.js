// QUOTEJUMP PR1(요청 4474, docs/design/quotejump.md — 사용자 결정 (가) 인용 칸 아무 데나 누르면 원래 글로):
// 노트 읽는 화면에서 원래 글을 기억하는 인용 칸(ed-render.mjs가 그린 blockquote.ed-quote-link)을 누르면(또는 초점 뒤 Enter·Space)
// 원래 글(.ed-qsrc[data-qsrc=같은 id]) 자리로 올라가 그 글을 잠깐 형광으로 깜박인다. 이 모듈이 '.ed-qsrc.is-flash' 칠과 인용 칸 누르기의 유일한 주인이다.
//  - 글을 고르는 중(고른 글이 있음)이거나 인용 안 링크·단추를 누른 것이면 가지 않는다(글 고르기·밑줄·메모와 겹치지 않게).
//  - 편집 화면은 건드리지 않는다(편집 중 인용 칸 누르기 = 지금처럼 커서 두기). 저장하는 것 없음.
//  - 원래 글이 지워진 인용(ed-quote-gone)은 누를 곳이 아니다(그 칸에 '원래 글 없음' 한 줄).
// QUOTEJUMP PR2(사용자 결정 (B) 원래 글 옆 작은 '↩ 인용' 표시, 뒤로 가기도 같은 길):
//  - 원래 글로 가면 그 글 바로 뒤에 '↩ 인용' 단추 하나를 두고, 앱 공용 겹(KPTURouter.layer) 한 칸을 쌓는다.
//    단추를 누르거나 뒤로 가기를 하면 그 인용 칸 자리로 돌아가 인용 칸이 잠깐 깜박이고, 단추와 겹이 함께 사라진다(뒤로 가기 한 번 = 인용 칸).
//  - 이 '다녀오기'(trip)는 한 번에 하나다. 다른 인용 칸에서 다시 가면 같은 겹을 쓰고 돌아올 인용 칸만 바꾼다.
//  - 본문을 다시 그리면(저장·다시 열기) 다녀오기를 끝내고 겹을 돌려준다. 노트를 닫으면 노트 겹보다 먼저 이 겹을 돌려준다(endQuoteTrip).
const BOUND = new WeakSet();
let trip = null; // {root, q, chip, layer}
const FLASH_MS = 2700;
const SKIP = 'a[href],button,input,select,textarea,summary,label,[contenteditable="true"]';
const reduced = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const sourcesOf = (root, id) => [...root.querySelectorAll('.ed-qsrc[data-qsrc]')].filter(n => n.getAttribute('data-qsrc') === id);

// 그린 직후 한 번(같은 그리기 안): 누를 수 있는 인용 칸에 표시·초점 자리를 둔다. 원래 글이 이 화면에 없으면 두지 않는다.
export function decorateQuotes(root) {
  if (trip && (trip.root === root || !trip.root.isConnected)) endQuoteTrip();
  for (const q of root.querySelectorAll('blockquote.ed-quote-link[data-quote-src]')) {
    if (!sourcesOf(root, q.getAttribute('data-quote-src')).length) continue;
    q.classList.add('ed-quote-jump'); q.tabIndex = 0; q.title = '원래 글로 가기';
  }
}

// 스크롤이 멈출 때까지(세 번 같은 자리, 길어야 1.6초) 기다린다 — 깜박임이 다 보이게.
function whenStill(el, done) {
  let last = null, same = 0; const t0 = performance.now();
  const step = () => {
    const y = Math.round(el.getBoundingClientRect().top);
    same = y === last ? same + 1 : 0; last = y;
    if (same >= 3 || performance.now() - t0 > 1600) done(); else requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

// 인용 칸 q의 원래 글로 간다. 간 원래 글(첫 조각)을 돌려주고, 갈 곳이 없으면 null.
export function jumpToQuoteSource(root, q) {
  const id = q?.getAttribute?.('data-quote-src');
  const parts = id ? sourcesOf(root, id) : [];
  if (!parts.length) return null;
  const first = parts[0];
  // 접힌 접기 안의 원래 글은 그 접기를 펼친다(읽는 화면의 접기는 <details>).
  for (let d = first.closest('details'); d && root.contains(d); d = d.parentElement?.closest('details')) d.open = true;
  first.scrollIntoView({block: 'center', behavior: reduced() ? 'auto' : 'smooth'});
  first.tabIndex = -1; first.focus({preventScroll: true});
  whenStill(first, () => {
    for (const p of parts) { p.classList.remove('is-flash'); void p.offsetWidth; p.classList.add('is-flash'); }
    setTimeout(() => parts.forEach(p => p.classList.remove('is-flash')), FLASH_MS);
  });
  startTrip(root, q, parts.at(-1));
  return first;
}

// 원래 글 뒤 '↩ 인용' 단추 + 뒤로 가기 겹. 같은 본문에서 다시 가면 겹은 그대로 두고 단추·돌아올 곳만 바꾼다.
function startTrip(root, q, lastPart) {
  if (trip && trip.root !== root) endQuoteTrip();
  trip?.chip?.remove();
  const chip = document.createElement('button');
  chip.type = 'button'; chip.className = 'ed-qback'; chip.textContent = '↩ 인용';
  chip.setAttribute('aria-label', '인용 칸으로 돌아가기');
  lastPart.after(chip);
  const layer = trip?.layer || window.KPTURouter?.layer?.open('quote-jump', {close: () => { const t = endQuoteTrip({release: false}); if (t) returnToQuote(t.q); return true; }}) || null;
  trip = {root, q, chip, layer};
}

// 다녀오기를 끝낸다(단추를 지우고, release면 겹도 돌려줌 — 뒤로 가기 한 칸). 끝낸 다녀오기를 돌려준다(없으면 null).
export function endQuoteTrip({release = true} = {}) {
  const t = trip; if (!t) return null;
  trip = null; t.chip?.remove();
  if (release && t.layer) t.layer.close();
  return t;
}

// 인용 칸 자리로 돌아가 인용 칸을 잠깐 깜박인다.
function returnToQuote(q) {
  if (!q?.isConnected) return;
  q.scrollIntoView({block: 'center', behavior: reduced() ? 'auto' : 'smooth'});
  q.focus?.({preventScroll: true});
  whenStill(q, () => { q.classList.remove('is-flash'); void q.offsetWidth; q.classList.add('is-flash'); setTimeout(() => q.classList.remove('is-flash'), FLASH_MS); });
}

const chosenInside = root => { const s = window.getSelection?.(); return !!(s && !s.isCollapsed && s.rangeCount && root.contains(s.anchorNode)); };

// 읽는 본문 칸(root) 하나에 한 번만 붙인다(다시 그려도 칸이 같으면 그대로).
export function bindQuoteJump(root) {
  if (!root || BOUND.has(root)) return;
  BOUND.add(root);
  root.addEventListener('click', e => {
    if (e.defaultPrevented || e.button) return;
    const back = e.target.closest?.('button.ed-qback');
    if (back && trip?.chip === back) { e.preventDefault(); const t = endQuoteTrip(); returnToQuote(t.q); return; }
    const q = e.target.closest?.('blockquote.ed-quote-jump'); if (!q || !root.contains(q)) return;
    if (e.target.closest(SKIP) || chosenInside(root)) return;
    jumpToQuoteSource(root, q);
  });
  root.addEventListener('keydown', e => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const q = e.target; if (!(q instanceof Element) || !q.matches('blockquote.ed-quote-jump')) return;
    e.preventDefault(); jumpToQuoteSource(root, q);
  });
}
