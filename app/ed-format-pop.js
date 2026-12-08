// NOTE-노트편집기PC ②: 서식 창. PC에서 글자를 고르면(끌기·Shift+화살표) 고른 글자 바로 위에 뜨는 작은 한 줄
// [B I U S | 형광펜 글자색 | 링크 서식 삭제]. 형광펜·글자색은 그 자리에서 색 한 줄이 된다(ed-format-model.mjs 색 목록).
// 키보드: Ctrl+/ 로 들어감 → ←→ 이동 → Enter 적용 → Esc 글로 돌아옴(색 한 줄에서의 Esc는 먼저 단추 줄로). 문서는 여기서 안 바꾼다 — 고르면 편집기의 같은 명령을 부른다.
import {FORMAT_BUTTONS, highlightChoices, colorChoices, nextIndex, tipText} from './ed-format-model.mjs';

const make = (tag, className, text) => { const n = document.createElement(tag); if (className) n.className = className; if (text != null) n.textContent = text; return n; };
const WIDE = () => (typeof matchMedia === 'function' ? matchMedia('(min-width: 761px)').matches : true);

// root: 편집기 바깥 상자. view·pm: 편집기. read.mark(name) → 켜짐 여부, read.named(name) → 지금 색 이름. act(name, value): 편집기 명령 하나.
// busy(): 다른 창·끌기·한글 조합 중이면 true(그동안 서식 창은 숨는다). 폰·좁은 화면은 이번 범위 밖이라 뜨지 않는다.
export function mountFormatPop({root, view, pm, read, act, busy, only = null}) {
  // only: 편집기가 받은 단추 목록(표 칸처럼 글자만 저장하는 곳 — createDocEditor only). 그 밖의 서식은 창에 두지 않는다.
  const LIST = only ? FORMAT_BUTTONS.filter(([k]) => only.includes(k)) : FORMAT_BUTTONS;
  const box = make('div', 'ed-fmtpop'); box.hidden = true; box.setAttribute('role', 'toolbar'); box.setAttribute('aria-label', '글자 서식');
  root.append(box);
  let mode = 'main', shut = null, focusAt = 0, drawn = '';
  const keyOf = st => `${st.selection.from}:${st.selection.to}`;
  const canShow = st => st.selection instanceof pm.TextSelection && !st.selection.empty && /\S/.test(st.doc.textBetween(st.selection.from, st.selection.to, '\n', ''))
    && st.selection.$from.parent.type.name !== 'code_block';
  const buttons = () => [...box.querySelectorAll('button')];

  function draw() {
    const sig = mode + '|' + LIST.map(([k]) => (['strong', 'em', 'underline', 'strike'].includes(k) ? read.mark(k) : '')).join('') + read.named('highlight') + read.named('color');
    if (sig === drawn && !box.hidden) return;
    drawn = sig;
    const rows = [];
    if (mode === 'main') {
      let group = '';
      for (const [key, label, name, short, g] of LIST) {
        if (group && g !== group) rows.push(make('span', 'ed-fmtpop-sep'));
        group = g;
        const b = make('button', `ed-fmt ed-fmt-${key}`, label);
        b.type = 'button'; b.dataset.edFmt = key; b.title = tipText(name, short); b.setAttribute('aria-label', name); b.tabIndex = -1;
        if (['strong', 'em', 'underline', 'strike'].includes(key)) b.setAttribute('aria-pressed', String(read.mark(key)));
        if (key === 'highlight' || key === 'color') { b.setAttribute('aria-haspopup', 'true'); b.dataset.edNow = read.named(key); }
        rows.push(b);
      }
    } else {
      const isHl = mode === 'highlight', now = read.named(mode), choices = isHl ? highlightChoices() : colorChoices();
      const back = make('button', 'ed-fmt ed-fmt-back', '‹'); back.type = 'button'; back.dataset.edFmtBack = '1'; back.setAttribute('aria-label', '서식으로 돌아가기'); back.title = '돌아가기 (Esc)'; back.tabIndex = -1;
      rows.push(back, make('span', 'ed-fmtpop-sep'));
      for (const [v, text] of choices) {
        const b = make('button', 'ed-fmt ed-fmt-swatch'); b.type = 'button'; b.dataset.edFmtPick = v; b.tabIndex = -1; b.title = `${isHl ? '형광펜' : '글자색'} ${text}`; b.setAttribute('aria-label', `${isHl ? '형광펜' : '글자색'} ${text}`);
        b.setAttribute('aria-pressed', String(now === v));
        b.append(make(isHl ? 'mark' : 'span', isHl ? `ed-hl ed-hl-${v}` : `ed-c ed-c-${v}`, isHl ? '가' : '가'));
        rows.push(b);
      }
      const none = make('button', 'ed-fmt ed-fmt-none', '없음'); none.type = 'button'; none.dataset.edFmtPick = ''; none.tabIndex = -1; none.setAttribute('aria-label', `${isHl ? '형광펜' : '글자색'} 없음`); none.setAttribute('aria-pressed', String(!now));
      rows.push(none);
    }
    box.replaceChildren(...rows);
    const list = buttons();
    (list[Math.min(focusAt, list.length - 1)] || list[0])?.setAttribute('tabindex', '0');
  }
  function place() {
    const st = view.state;
    if (view.isDestroyed || !WIDE() || !canShow(st) || busy() || shut === keyOf(st) || !(view.hasFocus() || box.contains(document.activeElement))) { hide(); return; }
    const was = box.hidden;
    box.hidden = false; draw();
    let start, end;
    try { start = view.coordsAtPos(st.selection.from, 1); end = view.coordsAtPos(st.selection.to, -1); } catch { hide(); return; }
    const vw = window.visualViewport?.width || innerWidth, r = box.getBoundingClientRect();
    const left = start.top === end.top ? (start.left + end.right) / 2 - r.width / 2 : start.left;
    let top = start.top - r.height - 6;
    if (top < 8) top = end.bottom + 6; // 위에 자리가 없으면 아래(그 아래에 [인용] 창이 있으면 그 아래)
    if (top >= end.bottom && !root.querySelector('.ed-qmenu')?.hidden) top = end.bottom + 6 + (root.querySelector('.ed-qmenu')?.getBoundingClientRect().height || 0) + 6;
    box.style.left = `${Math.round(Math.max(8, Math.min(left, vw - r.width - 8)))}px`;
    box.style.top = `${Math.round(Math.max(8, top))}px`;
    if (was) box.dataset.shown = '1';
  }
  function hide() { if (box.hidden) return; box.hidden = true; delete box.dataset.shown; drawn = ''; mode = 'main'; }
  const setFocus = i => { const list = buttons(); if (!list.length) return; focusAt = Math.max(0, Math.min(i, list.length - 1)); list.forEach((b, k) => { b.tabIndex = k === focusAt ? 0 : -1; }); list[focusAt].focus({preventScroll: true}); };
  // 색 한 줄에서 단추 줄로(초점은 그 색 단추로).
  function backToMain(keepFocus) {
    const was = mode; mode = 'main'; drawn = ''; draw();
    if (keepFocus) setFocus(Math.max(0, LIST.findIndex(([k]) => k === was)));
  }
  function leave() { shut = keyOf(view.state); mode = 'main'; drawn = ''; view.focus(); place(); }

  // 마우스: 창을 눌러도 글자 고른 것이 풀리지 않게 하고(mousedown 막음), 누르면 그 명령을 한다.
  box.addEventListener('mousedown', e => e.preventDefault());
  box.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    const byKey = e.detail === 0; // 키보드(Enter·Space)로 누른 것이면 초점이 창에 남는다
    const index = buttons().indexOf(b);
    if (b.dataset.edFmtBack) { backToMain(byKey); return; }
    if ('edFmtPick' in b.dataset) { act(mode, b.dataset.edFmtPick); backToMain(byKey); if (!byKey) view.focus(); place(); return; }
    const key = b.dataset.edFmt;
    if (key === 'highlight' || key === 'color') { mode = key; drawn = ''; draw(); if (byKey) setFocus(0); return; }
    if (key === 'link') { act('link'); return; }
    act(key); drawn = ''; draw(); if (byKey) setFocus(index); else view.focus();
  });
  box.addEventListener('keydown', e => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (mode !== 'main') backToMain(true); else leave(); return; }
    if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) { e.preventDefault(); setFocus(nextIndex(focusAt, buttons().length, e.key)); }
    if (e.key === 'Tab') { e.preventDefault(); leave(); }
  });
  box.addEventListener('focusin', e => { const i = buttons().indexOf(e.target.closest('button')); if (i >= 0) focusAt = i; });
  const follow = () => { if (!box.hidden) place(); };
  window.addEventListener('scroll', follow, true); window.addEventListener('resize', follow);
  return {
    update: place,
    // Ctrl+/ : 고른 글이 있으면 서식 창 첫 단추로 들어간다.
    enter() { const st = view.state; if (!WIDE() || !canShow(st)) return false; shut = null; mode = 'main'; drawn = ''; box.hidden = true; place(); if (box.hidden) return false; setFocus(0); return true; },
    isOpen: () => !box.hidden, hasFocus: () => box.contains(document.activeElement),
    destroy() { window.removeEventListener('scroll', follow, true); window.removeEventListener('resize', follow); box.remove(); },
  };
}
