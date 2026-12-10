// NOTE-파일로노트 2·3단계(요청 4019, 설계 docs/design/doc-to-note.md 6·8절): PDF·한글(HWP·HWPX) 파일 → 원문 그대로 노트 나무.
// 'UX-먼저묻고뒤에처리'와 주소로 가져오기(note-import.js) 흐름을 그대로 본뜬다:
//   ① 파일을 고르면 맨 위 노트를 바로 만든다(지금 폴더, 제목 = 파일 이름) — 목록 맨 위 줄에 '만드는 중 n/m쪽' 작은 막대(사용자 결정 나 A).
//   ② 원본 파일을 그 노트에 첨부로 올리고, 이 기기 브라우저에서 읽는다(pdf.js·zip XML — 서버로 내용을 보내지 않음, AI 없음).
//   ③ 다 읽고 나눈 뒤 장 노트를 차례로 만든다(반쯤 읽은 장이 생기지 않게). 그림은 그 장 노트 첨부로 올리고 본문 자리를 채운다.
//   ④ 끝나면 맨 위 노트에 원문 정보·원본 파일·첫 장 앞 글·하위 노트 연결 줄을 넣고 공용 작은 알림.
//   ⑤ 실패·멈춤: 이번 일로 만든 하위 노트는 휴지통으로 옮기고(만들다 만 노트를 남기지 않음, 되살릴 수 있음), 맨 위 노트는 원본 첨부와 함께
//      남겨 '다시 시도'를 보인다. 한 번에 하나씩(두 번째 파일은 줄 세움). 상태는 노트 행 metadata.source(새 칸·DB 변경 없음).
// 저장은 모두 기존 노트 길(createNoteDoc·saveNoteDoc·saveImportedNote·setNoteSource·basket-files 첨부)이다 — 새 서버 길·새 권한 없음.
// 만든 노트는 일반 노트처럼 AI 재료에 든다(사용자 결정 — ai_export_allowed 기본값). 만든 노트를 AI·공유·발송으로 자동으로 잇지 않는다.
import {createNoteDoc, saveNoteDoc, saveImportedNote, setNoteSource, readNoteDoc} from './basket-data.js';
import {createUploadBatch, uploadNoteFiles} from './basket-upload.js';
import {setUploadRetry} from './upload-progress.js';
import {notify} from './small-notice.js';
import {buildNoteTree, flattenTree} from './doc-note-model.mjs';
import {fileProblem, docKind, sniffKind, fileBaseName, fileSource, partSource, newJobId, failReason, failText, doneText, topDoc, partDoc, partText,
  fillImages, waitKeys, NOTE_COUNT_MAX} from './doc-note-import-model.mjs';
import {createImportQueue} from './note-import-model.mjs';
import {noteDeletePath} from './basket-record-delete.js';

export const DOC_NOTE_EVENT = 'kptu:doc-note';
const PDF_LIB = new URL('./pdf-lib/pdfjs-dist-6.3.289/', import.meta.url);
const progress = new Map(); // 노트 id → {phase, step, pages, done, total} (이번 접속 메모리뿐)
const lastFail = new Map();
let queue = null, pdfFlight = null;

const emit = (id, phase, extra = {}) => { try { globalThis.window?.dispatchEvent?.(new CustomEvent(DOC_NOTE_EVENT, {detail:{id, phase, ...extra}})); } catch { /* 듣는 화면이 일을 막지 않는다 */ } };
const sameUser = job => job.rt.session.read()?.user?.id === job.owner;
const fail = code => Object.assign(new Error(code), {code});

function pdfjs() {
  pdfFlight ||= import(new URL('pdf.min.mjs', PDF_LIB).href).then(lib => { lib.GlobalWorkerOptions.workerSrc = new URL('pdf.worker.min.mjs', PDF_LIB).href; return lib; }).catch(error => { pdfFlight = null; throw error; });
  return pdfFlight;
}

export const docNoteProgress = id => progress.get(id) || null;
export const isMakingDocNote = id => !!queue?.has(id);
export const docNoteFailReason = id => lastFail.get(id) || null;
export const docNotesIdle = () => queue?.idle() || Promise.resolve();

function setProgress(job, p) {
  progress.set(job.id, p);
  emit(job.id, 'progress', {progress:p});
}

