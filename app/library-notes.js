// WORKNOTE PR-3(요청 4393, 설계 docs/design/work-notes-library.md 4절 (가)): 업무 자료 목록의 '업무 메모' 노트.
// 읽기: 노트 폴더 표의 서버 표시(work_root·work, migration 20261214090000)와 그 거울 폴더 안 노트(본문 제외, 휴지통 밖 — 휴지통은 RLS가 가림)를
//   업무 자료 폴더 읽기와 함께 한 번에 읽는다(library-upload.js luLoadFolders가 기다린 뒤 한 번에 그림). 표시가 없거나 칸이 없으면(적용 전) 노트 없음.
// 잠금: 잠근 노트 폴더 안 노트는 노트 화면과 같은 판정 하나(feature-lock.js noteHidden)로 가린다. 잠금 설정을 다 읽기 전에는 그리지 않는다(ready).
// 그리기 주인은 library-upload.js 하나 — 이 파일은 노트 줄 HTML·메뉴 HTML·노트 줄 동작(열기·이름 바꾸기·옮기기·노트에서 보기·삭제)만 맡는다.
// 저장은 모두 기존 노트 길: 제목 PATCH(판 확인), 폴더 = basket-data.js setNoteFolderRef, 삭제 = 노트 휴지통(basket-record-delete.js deleteNoteOriginal trash).
import * as lock from './feature-lock.js';
import {workMirror, workNoteRows, noteRowDate, noteMenuItems, folderNoteAsk} from './library-notes-model.mjs';
import {GOTO_FOLDER_LABEL} from './goto-folder.mjs';
import {MENU_WORDS} from './menu-words.mjs';
import {rowDotsShown} from './input-kind.mjs';
import {iconSvg} from './tree-icons.js';
import {notify, askActions} from './small-notice.js';

const enc = encodeURIComponent;
const PAGE = 1000, CHUNK = 80;
export const NOTE_TAG = '노트';
export const NOTE_VIEW_LABEL = '노트에서 보기';
export const FOLDER_NOTES_WORDS = Object.freeze({ask: n => `이 폴더 안 노트 ${n}개도 함께 삭제할까요?`, note: '폴더를 되살리면 노트도 함께 돌아와요.', trash: '함께 삭제', keep: '노트는 남기기', cancel: '취소'});

// 업무 메모 거울 폴더와 그 안 노트 읽기. 어느 단계든 실패하면(칸·표시가 아직 없음 등) 노트 없음 — 지금 화면 그대로.
export async function readWorkNotes(api, workspace) {
  const ws = enc(workspace);
  let rows;
  try { rows = await api(`/rest/v1/app_note_folders?workspace_id=eq.${ws}&record_role=in.(work_root,work)&select=id,parent_id,name,record_role,record_ref`); }
  catch { return {mirror: workMirror([]), folders: [], notes: []}; }
  const mirror = workMirror(rows);
  if (!mirror.on) return {mirror, folders: [], notes: []};
  const ids = [...mirror.place.keys()], notes = [];
  for (let i = 0; i < ids.length; i += CHUNK) {
    const part = ids.slice(i, i + CHUNK).map(enc).join(',');
    for (let off = 0; ; off += PAGE) {
      const got = await api(`/rest/v1/app_notes?workspace_id=eq.${ws}&kind=eq.note&parent_note_id=is.null&record_kind=is.null&metadata->>folder_id=in.(${part})&select=id,title,created_at,updated_at,tags,metadata&order=updated_at.desc,id.desc&limit=${PAGE}&offset=${off}`);
      if (!Array.isArray(got)) throw new Error('노트를 읽지 못했어요.');
      notes.push(...got);
      if (got.length < PAGE) break;
    }
  }
  return {mirror, folders: Array.isArray(rows) ? rows : [], notes};
}

