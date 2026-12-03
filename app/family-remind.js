// FAMILY-기억알림(요청함 11/12 10:40, 시안 docs/design/mockups/family-note-remind.html ①②③, 명진 10:47 "나"): '잊지 말기' 화면 맨 위
// '가족 · 기억할 것 n/전체' 칸. 가족 '잊지 말기' 노트(가장 최근에 고친 것 하나)의 줄 3줄을 날마다 바꿔 보인다(오래 못 본 줄 먼저).
// - [↻ 다른 줄]: 다음 3줄. [노트 열기 ›]: 그 노트. 줄 ⋯: [노트에서 보기] [과거 기록으로] — 노트 화면(가족 노트)의 [줄 정리]와 같은 메뉴(family-remind-menu.js).
// - [과거 기록으로]: 그 줄을 같은 폴더 '과거 기록' 노트로 옮긴다(family-note-send.js moveToPast, 지우지 않음) → '과거 기록으로 옮겼어요 · 되돌리기'.
// - 본 기록은 서버(노트 metadata.remind, basket-data.js setNoteRemind). 기기 저장 없음. 가족 노트가 없거나 비면 칸을 그리지 않는다.
// - AI를 쓰지 않고, 이 칸의 글은 어디에도 넘기지 않는다(보이기만). 이 파일이 이 칸의 유일한 renderer다.
// - FORGET-업무노트(2026-11-28 사용자 결정): 같은 부품을 kind 'work'로 한 번 더 붙이면 '업무 · 기억할 것'(업무 노트, family-note-send.mjs LISTS.work).
//   규칙·본 기록·[↻ 다른 줄]·줄 ⋯ [과거 기록으로]가 모두 같고, 칸 이름과 읽는 노트만 다르다.
import {esc} from './notice-box.mjs';
import {seoulDateKey} from './meeting-time.js';
import {readRemind, remindLines, pickToday, pickOther} from './family-remind-model.mjs';
import {openRemindMenu, remindMenuFollower} from './family-remind-menu.js';
import {keepMenus} from './anchored-menu.js';
import {listSpec, REMIND_CHANGED} from './family-note-send.mjs';
import {lockedOrigins, splitLocked} from './lock-origin.mjs';
import {lockedLineHtml} from './locked-line.mjs';