// 노트 하나에 파일(사진·원본)을 첨부로 올리고 새로 생긴 첨부들을 돌려준다(기존 basket-files 첨부 길, 사진 글자 읽기 없음).
// DOCIMP4(사용자 2026-12-10: 폰에서 '저장하는 중 3/9'가 멈추고 '사진 1개 올리는 중 · 마무리 중…'이 끝없이 되풀이):
//   · 한 장씩 보낸다(added[i] = files[i]의 첨부 — 그림과 첨부의 짝이 차례로 어긋나지 않게).
//   · 결과를 모르는 실패(다 보낸 뒤 답이 없음·그사이 바뀜·연결 끊김)는 노트를 다시 읽어, 서버가 이미 저장한 그 파일이 있으면 그 drive id를 쓴다(다시 올리지 않음).
//   · 다시 보내기는 한 파일에 UPLOAD_TRIES번까지, 일 전체 보내기 수는 job.sendCap까지 — 넘으면 실패로 끝낸다(끝없는 되풀이 없음).
//   · 공용 첨부 길이 실패한 파일에 다는 하단 한 줄 [다시](같은 파일을 이 일 밖에서 또 올림)는 뗀다. 다시 하기는 이 일의 [다시 시도] 하나.
export const UPLOAD_TRIES = 3;
const NO_RETRY = new Set(['session_required', 'session_changed', 'upload_cancelled', 'batch_other_row', 'note_not_found', 'file_too_large', 'too_many_attachments']);
const canRetry = error => !NO_RETRY.has(String(error?.code || '')) && ![400, 401, 403, 404, 413].includes(Number(error?.status) || 0);
// 이번 보내기 앞에 없던 첨부 중 같은 이름(그림 이름은 노트 안에서 '그림-n'으로 겹치지 않는다).
const sameFile = (a, file) => (a?.file_name ?? a?.name) === file.name;
async function uploadTo(noteId, files, job, attachments = [], onEach = () => {}) {
  let list = attachments;
  const added = [];
  onEach(0, files.length);
  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    for (let tries = 1; ; tries++) {
      if (!sameUser(job)) throw fail('login');
      job.sent = (job.sent || 0) + 1;
      if (job.sent > (job.sendCap || UPLOAD_TRIES)) throw Object.assign(fail('upload'), {cause:new Error('send_cap')});
      const before = new Set(list.map(a => a?.drive_file_id));
      const batch = createUploadBatch(noteId, list);
      batch.entries = [{file, kind:'pending', label:'대기'}];
      let error = null, got = null;
      try {
        await uploadNoteFiles(noteId, batch, {rt:job.rt, isCurrent:() => sameUser(job), photoText:'off'});
        list = batch.attachments;
        got = list.find(a => a?.drive_file_id && !before.has(a.drive_file_id)) || null;
        if (!got) error = Object.assign(new Error('note_save_result_unknown'), {code:'note_save_result_unknown'});
      } catch (e) { error = e; setUploadRetry(file, null); }
      if (got) { added[i] = got; break; }
      // 서버가 저장했을 수도 있다: 노트를 다시 읽어 그 파일이 새로 붙었으면 그것을 쓴다.
      const fresh = await readNoteDoc(noteId, job.rt).catch(() => null);
      if (Array.isArray(fresh?.attachments)) {
        list = fresh.attachments;
        got = list.find(a => a?.drive_file_id && !before.has(a.drive_file_id) && sameFile(a, file)) || null;
        if (got) { added[i] = got; break; }
      }
      if (tries >= UPLOAD_TRIES || !canRetry(error)) throw Object.assign(fail('upload'), {cause:error});
    }
    onEach(i + 1, files.length);
  }
  return {added, attachments:list};
}