// 업무 자료 폴더 [삭제] 앞 질문(사용자 결정 2026-12-14 질문 1). 서버 함수가 없거나(적용 전 404) 읽기에 실패하면 묻지 않고 지금 길(폴더 DELETE).
// 돌려줌: {mode:null}(지금 길) | {cancel:true} | {mode:'trash'|'keep', notes:N}.
export async function askFolderNotes(api, folderId, anchor) {
  let reply;
  try { reply = await api('/rest/v1/rpc/app_library_folder_note_count', {method: 'POST', body: {p_id: folderId}}); }
  catch { return {mode: null}; }
  const plan = folderNoteAsk(reply);
  if (!plan.ask) return {mode: null};
  const w = FOLDER_NOTES_WORDS;
  const pick = await askActions(anchor?.isConnected ? anchor : globalThis.document?.activeElement, {text: w.ask(plan.notes), note: w.note,
    actions: [{label: w.trash, value: 'trash', kind: 'primary'}, {label: w.keep, value: 'keep', kind: 'secondary'}, {label: w.cancel, value: '', kind: 'row-act'}]});
  return pick === 'trash' || pick === 'keep' ? {mode: pick, notes: plan.notes} : {cancel: true};
}
export const folderTrashRpc = (api, folderId, mode) => api('/rest/v1/rpc/app_library_folder_trash', {method: 'POST', body: {p_id: folderId, p_notes: mode}});