export function mountFamilyRemind(host, {rt = window.KPTURuntime, win = window, kind = 'family'} = {}) {
  if (!host) return null;
  const spec = listSpec(kind), head = esc(spec.head);
  let note = null, origin = null, picks = [], total = 0, run = 0, status = '', hidden = 0; // hidden: 통화·텔레그램에서 온 줄 중 잠겨 가린 수(LOCK-가족기억줄)
  const ws = () => rt.context?.read?.()?.workspace?.id || '';

  // MENU-자리나머지: 줄 ⋯ 메뉴를 연 채 다시 그려도(다시 읽기·다른 화면 알림) 열린 메뉴는 같은 줄의 새 ⋯에 붙고, 그 줄이 없어지면 닫힌다(공용 keepMenus).
  function paint() { return keepMenus([remindMenuFollower], {attrs: ['data-fam-more'], root: host}, paintNow); }
  // S69 보드잠금가림 전수: 그 가족 노트가 잠근 노트 폴더에 들어 있고 아직 안 풀었으면 줄 대신 '잠김'(판정은 feature-lock.js 한 곳). 풀리면 다시 그린다.
  const locked = () => !!note && !!win.KPTUFeatureLock?.noteHidden?.(note);
  // LOCK-전용노트: 통화·텔레그램에서 온 줄은 전용 노트(origin)에만 있다. 그 노트는 통화·텔레그램 잠금을 따라 가려지고(feature-lock.js noteHidden), 가려진 동안은 줄 수만 센다.
  // 본 기록(metadata.remind)은 보통 노트에 두고, 보통 노트가 아직 없으면 전용 노트에 둔다.
  const base = () => note || origin;
  const originHidden = () => !!origin && !!win.KPTUFeatureLock?.noteHidden?.(origin);
  function paintNow() {
    if (!base() || (!picks.length && !hidden)) { host.hidden = true; host.innerHTML = ''; return; }
    if (locked()) { host.hidden = false; host.innerHTML = `<div class="nbx-head"><span class="nbx-title">${head}</span><span class="nbx-faint" data-fam-locked data-lock-here="notes">잠김 <button type="button" class="row-act lk-open">풀기</button></span></div>`; return; }
    host.hidden = false;
    // 공용 상자(notice-box: .nbx 머리 줄·줄·⋯·상태 줄) 그대로. 이 칸 CSS는 자리만 정한다(basket.css).
    const other = total > picks.length ? '<button type="button" class="row-act" data-fam-other>↻ 다른 줄</button>' : '';
    const lockLine = hidden ? lockedLineHtml({features: ['calls', 'telegram'], label: '통화·텔레그램', count: hidden, cls: 'nbx-faint', attrs: 'data-fam-tg-locked'}) : '';
    host.innerHTML = `<div class="nbx-head"><span class="nbx-title">${head}</span>${picks.length ? `<span class="nbx-faint">${picks.length}/${total}</span>` : ''}<span class="nbx-acts">${other}<button type="button" class="row-act" data-fam-open>노트 열기 ›</button></span></div>`
      + `<ul class="nbx-list">${picks.map(p => `<li class="nbx-item" data-fam-line="${esc(p.key)}"><p class="nbx-body fam-remind-text">${esc(p.text)}</p><button type="button" class="icon-btn nbx-more" data-fam-more="${esc(p.key)}" aria-label="${esc(`메뉴: ${p.text}`)}" aria-haspopup="true" aria-expanded="false"><span class="more-dots" aria-hidden="true">⋯</span></button></li>`).join('')}</ul>`
      + lockLine
      + `<p class="nbx-status" role="status" aria-live="polite" data-fam-status>${esc(status)}</p>`;
  }
  async function save(next) {
    const at = base();
    if (!next || !at) return;
    try {
      const {setNoteRemind} = await import('./basket-data.js');
      const saved = await setNoteRemind(at, next, rt);
      if (saved?.metadata && note?.id === saved.id) note = {...note, metadata: saved.metadata, updated_at: saved.updated_at || note.updated_at};
      else if (saved?.metadata && origin?.id === saved.id) origin = {...origin, metadata: saved.metadata, updated_at: saved.updated_at || origin.updated_at};
    } catch { /* 본 기록을 못 남기면 다음에 다시 고른다(화면은 그대로) */ }
  }
  async function refresh() {
    const mine = ++run, owner = ws();
    if (!owner) { note = null; origin = null; picks = []; hidden = 0; paint(); return; }
    let row = null, dedicated = null;
    try {
      const m = await import('./family-note-send.js');
      [row, [dedicated = null]] = await Promise.all([m.readRemindNote(rt, spec.kind), m.readOriginNotes(rt, spec.kind, {withDoc: true}), win.KPTUFeatureLock?.ready?.()]);
    } catch { row = null; dedicated = null; }
    if (mine !== run || owner !== ws()) return;
    note = row; origin = dedicated;
    const got = compute();
    paint();
    if (got.next && !locked()) await save({...got.next}); // 잠긴 동안은 '본 줄'로 적지 않는다(보이지 않았으므로)
  }
  // 오늘의 줄: 통화·텔레그램에서 온 줄이 잠겨 있으면 뽑기·전체 수·'다른 줄' 어디에도 넣지 않고 hidden으로만 센다. 잠금이 풀리면 다시 계산한다.
  const visible = () => {
    const mine = splitLocked(note ? remindLines(note.doc).map(l => ({...l, noteId: note.id})) : [], lockedOrigins(win));
    const dedicated = origin ? remindLines(origin.doc) : [];
    if (originHidden()) return {shown: mine.shown, hidden: mine.hidden + dedicated.length};
    const seen = new Set(mine.shown.map(l => l.key));
    return {shown: [...mine.shown, ...dedicated.filter(l => !seen.has(l.key)).map(l => ({...l, noteId: origin.id}))], hidden: mine.hidden};
  };
  function compute() {
    const {shown, hidden: n} = visible();
    const got = pickToday(shown, readRemind(base()?.metadata), seoulDateKey());
    picks = got.picks; total = got.total; hidden = n;
    return got;
  }
  async function other() {
    if (!base() || locked()) return;
    const got = pickOther(visible().shown, readRemind(base().metadata), seoulDateKey());
    picks = got.picks; total = got.total; status = ''; paint();
    await save(got.next);
  }
  async function openNote() {
    const at = note || (originHidden() ? null : origin);
    if (!at?.id) return;
    const tasks = await import('./basket-note-tasks.js');
    tasks.requestNoteDocOpen(at.id, rt);
    win.KPTURouter?.go?.('basket', {source: 'delegated'});
  }
  host.addEventListener('click', event => {
    const b = event.target.closest?.('button');
    if (!b || !host.contains(b) || b.disabled) return;
    if (b.dataset.famOther !== undefined) { void other(); return; }
    if (b.dataset.famOpen !== undefined) { void openNote(); return; }
    const key = b.dataset.famMore;
    const line = key && picks.find(p => p.key === key);
    if (line) openRemindMenu(b, {rt, noteId: line.noteId || base().id, text: line.text, kind: spec.kind, row: b.closest('li'),
      onOpen: () => void openNote(),
      onMoved: () => { status = ''; },
      onUndone: () => { status = ''; },
      onFail: message => { status = message; paint(); }});
  });
  win.addEventListener('kptu:feature-lock-changed', () => { if (!host.isConnected) return; if (base()) compute(); paint(); }); // 풀면 가렸던 줄이 다시 후보에 든다
  win.addEventListener('kptu:session-changed', () => { run++; note = null; origin = null; picks = []; total = 0; hidden = 0; status = ''; paint(); });
  // 노트 화면에서 줄을 옮기거나 노트를 고치면 다시 읽는다(family-remind-menu.js가 보냄).
  win.addEventListener(REMIND_CHANGED, () => { if (host.isConnected) void refresh(); });
  paint();
  return {refresh};
}