// ---------- 읽기 ----------
async function readDoc(job) {
  const bytes = new Uint8Array(await job.file.arrayBuffer());
  const kind = sniffKind(bytes);
  if (kind !== docKind(job.file.name)) throw fail('not_doc');
  if (kind === 'pdf') {
    const lib = await pdfjs();
    const {readPdf, pageImages} = await import('./pdf-note-read.mjs');
    const task = lib.getDocument({data:bytes.slice(), cMapUrl:new URL('cmaps/', PDF_LIB).href, cMapPacked:true, isEvalSupported:false, disableFontFace:true, useSystemFonts:false, verbosity:0});
    let doc;
    try { doc = await task.promise; } catch (error) { throw error?.name === 'PasswordException' ? fail('encrypted') : error; }
    const pages = doc.numPages;
    setProgress(job, {phase:'reading', step:0, pages});
    const ir = await readPdf(lib, doc, {title:fileBaseName(job.file.name), onPage:n => { if (!sameUser(job)) throw fail('login'); setProgress(job, {phase:'reading', step:n, pages}); }});
    // 그림 사진(DOCIMP3): 쪽마다 한 번 그려 그림 자리를 잘라 낸다. 자르지 못한 그림은 그 쪽 전체 한 장으로 바꾸고, 그것도 못 하면 못 넣은 그림으로 센다.
    const images = new Map(), byPage = new Map(), drop = new Set(), swap = new Map();
    let lost = 0; const why = new Map();
    for (const f of ir.figures) byPage.set(f.page, [...(byPage.get(f.page) || []), f]);
    for (const [n, figs] of byPage) {
      if (!sameUser(job)) throw fail('login');
      let page = null;
      try {
        page = await doc.getPage(n);
        const out = await pageImages(page, figs);
        for (const [ref, blob] of out.images) images.set(ref, blob);
        if (out.page) { images.set(out.page.ref, out.page.blob); swap.set(out.page.replaces[0], {ref:out.page.ref, alt:`${n}쪽 전체`}); out.page.replaces.slice(1).forEach(r => drop.add(r)); }
        lost += out.lost.length;
        for (const e of out.errors) why.set(e, (why.get(e) || 0) + 1);
      } catch (error) {
        lost += figs.length;
        const e = String(error?.name || 'Error').replace(/[^A-Za-z]/g, '').slice(0, 40) || 'Error';
        why.set(e, (why.get(e) || 0) + 1);
      } finally { page?.cleanup?.(); }
    }
    if (swap.size || drop.size) ir.blocks = ir.blocks.filter(b => !(b.t === 'img' && drop.has(b.ref))).map(b => (b.t === 'img' && swap.has(b.ref) ? {...b, ...swap.get(b.ref)} : b));
    // 못 넣은 그림: 숫자와 오류 이름만(내용 없음) — 끝 알림 '못 넣은 그림 n개'와 개발 도구 콘솔에서 본다.
    if (lost) console.warn('[doc-note] 못 넣은 그림', lost, Object.fromEntries(why));
    return {ir, pages, images, lost, close:() => task.destroy()};
  }
  const {readHwpx, hwpxImageBytes} = await import('./hwpx-note-read.mjs');
  setProgress(job, {phase:'reading', step:0, pages:0});
  // 옛 한글(HWP 바이너리): 앱에 든 rhwp(칸막이 iframe)로 열어 HWPX로 바꾼 뒤 같은 길(설계 3-2 H2). 바이너리를 따로 해석하지 않는다.
  const hwpx = kind === 'hwp' ? await hwpToHwpx(bytes, job.file.name) : bytes;
  const ir = await readHwpx(hwpx, {title:fileBaseName(job.file.name)});
  setProgress(job, {phase:'reading', step:ir.pages, pages:ir.pages});
  const images = new Map(), byName = new Map();
  for (const im of ir.images) {
    // 같은 그림(같은 BinData)을 여러 자리에 쓴 문서: 한 번만 꺼내 같은 Blob을 준다(DOCIMP4 — 올리기도 한 번).
    if (byName.has(im.name)) { const b = byName.get(im.name); if (b) images.set(im.ref, b); continue; }
    let blob = null;
    try { const raw = await hwpxImageBytes(hwpx, im.name); if (raw?.length) blob = new Blob([raw], {type:im.mime}); }
    catch { /* 꺼내지 못한 그림은 자리만 남는다 */ }
    byName.set(im.name, blob);
    if (blob) images.set(im.ref, blob);
  }
  return {ir, pages:ir.pages, images, lost:ir.images.filter(im => !images.has(im.ref)).length, close:() => {}};
}

// HWP → HWPX: 숨긴 칸막이 편집기 하나를 열어 바꾸고 바로 닫는다(회의 파일 글 읽기 createHwpReader와 같은 칸막이).
async function hwpToHwpx(bytes, name) {
  const {createSandboxedEditor} = await import('./hwp-frame.js');
  const host = document.createElement('div');
  host.setAttribute('aria-hidden', 'true'); host.inert = true;
  host.style.cssText = 'position:fixed;left:0;top:0;width:800px;height:600px;opacity:0;pointer-events:none;z-index:-1;overflow:hidden';
  document.body.append(host);
  let editor = null;
  try {
    editor = await createSandboxedEditor(host);
    try { await editor.loadFile(bytes, name, {skipUnsavedGuard:true}); } catch (error) { throw /암호|password|encrypt|배포용/i.test(String(error?.message || '')) ? fail('encrypted') : error; }
    const out = await editor.exportHwpx();
    if (!out?.length) throw fail('read');
    return out;
  } finally { try { editor?.destroy(); } catch { /* 닫기 실패는 결과를 바꾸지 않는다 */ } host.remove(); }
}
// 같은 그림은 한 노트에 한 번만 올린다(머리말 로고 등).
async function digest(blob) {
  try { const h = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()); return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join(''); }
  catch { return null; }
}
const extOf = type => (/png/.test(type) ? 'png' : /gif/.test(type) ? 'gif' : /bmp/.test(type) ? 'bmp' : 'jpg');

