// S46-27 주간보고 '1. 요청사항 › 3) 상집 논의 요청' 표(요청함 10/31 00:24, 시안 확정 10/31 21:15): 줄마다 '안건 한 줄 + 짧은 설명 + 관련 조직 고르기',
// 제목 줄 오른쪽 [+ 추가]·줄 끝 ⋯([고치기]·[빼기])·⠿로 끌어 순서(WEEKLY-화면디자인정리 11/01)(폰은 길게 눌러 끌기, 키보드는 ⠿에서 위·아래 — reorder-drag.js). 2) 주요 일정 표(weekly-hq-schedule.js)와
// 같은 모양·같은 부품·같은 저장(그 주 주간보고 행 draft.discuss, weekly-draft-store.js changeWeekDocs: 다시 읽고 그 칸만 바꿔 조건부 쓰기).
// 두 자리 — [주간 정리](place 'weekly')와 한글 파일 상자 1. 요청사항(place 'box') — 를 이 모듈 하나가 그린다. 고치기 상태는 자리마다, 자료는 하나.
// 관련 조직은 내 담당조직(my-organizations.js 규칙)에서 고른다. 브라우저 저장소에 아무것도 두지 않는다(조직 이름 목록은 이 화면 메모리에만).
// S67-29(요청함 11/20 13:00·13:02): 줄 입력 칸에 [한글 파일 올리기](끌어 놓기도). 원본은 자료실로(discuss-doc.js), 줄에는 연결만(file {id, name}).
// 올린 문서의 제목·첫 문단은 안건·설명이 비어 있을 때만 채운다(사람이 수정). 한글 파일을 만들면 그 문서 본문이 이 안건 아래에 그대로 들어간다.
import {changeWeekDocs, withDiscuss, draftDiscuss, withLinePick} from './weekly-draft-store.js';
import {withDiscussRow, withoutDiscussRow, movedDiscussRow, discussText, cleanDiscussRow, DISCUSS_MAX, DISCUSS_LIMITS} from './weekly-discuss.mjs';
import {pickMyOrganizations} from './my-organizations.js';
import {mountReorder} from './reorder-drag.js';
import {emptyEl, waitHtml} from './wait-state.js';
import {rowMore, partAdd} from './row-more.js'; // WEEKLY-화면디자인정리: 줄 끝 ⋯ · 제목 줄 오른쪽 [+ 추가]
import {colGripHtml} from './weekly-cols.js'; // WEEKLY-조직이름한줄 덧붙임: 칸 폭 끌기 손잡이
import {fitAll} from './auto-grow.js'; // UI-줄입력늘어나기: 글만큼 늘어나는 공용 칸
import {word} from './brand/brand.mjs';
import {putUploadLabel} from './upload-label.mjs';

// ⑤-3b: 절 이름은 '내 양식' 제목(model.titles.discuss, weekly-screen-titles.mjs) — 코드에 박지 않는다.
const named = (title, rest) => `${title ? `${title} ` : ''}${rest}`;
const TEXT = Object.freeze({
  missing:title => named(title, '저장 칸이 아직 준비되지 않았어요(서버 적용 전).'),
  failed:title => named(title, '줄을 불러오지 못했어요.'),
  saveFailed:'저장하지 못했어요. 잠시 뒤 다시 해 주세요.',
  noTitle:'안건을 적어 주세요.',
  full:`줄은 ${DISCUSS_MAX}개까지예요.`,
});
const encode = encodeURIComponent;
const places = new Map(); // place → {ui, drag}
function fresh(start) { return {start, editing:null, draft:{}, saving:false, fileBusy:false, status:'', error:false, invalid:'', focus:''}; }
const DOC_ACCEPT = '.hwp,.hwpx,application/x-hwp,application/haansofthwp,application/vnd.hancom.hwp,application/hwp+zip,application/vnd.hancom.hwpx';
const fileDrag = e => Array.from(e.dataTransfer?.types || []).includes('Files');

