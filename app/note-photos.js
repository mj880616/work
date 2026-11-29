// NOTE-사진만보기(사용자 2026-11-29 결정, docs/design/approved/note-photo-only.md): 사진만 있는 노트(판정은 note-board-image-model.mjs
// photoOnlyFiles 한 곳)를 열면 머리 정보 줄 바로 아래에 사진을 화면 폭에 맞춰 바로 보인다(여러 장이면 세로로 차례대로).
// - 사진 = 지금 노트 첨부 사진 길 그대로(photoElement → basket-files photo, 서버가 그 노트의 주인인지 확인). 새 주소·새 권한 없음.
// - 받는 동안 칸 자리를 미리 잡는다: 칸은 폭 100%·비율 4:3(높이는 화면 높이의 70%까지) 고정이고 사진은 그 안에 맞춰(contain) 그린다 —
//   그림이 와도 칸 크기가 바뀌지 않는다(자리 바뀜 없음).
// - 사진을 누르면 공용 사진 크게 보기(photo-view.js — 확대·좌우 넘기기). 누르기는 basket-notes.js가 받는다(data-note-photo-open).
// - 사진 아래 작은 흐린 한 줄 '이름 · 크기 ⋯'. ⋯는 지금 첨부 ⋯와 같은 메뉴(data-note-file-more — [Drive에서 열기] [내려받기] [이름 수정] [빼기] [삭제]).
//   그 줄이 첨부 줄 몫이라(data-note-file·data-fr-row) [이름 수정]이 이름 글자 자리에서 열린다.
// 이 칸의 그리기 주인은 이 모듈 하나(paintNotePhotos). 같은 노트·같은 사진은 다시 그려도 그 칸을 그대로 둔다(깜박임 없음).
import {photoElement} from './diary-data.js';
import {attachmentName} from './attachment-name.mjs';
import {fileSize} from './basket-upload.js';
import {markRenameHost} from './file-rename.js';

const MORE_ICON = '<span class="more-dots" aria-hidden="true">⋯</span>';

function makeFigure(note, file, rt) {
  const fig = document.createElement('figure');
  fig.className = 'note-photo'; fig.dataset.notePhotoKey = `${note.id}:${file.drive_file_id}`;
  fig.dataset.noteFile = file.drive_file_id; fig.dataset.frRow = ''; fig.dataset.ctxRow = ''; // PC 우클릭 = 이 사진의 ⋯(공용 context-menu.js)
  const open = document.createElement('button');
  open.type = 'button'; open.className = 'note-photo-open'; open.dataset.notePhotoOpen = file.drive_file_id;
  const cap = document.createElement('figcaption'); cap.className = 'note-photo-cap';
  const name = document.createElement('span'); name.className = 'note-photo-name';
  const size = document.createElement('span'); size.className = 'note-photo-size';
  const more = document.createElement('button');
  more.type = 'button'; more.className = 'basket-icon-button note-file-more note-photo-more'; more.dataset.noteFileMore = file.drive_file_id;
  more.title = '메뉴'; more.setAttribute('aria-haspopup', 'true'); more.setAttribute('aria-expanded', 'false'); more.setAttribute('aria-controls', 'noteDocMenu');
  more.innerHTML = MORE_ICON;
  cap.append(name, size, more);
  open.append(photoElement(note, file, 'large', {label: attachmentName(file, '사진'), rt, link: false}));
  fig.append(open, cap);
  return fig;
}
function fillCaption(fig, note, file) {
  const shown = attachmentName(file, '사진');
  fig.querySelector('.note-photo-open').setAttribute('aria-label', `${shown} 크게 보기`);
  const name = fig.querySelector('.note-photo-name');
  name.textContent = shown;
  markRenameHost(name, {target: 'note', id: note.id, driveId: file.drive_file_id, name: String(file.file_name || '')});
  fig.querySelector('.note-photo-size').textContent = Number(file.size_bytes) > 0 ? ` · ${fileSize(file.size_bytes)}` : '';
  fig.querySelector('.note-photo-more').setAttribute('aria-label', `${shown} 메뉴`);
}

/** box: 노트 읽기 화면의 [data-note-photos] 칸. note: 열린 노트. files: photoOnlyFiles(note)(비면 칸을 비우고 감춘다). */
export function paintNotePhotos(box, note, files, {rt = window.KPTURuntime} = {}) {
  if (!box) return;
  const list = note?.id && Array.isArray(files) ? files.filter(f => f?.drive_file_id) : [];
  if (!list.length) { box.replaceChildren(); box.hidden = true; return; }
  const kept = new Map([...box.querySelectorAll(':scope > .note-photo')].map(fig => [fig.dataset.notePhotoKey, fig]));
  const figs = list.map(file => {
    const fig = kept.get(`${note.id}:${file.drive_file_id}`) || makeFigure(note, file, rt);
    fillCaption(fig, note, file);
    return fig;
  });
  // 순서·구성이 같으면 DOM을 건드리지 않는다(그림 칸이 다시 받는 일 없음).
  const now = [...box.children];
  if (now.length !== figs.length || figs.some((f, i) => now[i] !== f)) box.replaceChildren(...figs);
  box.hidden = false;
}