// 그림 올리기(장 노트·맨 위 노트 같은 길): 본문 그림 자리의 사진을 그 노트 첨부로 올리고 자리를 채운 본문을 돌려준다(올릴 것이 없으면 null).
// DOCIMP3: 예전에는 장 노트만 올려, 첫 장 앞(또는 장 제목이 없는 짧은 문서 전체)의 그림은 맨 위 노트에서 '올리지 못한 사진' 자리로만 남았다.
async function placeImages(noteId, note, doc, images, job, attachments, onEach = () => {}) {
  if (!waitKeys(doc).length) return null;
  const files = [], keyFile = new Map(), seen = new Map();
  for (const b of note.blocks) if (b.t === 'img' && images.has(b.ref)) {
    const blob = images.get(b.ref), key = `docimg-${b.ref}`.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40), hash = await digest(blob);
    // 같은 그림은 한 번만(내용 지문, 지문을 못 내면 같은 Blob — 한글 파일에서 같은 그림을 여러 자리에 쓴 것은 readDoc이 한 Blob으로 준다).
    const same = hash || blob;
    if (seen.has(same)) { keyFile.set(key, seen.get(same)); continue; }
    const file = new File([blob], `그림-${files.length + 1}.${extOf(blob.type)}`, {type:blob.type || 'image/jpeg'});
    files.push(file); keyFile.set(key, file); seen.set(same, file);
  }
  if (!files.length) return null;
  const up = await uploadTo(noteId, files, job, attachments, onEach);
  const srcByWait = {};
  for (const [key, file] of keyFile) { const a = up.added[files.indexOf(file)]; if (a?.drive_file_id) srcByWait[key] = `drive:${a.drive_file_id}`; }
  return {doc:fillImages(doc, srcByWait), attachments:up.attachments};
}