// 관련 조직 이름(내 담당조직, 가나다순). 작업공간마다 한 번 읽고 화면 메모리에만 둔다. 못 읽으면 빈 목록(고른 이름은 그대로 보임).
let orgCache = {workspace:'', names:null, flight:null};
function orgNames(rt, onReady) {
  const c = rt?.context?.read?.(), workspace = c?.workspace?.id, user = c?.user?.id;
  if (!workspace || !user) return [];
  if (orgCache.workspace !== workspace) orgCache = {workspace, names:null, flight:null};
  if (orgCache.names) return orgCache.names;
  if (!orgCache.flight) {
    const mine = orgCache;
    mine.flight = Promise.all([
      rt.api(`/rest/v1/app_suborganizations?workspace_id=eq.${encode(workspace)}&select=id,name,active&order=name.asc&limit=1000`),
      rt.api(`/rest/v1/app_suborganization_assignees?user_id=eq.${encode(user)}&select=organization_id`).catch(() => []),
    ]).then(([orgs, assignees]) => pickMyOrganizations(Array.isArray(orgs) ? orgs : [], Array.isArray(assignees) ? assignees : []).map(o => String(o.name ?? '').trim()).filter(Boolean))
      .catch(() => []).then(names => { if (orgCache === mine) { mine.names = [...new Set(names)].sort((a, b) => a.localeCompare(b, 'ko')); onReady(); } });
  }
  return [];
}

