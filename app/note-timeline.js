// X2-2 노트 기록 화면(요청 4187번, 설계 docs/design/note-timeline.md 3·3-1절, 식물 plants.md 8-1, 사용자 결정 2026-12-13 ③ [본문|기록] 탭 ·
// 2026-12-16 C① '날짜 머리 + 사진 크게'). 기록이 켜진 폴더(app_note_folders.timeline_def, 위 폴더에서 물려받음)의 노트를 열면
// 본문 위에 탭 머리 [본문] [기록 n] + 한 문장 요약('기록 n개 · 마지막 3일 전')이 늘 보이고, [기록] 탭은 날짜 머리 + 기록 덩어리(아이콘 칩·코멘트·사진 크게).
// - 탭 바꾸기: 누르기 · ← → 키 · 좌우 밀기(공용 side-swipe.js — 입력 칸·사진 줄·창 안에서는 받지 않음). 본문/기록 어느 쪽인지는 읽기 칸의
//   data-tl-view 하나가 정하고 모양(note-timeline 절, ui-standard.css)이 본문 칸들을 접는다 — 다른 그리기 주인의 hidden을 건드리지 않는다.
// - 탭 머리는 노트를 여는 첫 그림에 함께 그린다(폴더 설정은 이미 있음). 기록 개수만 받은 뒤 같은 자리 숫자 칸(폭 미리 잡음)에 채운다.
// - [+ 기록]·⋯ [고치기]: 아래 판(bottom-sheet.js) — 날짜(달력)·아이콘 칩·숫자(숫자 아이콘을 켰을 때)·코멘트·이 노트 첨부 사진 고르기 → [저장].
// - ⋯·꾹 누르기·우클릭·Shift+F10이 같은 메뉴(공용 row-menu.js): [고치기] · ─ · [삭제](휴지통, 묻지 않고 '휴지통으로 옮겼어요 [되돌리기]').
// - 사진을 누르면 공용 크게 보기(photo-view.js) — 이 노트 기록 사진을 날짜 순으로 넘긴다.
// 계산은 note-timeline-model.mjs, 저장은 note-timeline-data.js(주인만 RLS). 마지막에 본 탭은 아직 저장하지 않는다(열 때 늘 본문 — 9절 남은 일). 기기 저장 없음.
import {groupByDay, timelineSummary, dayHead, markOf, liveMarks, entryBody, entryLine, notePhotoFiles, seoulDay} from './note-timeline-model.mjs';
import {markIconHtml} from './note-timeline-icons.mjs';
import {waitInlineHtml} from './wait-state.js';
import {listNoteTimeline, addNoteTimeline, editNoteTimeline, trashNoteTimeline, restoreNoteTimeline} from './note-timeline-data.js';
import {openBottomSheet, closeBottomSheet} from './bottom-sheet.js';
import {openRowMenu, bindRowMenuInput} from './row-menu.js';
import {notify} from './small-notice.js';
import {photoElement} from './diary-data.js';
import {openPhotoView} from './photo-view.js';
import {bindSideSwipe} from './side-swipe.js';

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const numText = (n, unit = '') => (typeof n === 'number' ? `${n.toLocaleString('ko-KR', {maximumFractionDigits: 10})}${unit}` : '');
const MORE = '<span class="more-dots" aria-hidden="true">⋯</span>';