// api·esc·workspace(): 자료실 것. render(): 목록 다시 그리기. folders(): 지금 보이는 업무 자료 폴더. moveSheet: 폴더 고르기 창 열기(opts).
export function createLibraryNotes({api, esc, workspace, render, folders, rt = globalThis.window?.KPTURuntime}) {
  let state = {mirror: workMirror([]), folders: [], notes: []}, ready = false, loading = null;
  const gone = new Set();
  const byNote = id => state.notes.find(n => n.id === id) || null;
  async function load() {
    const ws = workspace(); if (!ws) return;
    const run = (async () => {
      const [got] = await Promise.all([readWorkNotes(api, ws).catch(() => ({mirror: workMirror([]), folders: [], notes: []})), lock.ready().catch(() => null)]);
      if (workspace() !== ws) return;
      state = got; ready = true; gone.clear();
    })();
    loading = run;
    try { await run; } finally { if (loading === run) loading = null; }
  }
  // 목록에 섞을 줄(폴더 묶기에서만). match(note 줄 모양) = 찾기.
  function rows(libFolders, match = () => true) {
    if (!ready || !state.mirror.on) return {docs: [], items: []};
    return workNoteRows(state.notes, state.mirror, libFolders, {hidden: n => lock.noteHidden(n), gone, match: n => match({title: n.title || '', tags: n.tags || []})});
  }
  const row = id => { const n = byNote(id); return n ? rows(folders()).docs.find(d => d.id === id) || null : null; };
  const libFolderOf = id => row(id)?.libFolderId ?? null;
  function rowHtml(d, {picking = false} = {}) {
    const raw = esc(d.title), date = esc(noteRowDate(d.updated_at));
    return `<article class="lu-row lu-row-note${picking ? ' lu-row-picking' : ''}" role="button" tabindex="0" data-lu-note="${esc(d.id)}"><span class="lu-file-kind" data-lu-kind="note" aria-hidden="true">${iconSvg('doc', {size: 14})}</span><span class="lu-row-tag"><span class="doc-category-tag lu-note-tag">${NOTE_TAG}</span></span><h3 class="lu-row-title">${raw}</h3>${date ? `<span class="lu-row-date">${date}</span>` : ''}${rowDotsShown({touchPath: true}) ? `<button class="icon-btn lu-more-trigger" type="button" aria-label="노트 관리: ${raw}" aria-expanded="false" aria-controls="luMorePanel" data-lu-menu="${esc(d.id)}"><span class="more-dots" aria-hidden="true">⋯</span></button>` : ''}</article>`;
  }
  const LABEL = {goto: GOTO_FOLDER_LABEL, open: MENU_WORDS.open, rename: MENU_WORDS.rename, move: MENU_WORDS.moveToFolder, view: NOTE_VIEW_LABEL, delete: MENU_WORDS.delete};
  function menuHtml(id, {goFolder = false} = {}) {
    const e = esc(id);
    // 메뉴 줄은 공용 ③ 글자 버튼(row-act) — 자료 메뉴 칸(.lu-more-panel)이 다른 줄과 같은 모양으로 맞춘다(library-upload.css).
    return noteMenuItems({goFolder}).map(k => k === 'goto' ? `<button type="button" class="row-act" data-lu-goto-folder="${e}">${LABEL.goto}</button>`
      : k === 'delete' ? `<hr class="lu-menu-sep" role="separator"><button type="button" class="row-act lu-menu-danger" data-lu-note-act="delete" data-lu-note-id="${e}">${LABEL.delete}</button>`
      : k === 'rename' ? `<button type="button" class="row-act" data-lu-note-act="rename" data-lu-note-id="${e}" aria-keyshortcuts="F2">${LABEL.rename}<span class="lu-menu-key" aria-hidden="true">F2</span></button>`
      : `<button type="button" class="row-act" data-lu-note-act="${k}" data-lu-note-id="${e}"${k === 'move' ? ' aria-haspopup="dialog"' : ''}>${LABEL[k]}</button>`).join('');
  }
  const rowEl = id => [...document.querySelectorAll('#documentList [data-lu-note]')].find(x => x.dataset.luNote === id) || null;

  // 열기: 업무 자료 화면 위 노트 창(note-window.js, 아래 openWorkNote). 닫으면 그 자리(목록은 그대로, 저장했으면 줄만 다시 그림).
  async function open(id) {
    if (!byNote(id)) return;
    const back = rowEl(id);
    await openWorkNote(id, {rt, onMissing: async () => { await load(); render(); },
      onSaved: saved => { const n = byNote(id); if (n) Object.assign(n, {title: saved.title, updated_at: saved.updated_at}); },
      onClose: ({saved} = {}) => { if (saved) render(); const el = rowEl(id) || back; if (el?.isConnected) el.focus({preventScroll: true}); }});
  }

  // 이름 바꾸기(F2): 그 줄 제목 자리가 입력칸(파일 줄과 같은 모양). Enter·바깥 = 저장, Esc = 취소. 저장은 노트 제목만(판 확인).
  let renaming = null;
  async function patchTitle(id, title) {
    const {validateNoteTitle} = await import('./basket-data.js');
    const clean = validateNoteTitle(title), ws = enc(workspace()), base = `/rest/v1/app_notes?id=eq.${enc(id)}&workspace_id=eq.${ws}&kind=eq.note`;
    const now = await api(`${base}&select=id,updated_at,title`);
    if (!Array.isArray(now) || now.length !== 1) throw new Error('노트를 찾지 못했어요.');
    const saved = await api(`${base}&updated_at=eq.${enc(now[0].updated_at)}&select=id,title,updated_at`, {method: 'PATCH', prefer: 'return=representation', body: {title: clean, updated_at: new Date().toISOString()}});
    if (!Array.isArray(saved) || saved.length !== 1) throw new Error('노트가 그사이 바뀌었어요. 다시 해 주세요.');
    const n = byNote(id); if (n) Object.assign(n, {title: saved[0].title, updated_at: saved[0].updated_at});
    return now[0].title;
  }
  function rename(id) {
    const el = rowEl(id), title = el?.querySelector('.lu-row-title'), n = byNote(id);
    if (!el || !title || !n || renaming) return;
    const before = String(n.title || ''), input = document.createElement('input');
    input.type = 'text'; input.className = 'lu-rename-input'; input.value = before || title.textContent; input.setAttribute('aria-label', '노트 제목'); input.autocomplete = 'off';
    let done = false;
    const finish = (save, refocus = false) => {
      if (done) return; done = true; renaming = null;
      const value = input.value.trim();
      if (input.isConnected) input.replaceWith(title);
      if (refocus && el.isConnected) el.focus({preventScroll: true});
      if (!save || !value || value === before) return;
      title.textContent = value;
      patchTitle(id, value).then(old => {
        render();
        notify('이름을 바꿨어요', {undo: async () => { try { await patchTitle(id, old); render(); } catch { notify('되돌리지 못했어요.', {error: true, record: false}); } }});
      }).catch(error => { title.textContent = before; render(); notify(error?.message || '이름을 바꾸지 못했어요.', {error: true, record: false}); });
    };
    for (const type of ['click', 'dblclick', 'pointerdown', 'mousedown']) input.addEventListener(type, e => e.stopPropagation());
    input.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'Enter') { e.preventDefault(); finish(true, true); } else if (e.key === 'Escape') { e.preventDefault(); finish(false, true); }
    });
    input.addEventListener('blur', () => finish(input.isConnected));
    title.replaceWith(input); renaming = {id};
    input.focus({preventScroll: true}); input.select();
  }

  // 폴더로 옮기기…: 업무 자료 폴더 고르기 창 그대로. 고른 폴더의 거울 노트 폴더 id로 노트 metadata.folder_id를 바꾼다(맨 위 = '업무 메모').
  async function moveTo(id, libFolderId) {
    const n = byNote(id), m = state.mirror;
    const target = libFolderId ? m.mirrorOf.get(libFolderId) : m.rootId;
    if (!n || !target) { notify('그 폴더에는 아직 노트를 넣을 수 없어요. 잠시 뒤 다시 해 주세요.', {error: true, record: false}); return false; }
    const name = String(state.folders.find(f => f.id === target)?.name || '');
    const fromId = n.metadata?.folder_id || null, fromName = String(state.folders.find(f => f.id === fromId)?.name || '');
    if (fromId === target) return true;
    const {setNoteFolderRef} = await import('./basket-data.js');
    const keep = n.metadata;
    n.metadata = {...(keep || {}), folder_id: target, folder: name}; render();
    try { await setNoteFolderRef({id}, {id: target, name}, rt); }
    catch (error) { n.metadata = keep; render(); notify(error?.message || '노트를 옮기지 못했어요.', {error: true, record: false}); return false; }
    notify('노트를 옮겼어요', {undo: async () => {
      const now = byNote(id); if (!now) return;
      const was = now.metadata; now.metadata = {...(was || {}), folder_id: fromId, folder: fromName}; render();
      try { await setNoteFolderRef({id}, fromId ? {id: fromId, name: fromName} : null, rt, {fromId: target}); }
      catch { now.metadata = was; render(); notify('되돌리지 못했어요.', {error: true, record: false}); }
    }});
    return true;
  }
  async function move(id, anchor) {
    const d = row(id); if (!d) return;
    const {openFolderSheet} = await import('./folder-dest-sheet.js');
    const mirrored = new Set(state.mirror.mirrorOf.keys());
    openFolderSheet({anchor: anchor?.isConnected ? anchor : rowEl(id), title: `'${d.title}' 옮길 곳`, rootName: '업무 자료', folders: () => folders(), current: d.libFolderId || null, start: d.libFolderId || null,
      allowRoot: true, blocked: fid => fid === null || mirrored.has(fid) ? '' : '이 폴더는 노트 쪽이 아직 맞춰지지 않았어요',
      onGo: fid => moveTo(id, fid || null)});
  }

  // 삭제: 노트 휴지통(묻지 않고 바로 빠짐 + '휴지통으로 옮겼어요 · 되돌리기' — 노트 화면과 같은 길, 아래 trashWorkNote).
  async function remove(id) {
    if (!byNote(id) || gone.has(id)) return;
    gone.add(id); render();
    const ok = await trashWorkNote(id, rt);
    if (ok) state.notes = state.notes.filter(n => n.id !== id);
    gone.delete(id); render();
  }

  function act(kind, id, anchor) {
    if (kind === 'open') void open(id);
    else if (kind === 'rename') rename(id);
    else if (kind === 'move') void move(id, anchor);
    else if (kind === 'view') void viewWorkNote(id, rt);
    else if (kind === 'delete') void remove(id);
  }
  return {load, rows, rowHtml, menuHtml, act, open, rename, remove, has: id => !!byNote(id) && !gone.has(id), libFolderOf, ready: () => ready, waiting: () => loading,
    renaming: () => !!renaming};
}