// ---------- 일 하나 ----------
async function runJob(job) {
  if (!sameUser(job)) return {state:'skipped'};
  const made = []; // 이번 일로 만든 하위 노트 id(실패하면 휴지통으로)
  let reading = null;
  try {
    // 원본 파일: 맨 위 노트 첨부(다시 시도면 이미 있다).
    let original = job.original || null, topAttachments = job.attachments || [];
    job.sent = 0; job.sendCap = UPLOAD_TRIES; // 원본 한 개 몫(읽은 뒤 그림 수만큼 늘린다)
    if (!original) {
      const up = await uploadTo(job.id, [job.file], job, topAttachments);
      original = up.added[0] || null; topAttachments = up.attachments;
    }
    reading = await readDoc(job);
    const {ir, pages, images} = reading;
    if (!ir.blocks.length) throw fail('empty');
    const tree = buildNoteTree(ir, {fileName:job.file.name});
    if (tree.count > NOTE_COUNT_MAX) throw fail('too_many');
    // 일 전체 보내기 상한: 노트마다 올릴 그림 수(같은 Blob은 하나)의 합 × UPLOAD_TRIES. 이것을 넘는 보내기는 없다(끝없는 되풀이를 구조로 막음).
    const photoSends = flattenTree(tree).reduce((sum, {note}) => sum + new Set(note.blocks.filter(b => b.t === 'img' && images.has(b.ref)).map(b => images.get(b.ref))).size, 0);
    job.sendCap = job.sent + photoSends * UPLOAD_TRIES;
    if (!sameUser(job)) throw fail('login');
    await setNoteSource({id:job.id}, old => fileSource({...(old || {}), name:job.file.name, pages, state:'saving', job:job.job}), job.rt).catch(() => null);
    const order = flattenTree(tree).slice(1); // 맨 위 노트(나무 뿌리)는 이미 있다
    const ids = new Map([[tree, job.id]]);
    setProgress(job, {phase:'saving', done:0, total:order.length + 1});
    let done = 0;
    // 부모 먼저 만든다(나무 차례). 본문에 연결 줄을 따로 넣지 않는다 — 노트 화면이 블록 없는 하위 노트를 본문 끝에 하위 노트 블록으로 이어 보여 준다(NTB2, 장 차례 = 만든 차례).
    for (const {note, parent} of order) {
      if (!sameUser(job)) throw fail('login');
      const doc = partDoc(note);
      let row;
      try {
        row = await createNoteDoc({title:note.title, raw_text:partText(note), doc, folder:job.folder || undefined, parent_note_id:ids.get(parent), source:partSource(job.job)}, job.rt);
      } catch (error) { throw Object.assign(fail('save'), {cause:error}); }
      ids.set(note, row.id); made.push(row.id);
      // 그림: 이 노트 첨부로 올리고 자리를 채운다.
      const filled = await placeImages(row.id, note, doc, images, job, row.attachments || [], (photo, photos) => setProgress(job, {phase:'saving', done, total:order.length + 1, photo, photos}));
      if (filled) {
        const fresh = await readNoteDoc(row.id, job.rt);
        if (!fresh) throw fail('save');
        row = await saveNoteDoc(row.id, {title:note.title, raw_text:partText(note), doc:filled.doc, version:fresh.updated_at}, job.rt).catch(error => { throw Object.assign(fail('save'), {cause:error}); });
      }
      note.row = row;
      setProgress(job, {phase:'saving', done:++done, total:order.length + 1});
    }
    // 맨 위 노트: 원문 정보·원본·첫 장 앞 글. 그사이 사람이 맨 위 노트 본문을 고쳤으면 덮지 않는다(상태만 끝으로).
    const children = tree.children.map(c => ({id:ids.get(c), title:c.title}));
    const made_at = new Date().toLocaleDateString('ko-KR', {year:'numeric', month:'numeric', day:'numeric'});
    const fileBlock = original?.drive_file_id ? {src:`drive:${original.drive_file_id}`, name:job.file.name, size:job.file.size} : null;
    let doc = topDoc(tree, {fileName:job.file.name, pages, made:made_at, file:fileBlock});
    if (!sameUser(job)) throw fail('login');
    const topFilled = await placeImages(job.id, tree, doc, images, job, topAttachments, (photo, photos) => setProgress(job, {phase:'saving', done, total:order.length + 1, photo, photos}));
    if (topFilled) doc = topFilled.doc;
    const source = fileSource({name:job.file.name, pages, state:'ok', job:job.job, notes:tree.count});
    const text = [tree.title, ...children.map(c => c.title), partText(tree)].filter(Boolean).join('\n');
    try {
      await saveImportedNote(job.id, {title:tree.title, raw_text:text.slice(0, 100000), doc, source, check:row => row.raw_text === job.placeholder}, job.rt);
    } catch (error) {
      if (error?.code === 'note_missing') return {state:'gone'};
      if (error?.code !== 'note_edited') throw Object.assign(fail('save'), {cause:error});
      await setNoteSource({id:job.id}, () => source, job.rt);
    }
    lastFail.delete(job.id);
    return {state:'ok', count:tree.count, lost:reading.lost || 0};
  } catch (error) {
    const reason = failReason(error);
    lastFail.set(job.id, reason);
    // 만들다 만 하위 노트는 휴지통으로(지우지 않음 — 휴지통에서 되살릴 수 있다). 장 노트를 옮기면 서버가 그 아래 노트도 함께 옮긴다.
    await trashParts(job, made);
    if (sameUser(job)) await setNoteSource({id:job.id}, old => fileSource({...(old || {}), name:job.file.name, state:'failed', reason, job:job.job}), job.rt).catch(() => null);
    return {state:'failed', reason};
  } finally {
    progress.delete(job.id);
    try { await reading?.close(); } catch { /* 닫기 실패는 결과를 바꾸지 않는다 */ }
  }
}
async function trashParts(job, ids) {
  const ws = job.rt.context?.read?.()?.workspace?.id;
  if (!ws || !sameUser(job)) return;
  for (const id of ids.slice().reverse()) {
    try { await job.rt.api(noteDeletePath(id, ws), {method:'DELETE', prefer:'return=representation'}); } catch { /* 하나를 못 옮겨도 나머지는 옮긴다 */ }
  }
}

