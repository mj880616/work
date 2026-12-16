// 요청 4420 LIBNOTE: 업무 자료에서 노트를 누르면 오른쪽 칸에 '읽기'로 먼저 여는 읽기 화면(그리기만 — 열고 닫기·길·뒤로가기는 library-upload.js, 수정은 library-notes.js).
// 본문 그리기는 노트 화면과 같은 부품 하나(note-read-body.js), 사진·첨부 줄도 노트 화면이 쓰는 공용 부품(note-photos.js·meeting-compact.js fileLine). 새 읽기 그리기를 만들지 않는다.
// 잠금: 열기 전에 library-notes.js가 같은 판정(feature-lock noteHidden)으로 거른다. 이 화면은 본문을 읽어 온 노트 값만 그린다.
import {paintNoteBody} from './note-read-body.js';
import {paintNotePhotos} from './note-photos.js';
import {paintHtmlAttachments} from './html-frame.js';
import {photoOnlyFiles} from './note-board-image-model.mjs';
import {fileLine} from './meeting-compact.js';
import {driveFileUrl, fileSize} from './basket-upload.js';
import {attachmentName} from './attachment-name.mjs';
import {noteRowDate} from './library-notes-model.mjs';
import {hasDoc} from './note-doc.mjs';

// 읽기 틀: 머리 한 줄([‹]·길·[수정]) → 제목·수정한 날 → 본문 → HTML 첨부 → 사진 → 첨부. 차례는 노트 화면(NTM1)과 같다.
export function noteReadShell({esc, crumb = []}) {
  const trail = crumb.map(c => `<span class="lu-nr-crumb-i">${esc(c)}</span>`).join('<span class="lu-nr-crumb-sep" aria-hidden="true">›</span>');
  return `<article class="lu-note-read" data-lu-note-read tabindex="-1" aria-label="노트 읽기">`
    + `<div class="lu-nr-head"><button type="button" class="icon-btn fp-up lu-nr-back" data-lu-nr-back aria-label="폴더 내용으로" title="폴더 내용으로 (Esc)">‹</button>`
    + `<nav class="lu-nr-crumb" aria-label="지금 위치">${trail}</nav>`
    + `<button type="button" class="secondary lu-nr-edit" data-lu-nr-edit>수정</button></div>`
    + `<h2 class="lu-nr-title" data-lu-nr-title></h2><p class="lu-nr-when" data-lu-nr-when></p>`
    + `<div class="basket-read-text line-w lu-nr-text" data-lu-nr-text tabindex="-1" role="region" aria-label="노트 본문"></div>`
    + `<div class="basket-html-views" data-lu-nr-html tabindex="-1" role="region" aria-label="HTML 첨부 화면"></div>`
    + `<div class="note-photos" data-lu-nr-photos tabindex="-1" role="region" aria-label="사진" hidden></div>`
    + `<div class="note-files lu-nr-files" data-lu-nr-files tabindex="-1" role="region" aria-label="첨부 파일"></div></article>`;
}

// root(noteReadShell로 만든 칸)에 note(readNoteDoc 값)를 그린다. 같은 칸에 다시 불러도 된다(저장 뒤 새로 고침).
export function paintNoteRead(root, note, {rt, esc, isCurrent = () => root.isConnected}) {
  const q = s => root.querySelector(s);
  q('[data-lu-nr-title]').textContent = note.title || '노트';
  const when = noteRowDate(note.updated_at);
  q('[data-lu-nr-when]').textContent = when ? `수정한 날 ${when}` : '';
  const text = q('[data-lu-nr-text]'), files = note.attachments || [], raw = note.raw_text || '';
  const htmlCount = paintHtmlAttachments(q('[data-lu-nr-html]'), {noteId: note.id, attachments: files, rt, isCurrent});
  const photoFiles = photoOnlyFiles(note);
  const blank = !raw && !hasDoc(note);
  text.hidden = blank && (htmlCount > 0 || files.length > 0);
  text.classList.toggle('basket-read-empty', blank);
  if (blank) text.textContent = htmlCount || files.length ? '' : '본문이 없는 노트입니다.';
  else paintNoteBody(text, note, {rt, isCurrent});
  paintNotePhotos(q('[data-lu-nr-photos]'), note, photoFiles, {rt});
  const rest = photoFiles.length ? [] : files;
  q('[data-lu-nr-files]').innerHTML = rest.length ? `<p class="note-files-head lu-nr-files-head">첨부 ${rest.length}개</p>` + rest.map(file => {
    const url = driveFileUrl(file.drive_file_id), name = attachmentName(file);
    const link = url ? `<a class="file-line-link" href="${url}" target="_blank" rel="noopener noreferrer" aria-label="${esc(name)} Drive에서 열기">Drive에서 열기</a>` : '<span class="file-line-state">링크를 확인할 수 없어요.</span>';
    return fileLine({name, meta: fileSize(file.size_bytes), cls: 'note-file-line', end: link, attrs: ` data-note-file="${esc(file.drive_file_id)}"`});
  }).join('') : '';
}