// slot: 자리, model: weeklySummary 결과(discuss), start: 그 주 월요일, onSaved(row): 서버에 쓴 뒤(journal.js가 재료를 바꾸고 두 자리를 다시 그림).
export function paintDiscuss(slot, {model, start, rt = window.KPTURuntime, onSaved = () => {}, redraw = () => {}, place = 'weekly'}) {
  if (!slot) return;
  if (!places.has(place)) places.set(place, {ui:fresh(''), drag:null});
  const own = places.get(place);
  let ui = own.ui;
  if (ui.start !== start) ui = own.ui = fresh(start);
  const setUi = next => { ui = own.ui = next; };
  own.drag?.destroy(); own.drag = null;
  const doc = slot.ownerDocument;
  const el = (tag, cls, text) => { const n = doc.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const btn = (text, data, cls = 'mini') => { const b = el('button', cls, text); b.type = 'button'; b.dataset[data] = ''; return b; };
  const d = model?.discuss, title = model?.titles?.discuss ?? '';
  if (!d || d.loading) { slot.innerHTML = waitHtml({rows:1}); return; }
  if (d.missing) { const p = el('p', 'journal-muted', TEXT.missing(title)); p.dataset.journalDiscussMissing = ''; slot.replaceChildren(p); return; }
  if (d.failed || !d.editable) { const p = el('p', 'wait-fail journal-failed', TEXT.failed(title)); slot.replaceChildren(p); return; }
  const rows = d.rows, busy = ui.saving;
  // 다시 그려도(조직 이름을 다 읽은 뒤 등) 고치던 칸의 초점은 그대로.
  const was = doc.activeElement, keepField = slot.contains(was) ? was?.dataset?.journalDiscussField : '';

  const table = el('table', 'journal-weekly-table journal-exec-table journal-discuss-table'); table.dataset.journalDiscussTable = ''; table.dataset.wkCols = 'discuss';
  // WEEKLY-손잡이왼쪽(요청함 11/08 00:18): ⠿는 줄 맨 왼쪽 칸, ⋯는 줄 맨 오른쪽 칸.
  table.innerHTML = word`<thead><tr><th scope="col" class="journal-grip-head" aria-label="순서"></th><th scope="col">안건${colGripHtml('discuss', 2)}</th><th scope="col">설명</th><th scope="col">관련 조직${colGripHtml('discuss', 4)}</th><th scope="col" class="journal-exec-tools-head" aria-label="수정"></th></tr></thead>`;
  const body = el('tbody'); body.dataset.reorderList = 'discuss';
  for (const row of rows) {
    if (ui.editing === row.id) { body.append(editRow(row)); continue; }
    const tr = el('tr'); tr.dataset.journalDiscussRow = row.id; tr.dataset.reorderId = row.id;
    const th = el('th', 'journal-weekly-what journal-discuss-title', row.title); th.scope = 'row';
    const gripCell = el('td', 'journal-grip-cell'), tools = el('td', 'journal-exec-tools');
    const grip = el('button', 'mini journal-hwpx-grip', '⠿'); grip.type = 'button'; grip.dataset.reorderHandle = ''; grip.setAttribute('aria-label', `${row.title} 순서 옮기기(위·아래 화살표)`);
    // WEEKLY-손잡이왼쪽: 줄 맨 왼쪽 ⠿ · 줄 끝 작은 ⋯([고치기]·[빼기]). 고치는 중·저장 중에는 ⋯ 를 그리지 않는다(같은 버튼이 두 곳에 생기지 않게).
    gripCell.append(grip);
    const noteCell = el('td', 'journal-discuss-note', row.note ?? '');
    if (row.file) { const f = el('span', 'journal-discuss-doc', `한글 파일: ${row.file.name}`); f.dataset.journalDiscussDoc = row.id; noteCell.append(f); }
    tr.append(gripCell, th, noteCell, el('td', 'journal-discuss-org', row.org ?? ''));
    if (busy || ui.editing) grip.disabled = true;
    else tools.append(rowMore(doc, {label:`${row.title} 수정·빼기`, data:{journalDiscussMore:row.id}, items:[
      {text:'수정', data:{journalDiscussEdit:row.id}, aria:`${row.title} 수정`},
      {text:'빼기', data:{journalDiscussDelete:row.id}, aria:`${row.title} 줄 빼기`, danger:true}]}));
    tr.append(tools); body.append(tr);
  }
  if (ui.editing === 'new') body.append(editRow(null));
  table.append(body);
  const parts = [table];
  if (!rows.length && ui.editing !== 'new') parts.push(emptyEl('없음', {attrs:'data-journal-discuss-empty'}));
  if (!ui.editing) {
    const add = btn('+ 추가', 'journalDiscussAdd', 'journal-part-add-button'); add.setAttribute('aria-label', named(title, '줄 추가')); add.disabled = busy || rows.length >= DISCUSS_MAX;
    parts.unshift(partAdd(doc, [add]));
  }
  const say = el('p', 'journal-line-status', ui.status || ''); say.dataset.journalDiscussStatus = ''; say.setAttribute('role', 'status'); say.setAttribute('aria-live', 'polite');
  if (ui.error) say.classList.add('journal-failed');
  parts.push(say);
  slot.replaceChildren(...parts);
  slot.onclick = onClick; slot.oninput = onInput; slot.onchange = onInput;
  // S67-29: 고치는 줄 칸에 한글 파일을 끌어 놓으면 올린다(고치는 줄이 없으면 받지 않음).
  const formEl = () => slot.querySelector('[data-journal-discuss-form]');
  slot.ondragover = e => { const f = formEl(); if (!f || !fileDrag(e) || busy || ui.fileBusy) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; f.classList.add('journal-discuss-dropping'); };
  slot.ondragleave = e => { if (!e.relatedTarget || !slot.contains(e.relatedTarget)) formEl()?.classList.remove('journal-discuss-dropping'); };
  slot.ondrop = e => { const f = formEl(); if (!f || !fileDrag(e)) return; e.preventDefault(); f.classList.remove('journal-discuss-dropping'); if (busy || ui.fileBusy) return; void takeFiles([...(e.dataTransfer?.files || [])]); };
  if (!ui.editing && !busy) own.drag = mountReorder(slot, {listSelector:'[data-reorder-list="discuss"]', itemSelector:'tr[data-reorder-id]',
    onDrop:({id, index}) => save(list => movedDiscussRow(list, id, index), '순서를 바꿨어요.'),
    onStep:(id, dir) => { const at = rows.findIndex(r => r.id === id); if (at >= 0) save(list => movedDiscussRow(list, id, Math.max(0, at + dir)), '순서를 바꿨어요.', `tr[data-reorder-id="${id}"] [data-reorder-handle]`); }});
  fitAll(slot); // UI-줄입력늘어나기: 여러 줄 글상자를 글만큼(한 줄에서 시작, 화면 높이 절반 넘으면 칸 안 스크롤) — 공용 auto-grow.js
  if (ui.focus) { slot.querySelector(ui.focus)?.focus(); ui.focus = ''; }
  else if (keepField) slot.querySelector(`[data-journal-discuss-field="${keepField}"]`)?.focus();
  return;

  function editRow(row) {
    const tr = el('tr', 'journal-exec-edit-row'); tr.dataset.journalDiscussEditRow = row?.id ?? 'new';
    const td = el('td'); td.colSpan = 5;
    const form = el('div', 'journal-exec-form journal-discuss-form'); form.dataset.journalDiscussForm = row?.id ?? 'new';
    const v = ui.draft, key = row?.id ?? 'new';
    // WEEKLY-요청사항버튼정리(11/01 01:09): [안건]·[설명]은 여러 줄 글상자(내용만큼 커짐, 줄바꿈 그대로 저장). 관련 조직은 그 앞 작은 칸, 설명은 한 줄 전체 폭.
    const fields = [];
    for (const [name, label, max] of [['title', '안건', DISCUSS_LIMITS.title], ['note', '설명', DISCUSS_LIMITS.note]]) {
      const wrap = el('label', `journal-exec-field journal-discuss-${name}`); wrap.append(el('span', null, label));
      const input = el('textarea', 'journal-discuss-text'); input.rows = 1; input.dataset.autogrow = ''; input.value = v[name] ?? ''; input.dataset.journalDiscussField = name; input.id = `journalDiscuss-${place}-${key}-${name}`;
      input.maxLength = max; input.autocomplete = 'off';
      if (ui.invalid === name) input.setAttribute('aria-invalid', 'true');
      if (busy) input.disabled = true;
      wrap.append(input); fields.push(wrap);
    }
    form.append(fields[0]);
    const wrap = el('label', 'journal-exec-field journal-exec-org'); wrap.append(el('span', null, word('관련 조직')));
    const select = el('select'); select.dataset.journalDiscussField = 'org'; select.id = `journalDiscuss-${place}-${key}-org`;
    const names = orgNames(rt, redraw), cur = String(v.org ?? '');
    const none = el('option', null, '선택하지 않음'); none.value = ''; select.append(none);
    for (const name of cur && !names.includes(cur) ? [cur, ...names] : names) { const o = el('option', null, name); o.value = name; select.append(o); }
    select.value = cur;
    if (busy) select.disabled = true;
    wrap.append(select); form.append(wrap, fields[1]);
    // S67-29: 한글 파일 한 개(끌어 놓기도). 올리는 동안 [저장]은 기다린다.
    const docLine = el('div', 'journal-discuss-docline'); docLine.dataset.journalDiscussDocline = '';
    if (v.file) {
      const name = el('span', 'journal-discuss-doc', `한글 파일: ${v.file.name}`);
      const out = btn('빼기', 'journalDiscussFileOut'); out.setAttribute('aria-label', `${v.file.name} 연결 빼기`);
      if (busy || ui.fileBusy) out.disabled = true;
      docLine.append(name, out);
    } else {
      const pick = btn(ui.fileBusy ? '올리는 중…' : '한글 파일 업로드', 'journalDiscussFilePick'); pick.setAttribute('aria-label', '한글 파일 업로드(.hwp·.hwpx, 여기에 끌어 놓아도 돼요)'); if (!ui.fileBusy) putUploadLabel(pick, '한글 파일 업로드');
      if (busy || ui.fileBusy) pick.disabled = true;
      const input = el('input'); input.type = 'file'; input.accept = DOC_ACCEPT; input.hidden = true; input.dataset.journalDiscussFileInput = ''; input.tabIndex = -1;
      docLine.append(pick, input, el('span', 'journal-muted journal-discuss-dochint', '끌어 놓아도 돼요'));
    }
    form.append(docLine);
    const actions = el('div', 'journal-edit-actions save-row');
    const cancel = btn('취소', 'journalDiscussCancel', 'row-act'), ok = btn('저장', 'journalDiscussSave', 'mini primary');
    actions.append(cancel, ok);
    if (busy || ui.fileBusy) for (const b of actions.children) b.disabled = true;
    form.append(actions); td.append(form); tr.append(td);
    return tr;
  }
  function onInput(event) {
    const t = event.target;
    if (t.matches?.('[data-journal-discuss-file-input]')) { if (event.type === 'change') { const files = [...(t.files || [])]; t.value = ''; void takeFiles(files); } return; }
    if (!t.matches?.('[data-journal-discuss-field]')) return;
    ui.draft[t.dataset.journalDiscussField] = t.value;
    if (ui.invalid === t.dataset.journalDiscussField) { ui.invalid = ''; t.removeAttribute('aria-invalid'); }
  }
  function onClick(event) {
    const b = event.target.closest?.('button');
    if (!b || !slot.contains(b) || b.disabled) return;
    if (b.matches('[data-journal-discuss-add]')) { setUi({...fresh(start), editing:'new', draft:{title:'', note:'', org:'', file:null}, focus:'[data-journal-discuss-field="title"]'}); redraw(); }
    else if (b.matches('[data-journal-discuss-edit]')) { const row = rows.find(r => r.id === b.dataset.journalDiscussEdit); if (!row) return; setUi({...fresh(start), editing:row.id, draft:{title:row.title, note:row.note ?? '', org:row.org ?? '', file:row.file ?? null}, focus:'[data-journal-discuss-field="title"]'}); redraw(); }
    else if (b.matches('[data-journal-discuss-file-pick]')) slot.querySelector('[data-journal-discuss-file-input]')?.click();
    else if (b.matches('[data-journal-discuss-file-out]')) { ui.draft.file = null; ui.status = '한글 파일 연결을 뺐어요. 저장하면 줄에서 빠져요(업무 자료 원본은 그대로).'; ui.error = false; ui.focus = '[data-journal-discuss-file-pick]'; redraw(); }
    else if (b.matches('[data-journal-discuss-cancel]')) { const id = ui.editing; setUi(fresh(start)); ui.focus = id && id !== 'new' ? `[data-journal-discuss-more="${id}"] > summary` : '[data-journal-discuss-add]'; redraw(); }
    else if (b.matches('[data-journal-discuss-save]')) void saveEdit();
    else if (b.matches('[data-journal-discuss-delete]')) { const id = b.dataset.journalDiscussDelete, row = rows.find(r => r.id === id); void save(list => withoutDiscussRow(list, id), '줄을 뺐어요.', '[data-journal-discuss-add]', row ? [{act:'cut', text:discussText(row)}] : []); }
  }
  // 한글 파일 받기: 한 개만. 올린 뒤 안건·설명이 비어 있으면 문서 제목·첫 문단으로 채운다. 다른 줄·다른 주로 옮겼으면 결과를 버린다(자료실에는 남음).
  async function takeFiles(files) {
    if (!files.length || ui.fileBusy || busy) return;
    const mine = ui, editing = ui.editing;
    if (files.length > 1) { ui.status = '한글 파일은 한 개만 붙일 수 있어요.'; ui.error = true; redraw(); return; }
    const {attachDiscussFile, discussFileProblem, DOC_TEXT} = await import('./discuss-doc.js');
    const problem = await discussFileProblem(files[0]);
    if (own.ui !== mine || mine.editing !== editing) return;
    if (problem) { ui.status = problem; ui.error = true; redraw(); return; }
    ui.fileBusy = true; ui.status = DOC_TEXT.uploading; ui.error = false; redraw();
    let r;
    try { r = await attachDiscussFile(files[0], {rt}); } catch { r = {file:null, message:DOC_TEXT.failed, error:true}; }
    if (own.ui !== mine || mine.editing !== editing) return;
    ui.fileBusy = false;
    if (!r.file) { ui.status = r.message || DOC_TEXT.failed; ui.error = true; redraw(); return; }
    ui.draft.file = r.file;
    let filled = false;
    if (r.preview?.title && !String(ui.draft.title ?? '').trim()) { ui.draft.title = r.preview.title; filled = true; }
    if (r.preview?.note && !String(ui.draft.note ?? '').trim()) { ui.draft.note = r.preview.note; filled = true; }
    ui.status = filled ? DOC_TEXT.filled : r.preview ? DOC_TEXT.attached : DOC_TEXT.unread; ui.error = false;
    ui.focus = '[data-journal-discuss-field="title"]';
    redraw();
  }
  async function saveEdit() {
    const id = ui.editing, v = {...ui.draft};
    if (!String(v.title ?? '').trim()) { ui.status = TEXT.noTitle; ui.error = true; ui.invalid = 'title'; ui.focus = '[data-journal-discuss-field="title"]'; redraw(); return; }
    const fields = {title:v.title, note:v.note, org:v.org, file:v.file ?? null};
    const row = id && id !== 'new' ? rows.find(r => r.id === id) : null, now = cleanDiscussRow({id:'x', ...fields});
    const picks = now ? [row ? {act:'fix', text:discussText(now), before:discussText(row)} : {act:'add', text:discussText(now)}] : [];
    await save(list => withDiscussRow(list, {...(id && id !== 'new' ? {id} : {}), ...fields}), '저장했어요.', id && id !== 'new' ? `[data-journal-discuss-more="${id}"] > summary` : '[data-journal-discuss-add]', picks);
  }
  // change(list) → 새 줄 목록(null이면 넘침). picks: 같은 쓰기에 실을 동작 기록(칸 'requests:discuss', weekly-draft-store.js withLinePick). 순서 바꾸기는 남기지 않는다.
  async function save(change, done, focus = '', picks = []) {
    if (ui.saving) return;
    let full = false;
    ui.saving = true; ui.status = '저장하는 중…'; ui.error = false; redraw();
    try {
      const r = await changeWeekDocs({start, known:d.row, change:draft => { const next = change(draftDiscuss(draft)); if (!next) { full = true; return draft; } let out = withDiscuss(draft, next); for (const p of picks) out = withLinePick(out, {cell:'requests:discuss', ...p}); return out; }}, rt);
      if (r.missing) { setUi({...fresh(start), status:TEXT.missing(title), error:true}); redraw(); return; }
      setUi({...fresh(start), status:full ? TEXT.full : done, error:full});
      ui.focus = focus;
      onSaved(r.row);
    } catch {
      ui.saving = false; ui.status = TEXT.saveFailed; ui.error = true; redraw();
    }
  }
}