function chipHtml(def, row, key) {
  const m = markOf(def, key), n = row?.nums?.[key];
  return `<span class="note-tl-mark${m.warn ? ' is-warn' : ''}" data-tl-mark-chip="${esc(key)}">${markIconHtml(m.icon)}${esc(m.label)}${typeof n === 'number' ? ` <b>${esc(numText(n, m.unit || ''))}</b>` : ''}</span>`;
}
function itemHtml(def, row) {
  const marks = (row.marks || []).map(k => chipHtml(def, row, k)).join('');
  const memo = row.memo ? `<p class="note-tl-memo" data-tl-memo>${esc(row.memo)}</p>` : '';
  const by = row.source === 'claude' ? '<span class="note-tl-by">Claude</span>' : '';
  return `<div class="note-tl-item" data-tl-item="${esc(row.id)}" tabindex="0" aria-label="${esc(entryLine(row, def) || '기록')}">`
    + `<div class="note-tl-top"><span class="note-tl-marks">${marks}</span>${by}<button type="button" class="icon-btn basket-icon-button note-tl-more" data-tl-more="${esc(row.id)}" aria-label="기록 메뉴" aria-haspopup="true">${MORE}</button></div>`
    + memo + (row.photo_files?.length ? `<div class="note-tl-photos" data-tl-photos="${esc(row.id)}"></div>` : '') + '</div>';
}
function listHtml(def, rows) {
  if (rows === null) return `<div class="note-tl-wait" data-tl-wait>${waitInlineHtml()}</div>`;
  const groups = groupByDay(rows);
  if (!groups.length) return '<div class="note-tl-empty" data-tl-empty><button type="button" class="row-act" data-tl-add>+ 기록</button></div>';
  return groups.map(g => `<section class="note-tl-day" data-tl-day="${esc(g.day)}"><h4 class="note-tl-day-head">${esc(dayHead(g.day))}</h4>${g.rows.map(r => itemHtml(def, r)).join('')}</section>`).join('');
}

/**
 * read: 노트 읽기 칸([data-note-read]), box: 그 안의 [data-note-tl] 칸. busy(): 노트가 고치는 중이면 참(밀기·탭 바꾸기 안 받음).
 * paint(note, def)로 그린다(같은 노트면 받은 기록을 다시 받지 않음). def가 없으면 칸을 비우고 본문만.
 */