// ---- 노트 줄 동작(업무 자료 목록·조직·사업영역 상세가 같이 쓴다, WORKNOTE PR-3·PR-4) ----
// 열기: 지금 화면 위 노트 창(note-window.js openNoteEditWindow). 저장은 기존 노트 길(saveNoteDoc 판 확인), 사진·파일 넣기는 노트 첨부 길(basket-upload.js).
let opening = false;
export async function openWorkNote(id, {rt = globalThis.window?.KPTURuntime, onSaved = () => {}, onClose = () => {}, onMissing = () => {}} = {}) {
  if (opening || !id) return;
  opening = true;
  try {
    const [data, body, win, upl] = await Promise.all([import('./basket-data.js'), import('./note-body.js'), import('./note-window.js'), import('./basket-upload.js')]);
    let cur = await data.readNoteDoc(id, rt);
    if (!cur) { notify('노트를 찾지 못했어요. 이미 삭제됐을 수 있어요.', {error: true, record: false}); await onMissing(); return; }
    if (lock.noteHidden(cur)) { lock.askHere?.({title: '잠김'}); return; }
    const value = await body.startValue(cur);
    const upload = async (files, {more = false} = {}) => {
      const batch = upl.createUploadBatch(id, cur.attachments || []);
      batch.entries = [...files].map(file => ({file, kind: 'pending', label: '대기'}));
      const sent = await upl.uploadNoteFiles(id, batch, {rt, photoText: more ? 'hold' : 'later'});
      cur = (await data.readNoteDoc(id, rt)) || cur;
      const added = Array.isArray(sent?.added) ? sent.added : null;
      return added ? {attachments: cur.attachments || [], added} : (cur.attachments || []);
    };
    win.openNoteEditWindow({value, title: String(cur.title || ''), photos: body.notePhotos({rt, getNote: () => cur, upload}), files: body.noteFiles({getNote: () => cur, upload}),
      save: async (next, text, extra) => {
        try {
          const saved = await data.saveNoteDoc(id, {title: String(extra?.title || '').trim() || data.noteTitleFromText(text) || '노트', raw_text: text, doc: next, version: cur.updated_at}, rt);
          cur = {...cur, ...saved}; onSaved(saved);
          return {ok: true, message: '저장했어요'};
        } catch (error) { return {ok: false, message: error?.message || '저장하지 못했어요.'}; }
      },
      onClose});
  } catch { notify('노트를 열지 못했어요. 다시 시도해 주세요.', {error: true, record: false}); }
  finally { opening = false; }
}
// 노트에서 보기: 노트 화면 그 노트로.
export async function viewWorkNote(id, rt = globalThis.window?.KPTURuntime) {
  const tasks = await import('./basket-note-tasks.js');
  tasks.requestNoteDocOpen(id, rt);
  window.KPTURouter?.go?.('basket', {source: 'delegated'});
}
// 삭제: 노트 휴지통 + 되돌리기(노트 화면과 같은 길). 휴지통에 들어갔으면 true.
export async function trashWorkNote(id, rt = globalThis.window?.KPTURuntime) {
  let result;
  try { const {deleteNoteOriginal} = await import('./basket-record-delete.js'); result = await deleteNoteOriginal(id, {rt, trash: true, confirmed: true}); }
  catch { result = {status: 'failed'}; }
  if (result?.status === 'deleted') return true;
  notify(result?.message || '노트를 삭제하지 못했어요. 다시 시도해 주세요.', {error: true, record: false});
  return false;
}