function report(event) {
  const {job} = event;
  if (event.type === 'start') { emit(job.id, 'start'); return; }
  if (event.type !== 'done') return;
  const outcome = event.outcome || {state:'failed', reason:'read'};
  if (outcome.state === 'skipped' || outcome.state === 'gone') { emit(job.id, 'gone'); return; }
  emit(job.id, outcome.state === 'ok' ? 'done' : 'failed', {reason:outcome.reason || null, count:outcome.count || 0, lost:outcome.lost || 0});
  if (!sameUser(job)) return;
  if (outcome.state === 'ok') notify(doneText(outcome.count, outcome.lost), {record:false, ...(outcome.lost ? {ms:5000} : {})});
  else notify(failText(outcome.reason), {record:false, ms:5000, actions:[{label:'다시 시도', run:({close}) => { close(); pickAgain({id:job.id, rt:job.rt}); }}]});
}
function enqueue(job) {
  queue ||= createImportQueue({run:runJob, report});
  return queue.add(job);
}
globalThis.window?.addEventListener?.('kptu:session-changed', () => lastFail.clear());

// 파일 고르기 창(다시 시도·새 노트 창 [파일]이 같은 것을 쓴다). 고르면 onFile(file).
export function pickDocFile(onFile) {
  const input = document.createElement('input');
  input.type = 'file'; input.accept = '.pdf,.hwp,.hwpx,application/pdf'; input.hidden = true;
  input.addEventListener('change', () => { const f = input.files?.[0]; input.remove(); if (f) onFile(f); }, {once:true});
  document.body.append(input);
  input.click();
}

// [파일]·끌어 놓기: 맨 위 노트를 바로 만들고 줄에 세운다. folder(선택) = 지금 폴더 {id, name}. 반환: 만든 노트 행. 맞지 않는 파일이면 던진다(message는 화면 글자).
export async function startDocNote({file, folder = null, rt = globalThis.window?.KPTURuntime} = {}) {
  const problem = fileProblem(file);
  if (problem) throw Object.assign(new Error(problem), {code:'bad_file'});
  const owner = rt.session.read()?.user?.id;
  if (!owner) throw new Error('로그인 정보가 바뀌었어요. 다시 열어 주세요.');
  const title = fileBaseName(file.name), job = newJobId();
  const placeholder = `${title}\n파일을 읽어 노트로 만드는 중이에요.`;
  const note = await createNoteDoc({title, raw_text:placeholder, folder:folder?.id ? folder : undefined, source:fileSource({name:file.name, state:'reading', job})}, rt);
  lastFail.delete(note.id);
  enqueue({id:note.id, file, folder:folder?.id ? folder : null, rt, owner, job, placeholder, attachments:[]});
  progress.set(note.id, {phase:'reading', step:0, pages:0});
  emit(note.id, 'created');
  return note;
}

// [다시 시도]: 같은 맨 위 노트로 파일을 다시 골라 처음부터(그 전에 이번 일의 하위 노트는 이미 휴지통). 원본은 이미 첨부돼 있으면 다시 올리지 않는다.
export async function retryDocNote(note, file, {rt = globalThis.window?.KPTURuntime} = {}) {
  const problem = fileProblem(file);
  if (problem) throw Object.assign(new Error(problem), {code:'bad_file'});
  if (!note?.id || isMakingDocNote(note.id)) return false;
  const owner = rt.session.read()?.user?.id;
  if (!owner) return false;
  const fresh = await readNoteDoc(note.id, rt);
  if (!fresh) return false;
  const old = fresh.metadata?.source || {};
  const original = (fresh.attachments || []).find(a => (a?.file_name ?? a?.name) === file.name && Number(a?.size_bytes ?? a?.size) === file.size) || null;
  const job = newJobId(), placeholder = fresh.raw_text;
  await setNoteSource({id:note.id}, () => fileSource({name:file.name, state:'reading', job}), rt);
  const meta = fresh.metadata || {};
  const folder = meta.folder_id && meta.folder ? {id:meta.folder_id, name:meta.folder} : null;
  lastFail.delete(note.id);
  enqueue({id:note.id, file, folder, rt, owner, job, placeholder, original, attachments:fresh.attachments || [], prevJob:old.job});
  progress.set(note.id, {phase:'reading', step:0, pages:0});
  emit(note.id, 'queued');
  return true;
}
function pickAgain(note) {
  pickDocFile(file => { retryDocNote(note, file, {rt:note.rt}).catch(error => notify(error?.message && /[가-힣]/.test(error.message) ? error.message : failText('read'), {record:false, ms:5000})); });
}
export {pickAgain as pickDocNoteAgain};