export function mountNoteTimeline({read, box, rt = window.KPTURuntime, busy = () => false}) {
  const st = {noteId: null, note: null, def: null, rows: null, missing: false, tab: 'body', seq: 0, drawn: ''};
  const live = () => !!(st.def && st.note && !st.missing);
  const setTab = (tab, {focus = false} = {}) => {
    if (!live() || (tab !== 'body' && tab !== 'log')) return;
    st.tab = tab; render();
    if (focus) box.querySelector(`[data-tl-tab="${tab}"]`)?.focus();
  };
  async function load() {
    const id = st.noteId, seq = ++st.seq;
    try {
      const rows = await listNoteTimeline(id, rt);
      if (seq !== st.seq || id !== st.noteId) return;
      if (rows === null) { st.missing = true; render(); return; }
      st.rows = rows; render();
    } catch {
      if (seq !== st.seq || id !== st.noteId) return;
      st.rows = []; render();
      notify('기록을 불러오지 못했어요.', {error: true});
    }
  }
  function paintPhotos() {
    const note = st.note, files = new Map(notePhotoFiles(note).map(f => [f.drive_file_id, f]));
    for (const holder of box.querySelectorAll('[data-tl-photos]')) {
      const row = st.rows?.find(r => r.id === holder.dataset.tlPhotos); if (!row) continue;
      const figs = (row.photo_files || []).map(id => files.get(id)).filter(Boolean).map(file => {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'note-photo-open note-tl-photo'; b.dataset.tlPhoto = file.drive_file_id; b.dataset.tlRow = row.id;
        b.setAttribute('aria-label', `${file.file_name || '사진'} 크게 보기`);
        b.append(photoElement(note, file, 'large', {label: file.file_name || '기록 사진', rt, link: false}));
        return b;
      });
      holder.replaceChildren(...figs);
      if (!figs.length) holder.innerHTML = '<span class="note-tl-gone">붙인 사진이 노트에서 빠졌어요.</span>';
    }
  }
  function render() {
    if (!live()) { st.drawn = ''; box.replaceChildren(); box.hidden = true; delete read.dataset.tlView; return; }
    // 같은 노트·같은 탭·같은 기록·같은 첨부면 다시 그리지 않는다(정보 줄이 다시 그려질 때 사진 칸이 다시 받지 않게 — 깜박임 없음).
    const key = JSON.stringify([st.noteId, st.tab, st.def, st.rows && st.rows.map(r => [r.id, r.version]), notePhotoFiles(st.note).map(f => f.drive_file_id), seoulDay()]);
    if (key === st.drawn && !box.hidden) return;
    st.drawn = key;
    const n = st.rows ? groupByDay(st.rows).reduce((s, g) => s + g.rows.length, 0) : null;
    const log = st.tab === 'log';
    read.dataset.tlView = st.tab;
    box.hidden = false;
    box.innerHTML = `<div class="note-tl-head"><div class="note-tl-tabs ds-seg" role="tablist" aria-label="본문과 기록">`
      + `<button type="button" class="ds-seg-btn" role="tab" id="noteTlTabBody" data-tl-tab="body" aria-selected="${!log}" tabindex="${log ? -1 : 0}" aria-controls="noteTlPanel">본문</button>`
      + `<button type="button" class="ds-seg-btn" role="tab" id="noteTlTabLog" data-tl-tab="log" aria-selected="${log}" tabindex="${log ? 0 : -1}" aria-controls="noteTlPanel">기록<span class="note-tl-n" data-tl-n>${n === null ? '' : n}</span></button></div>`
      + `<span class="note-tl-sum" data-tl-sum>${st.rows ? esc(timelineSummary(st.rows, seoulDay())) : ''}</span>`
      + (log ? '<button type="button" class="row-act note-tl-add" data-tl-add>+ 기록</button>' : '') + '</div>'
      + (log ? `<div class="note-tl-list" id="noteTlPanel" role="tabpanel" aria-labelledby="noteTlTabLog" data-tl-list>${listHtml(st.def, st.rows)}</div>` : '');
    if (log) paintPhotos();
  }

  // ---- [+ 기록]·고치기 판 ----
  function formHtml(row) {
    const today = seoulDay(), def = st.def, picked = new Set(row?.marks || []);
    // 고칠 때 숨긴 아이콘이 이미 켜져 있으면 그것도 보인다(끄기만 할 수 있음).
    const marks = [...liveMarks(def), ...(row?.marks || []).filter(k => !liveMarks(def).some(m => m.key === k)).map(k => markOf(def, k))];
    const chips = marks.map(m => `<button type="button" class="ds-chip note-tl-chip${m.warn ? ' is-warn' : ''}" data-tl-pick-mark="${esc(m.key)}" aria-pressed="${picked.has(m.key)}">${markIconHtml(m.icon)}${esc(m.label)}</button>`).join('');
    const nums = marks.filter(m => m.num).map(m => `<label class="note-tl-num" data-tl-num-row="${esc(m.key)}"${picked.has(m.key) ? '' : ' hidden'}>${markIconHtml(m.icon)}${esc(m.label)}`
      + `<input type="text" inputmode="decimal" data-tl-num="${esc(m.key)}" value="${esc(numText(row?.nums?.[m.key]).replace(/,/g, ''))}" autocomplete="off">${m.unit ? `<span>${esc(m.unit)}</span>` : ''}</label>`).join('');
    const photos = notePhotoFiles(st.note), had = new Set(row?.photo_files || []);
    const photoBox = photos.length
      ? `<div class="note-tl-pick-photos" role="group" aria-label="사진 선택" data-tl-pick-photos data-had="${esc([...had].join(' '))}"></div>`
      : '<p class="note-tl-hint">이 노트에 붙은 사진이 없어요. 본문에 사진을 붙이면 여기서 선택할 수 있어요.</p>';
    return `<form class="note-tl-form" data-tl-form novalidate><h3 class="note-tl-form-title">${row ? '기록 수정' : '기록 더하기'}</h3>`
      + `<label class="note-tl-field">날짜<input type="date" data-tl-day value="${esc(row?.day || today)}" max="${today}" min="2000-01-01" required></label>`
      + (chips ? `<div class="note-tl-chips" role="group" aria-label="아이콘">${chips}</div>` : '') + nums
      + `<label class="note-tl-field">코멘트<textarea data-tl-memo-in data-autogrow rows="3" maxlength="1000">${esc(row?.memo || '')}</textarea></label>`
      + photoBox + '<p class="note-tl-err" data-tl-err role="alert" hidden></p>'
      + '<div class="save-row note-tl-save-row"><button type="button" class="secondary" data-tl-cancel>취소</button><button type="button" class="primary" data-tl-save>저장</button></div></form>';
  }
  function openForm(row = null, trigger = null) {
    if (!live() || busy()) return;
    const note = st.note, noteId = note.id;
    const sheet = openBottomSheet({id: 'noteTlSheet', className: 'note-tl-sheet', label: row ? '기록 수정' : '기록 더하기', html: formHtml(row), trigger,
      onClick: (b) => {
        if (b.matches('[data-tl-cancel]')) { sheet.close(); return; }
        if (b.matches('[data-tl-pick-mark]')) {
          const on = b.getAttribute('aria-pressed') !== 'true'; b.setAttribute('aria-pressed', String(on));
          const numRow = sheet.panel.querySelector(`[data-tl-num-row="${b.dataset.tlPickMark}"]`); if (numRow) numRow.hidden = !on;
          return;
        }
        if (b.matches('[data-tl-pick-photo]')) { b.setAttribute('aria-pressed', String(b.getAttribute('aria-pressed') !== 'true')); return; }
        if (b.matches('[data-tl-save]')) void save();
      }});
    const panel = sheet.panel;
    const files = new Map(notePhotoFiles(note).map(f => [f.drive_file_id, f]));
    // 사진 고르기 칸: 사진 그림 칸(노트 사진 칸 note-photos.js와 같이 DOM으로 만든다). 누름 = 고름/뺌(aria-pressed).
    const pickBox = panel.querySelector('[data-tl-pick-photos]');
    if (pickBox) {
      const had = new Set((pickBox.dataset.had || '').split(' ').filter(Boolean));
      pickBox.replaceChildren(...[...files.values()].map(file => {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'note-tl-pick-photo'; b.dataset.tlPickPhoto = file.drive_file_id;
        b.setAttribute('aria-pressed', String(had.has(file.drive_file_id))); b.setAttribute('aria-label', file.file_name || '사진');
        b.append(photoElement(note, file, 'small', {label: file.file_name || '사진', rt, link: false}));
        return b;
      }));
    }
    let saving = false;
    async function save() {
      if (saving) return;
      const err = panel.querySelector('[data-tl-err]');
      const input = {
        day: panel.querySelector('[data-tl-day]')?.value,
        marks: [...panel.querySelectorAll('[data-tl-pick-mark][aria-pressed="true"]')].map(b => b.dataset.tlPickMark),
        nums: Object.fromEntries([...panel.querySelectorAll('[data-tl-num]')].map(i => [i.dataset.tlNum, i.value])),
        memo: panel.querySelector('[data-tl-memo-in]')?.value,
        photos: [...panel.querySelectorAll('[data-tl-pick-photo][aria-pressed="true"]')].map(b => b.dataset.tlPickPhoto),
      };
      let body;
      try { body = entryBody(input, {today: seoulDay(), def: st.def, photoIds: [...files.keys()]}); }
      catch (e) { err.textContent = e.message; err.hidden = false; return; }
      saving = true; panel.querySelector('[data-tl-save]').disabled = true;
      try {
        const saved = row ? await editNoteTimeline(row, body, rt) : await addNoteTimeline(noteId, body, rt);
        if (st.noteId === noteId) {
          st.rows = row ? (st.rows || []).map(r => (r.id === saved.id ? saved : r)) : [saved, ...(st.rows || [])];
          st.tab = 'log'; render();
        }
        sheet.close();
        notify(row ? '기록을 수정했어요.' : '기록을 더했어요.');
      } catch (e) {
        err.textContent = e?.message || '기록을 저장하지 못했어요.'; err.hidden = false;
        if (e?.code === 'timeline_changed' && st.noteId === noteId) void load();
      } finally { saving = false; const s = panel.querySelector('[data-tl-save]'); if (s) s.disabled = false; }
    }
    panel.querySelector(row ? '[data-tl-memo-in]' : '[data-tl-day]')?.focus();
  }

  // ---- 기록 메뉴 ----
  async function trash(row) {
    const noteId = st.noteId;
    try {
      await trashNoteTimeline(row.id, rt);
      if (st.noteId === noteId) { st.rows = (st.rows || []).filter(r => r.id !== row.id); render(); }
      notify('기록을 휴지통으로 옮겼어요.', {label: '기록 삭제', undo: async () => {
        const back = await restoreNoteTimeline(row.id, rt);
        if (st.noteId === noteId) { st.rows = [back, ...(st.rows || []).filter(r => r.id !== back.id)]; render(); }
      }});
    } catch (e) { notify(e?.message || '기록을 휴지통으로 옮기지 못했어요.', {error: true}); }
  }
  function openMenu(itemEl, at = null) {
    const row = st.rows?.find(r => r.id === itemEl?.dataset.tlItem); if (!row || busy()) return;
    const trigger = at ? itemEl : itemEl.querySelector('[data-tl-more]') || itemEl;
    openRowMenu(trigger, {key: 'tl:' + row.id, label: '기록 메뉴', at, row: itemEl,
      items: [{id: 'edit', label: '수정'}, {id: 'delete', label: '삭제', sep: true, last: true}],
      run: id => { if (id === 'edit') openForm(row, trigger); else if (id === 'delete') void trash(row); }});
  }

  // ---- 입력 ----
  box.addEventListener('click', e => {
    const t = e.target instanceof Element ? e.target : null; if (!t || !live()) return;
    const tab = t.closest('[data-tl-tab]'); if (tab) { setTab(tab.dataset.tlTab); return; }
    if (t.closest('[data-tl-add]')) { openForm(null, t.closest('[data-tl-add]')); return; }
    const more = t.closest('[data-tl-more]'); if (more) { openMenu(more.closest('[data-tl-item]')); return; }
    const shot = t.closest('[data-tl-photo]');
    if (shot) {
      if (t.closest('[data-img-retry]')) return;
      const files = new Map(notePhotoFiles(st.note).map(f => [f.drive_file_id, f]));
      // 이 노트 기록 사진을 날짜 순(옛날 → 최근)으로 넘긴다. 같은 사진이 여러 기록에 있으면 한 번만.
      const order = [];
      for (const g of [...groupByDay(st.rows)].reverse()) for (const r of [...g.rows].reverse()) for (const id of r.photo_files || []) if (files.has(id) && !order.includes(id)) order.push(id);
      const list = order.map(id => files.get(id)), file = files.get(shot.dataset.tlPhoto);
      if (file) openPhotoView({row: st.note, file, files: list, trigger: shot, rt});
    }
  });
  box.addEventListener('keydown', e => {
    const tab = e.target instanceof Element ? e.target.closest('[data-tl-tab]') : null;
    if (!tab || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
    e.preventDefault(); setTab(e.key === 'ArrowRight' ? 'log' : 'body', {focus: true});
  });
  bindRowMenuInput(box, {item: '[data-tl-item]', open: (el, at) => openMenu(el, at), skip: '[data-tl-photo],[data-tl-more]'});
  // 좌우 밀기: 본문에서 왼쪽으로 밀면 기록, 기록에서 오른쪽으로 밀면 본문(끝에서는 그대로). 사진 줄·입력 칸·창 안은 공용 판정이 뺀다.
  bindSideSwipe(read, {key: 'tlSwipe', enabled: () => live() && !busy() && !!read.offsetParent,
    skip: t => !!t.closest('[data-tl-photos],.note-tl-pick-photos'),
    onSwipe: dir => { if (dir === 1 && st.tab === 'body') setTab('log'); else if (dir === -1 && st.tab === 'log') setTab('body'); }});

  return {
    paint(note, def) {
      if (!note || !def) { st.noteId = null; st.note = null; st.def = null; st.rows = null; st.seq++; closeBottomSheet(); render(); return; }
      const same = st.noteId === note.id;
      st.note = note; st.def = def;
      if (!same) { st.noteId = note.id; st.rows = null; st.missing = false; st.tab = 'body'; render(); void load(); return; }
      render();
    },
    reset() { st.noteId = null; st.note = null; st.def = null; st.rows = null; st.seq++; render(); },
    get tab() { return st.tab; },
  };
}
