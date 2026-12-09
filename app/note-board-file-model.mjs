// BOARD-파일바로(사용자 결정 2026-11-28 21:18 "보드에 파일 드래그드롭하면 … 노트 입력 화면창이 켜지고 파일이 첨부돼. 내가 원하는 건 걍 그 파일이
// 노트에 바로 삽입되는 거임", 21:30 "파일 첨부 기능도 있어야 해. 첨부된 파일은 '보드에서 올린 파일'이나 '잡동사니'로 자동으로 올라가",
// 21:28 "노트, 사진 등을 보드에서 복붙하더라도 실제 파일이나 노트가 2개 3개 되는 건 아냐", 21:29 "내가 이미 access 가능한 소스를 잘 활용해야지"):
// 노트 보드 파일 칸 계산(화면 없음, 시험 가능). 그리는 곳은 note-board.js, 넣는 흐름은 note-board-file.js 하나.
// - 파일 칸 하나 = 사진 아닌 파일 하나뿐인 노트 하나(본문 없음, 첨부 1개) — 사진 칸(note-board-image-model.mjs photoOnlyFile)과 같은 모양.
//   새 표·새 저장소·새 권한 없음: 파일은 그 노트 첨부(basket-files, 서버가 'WORK ON+ › 보드에서 올린 파일'에 넣음), 칸 자리는 노트 metadata.boards.
//   그래서 칸 복사·붙여넣기·지우기·되돌리기는 노트 카드 그대로다(복사해도 노트·파일은 하나 — 같은 노트를 가리키는 칸).
// - 기기 저장 없음.
import { fileKind } from './meeting-compact.js';
import { attachmentName } from './attachment-name.mjs';
import { isBoardImage } from './note-board-image-model.mjs';
import { fileSize } from './basket-upload.js';

export const FILE_MAX = 10; // 한 번에 넣는 파일 수(사진 PHOTO_MAX와 같음)
export const FILE_BYTES = 100 * 1024 * 1024; // 파일 하나 크기 한도(서버 basket-files MAX_FILE과 같음)
export const FILE_BOX = Object.freeze({w:220, h:56}); // 새 파일 칸 크기(판 px) — 카드 크기 범위(60~600) 안
export const FILE_GAP = 12; // 여러 파일을 나란히 놓을 때 칸 사이

// 끌어 놓은 파일을 사진(사진 칸)과 그 밖(파일 칸)으로 나눈다. 순서는 그대로.
export function splitDropped(files) {
  const pics = [], others = [];
  for (const f of files || []) if (f) (isBoardImage(f) ? pics : others).push(f);
  return {pics, others};
}

// 사진 아닌 파일 하나뿐인 노트(보드에서 파일 칸으로 보이는 노트): 본문이 비었고 첨부가 사진 아닌 파일 1개. 그 첨부를 돌려준다.
export function fileOnlyFile(note) {
  if (!note || String(note.raw_text || '').trim()) return null;
  const list = Array.isArray(note.attachments) ? note.attachments : [];
  if (list.length !== 1) return null;
  const f = list[0];
  return f && typeof f.drive_file_id === 'string' && f.drive_file_id && !/^image\//.test(f.mime_type || '') ? f : null;
}

// 새 노트 제목: 파일 이름 그대로(확장자 포함 — 무슨 파일인지 목록에서도 보이게). 제어 문자는 빈칸, 120자까지. 비면 '보드 파일 11월 28일 21:30'.
export function fileTitle(name, at = new Date()) {
  const base = String(name || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (base) return [...base].slice(0, 120).join('');
  const d = at instanceof Date && Number.isFinite(at.getTime()) ? at : new Date();
  const two = n => String(n).padStart(2, '0');
  return `보드 파일 ${d.getMonth() + 1}월 ${d.getDate()}일 ${two(d.getHours())}:${two(d.getMinutes())}`;
}

// 여러 파일을 놓은 자리부터 가로로 나란히(i번째 칸 자리).
export const fileSpot = (at, i) => ({x:Math.round((at?.x || 0) + i * (FILE_BOX.w + FILE_GAP)), y:Math.round(at?.y || 0)});

// 올리기 전 거르기: 빈 파일·너무 큰 파일은 칸을 만들지 않고 까닭만. → {ok:[파일], skipped:[{name, why}]}
export function checkFiles(files, max = FILE_MAX) {
  const ok = [], skipped = [];
  for (const f of files || []) {
    if (!f) continue;
    if (!(f.size > 0)) skipped.push({name:f.name || '파일', why:'빈 파일'});
    else if (f.size > FILE_BYTES) skipped.push({name:f.name || '파일', why:'100MB 넘음'});
    else if (ok.length >= max) skipped.push({name:f.name || '파일', why:`한 번에 ${max}개까지`});
    else ok.push(f);
  }
  return {ok, skipped};
}

// S87-09 A안: 노트·파일 카드 = 선 아이콘(크기는 CSS --ds-board-icon) + 제목 글자. 색은 CSS(노트 남색, 파일은 종류별 --ds-file-*-ink).
const IC_OPEN = '<svg class="nb-ic" viewBox="0 0 16 16" aria-hidden="true" focusable="false">';
const IC_LINES = '<path d="M5.25 8h5.5M5.25 10.5h3.5" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>';
export const NOTE_CARD_ICON = `${IC_OPEN}<path d="M3.75 1.75h6l2.5 2.5v10h-8.5z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/><path d="M5.25 6h3.5" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>${IC_LINES}</svg>`;
const FILE_CARD_ICON = `${IC_OPEN}<path d="M3.75 1.75h5.5l3 3v9.5h-8.5z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/><path d="M9 1.9v3h3" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/>${IC_LINES}</svg>`;

// 파일 칸 안쪽(카드 열기 단추 안): 종류 색 아이콘 + 이름. alias = 이 보드에 보일 글자(별명)가 있으면 이름 대신.
export function fileCellHtml(file, esc, alias = '') {
  const name = attachmentName(file), kind = fileKind(name);
  return `<span class="nb-file" data-nb-file="${esc(file?.drive_file_id || '')}" data-kind="${esc(kind.key)}">${FILE_CARD_ICON}<span class="nb-file-name">${esc(alias || name)}</span></span>`;
}

// 올리는 중 칸(판 위 자리 잡기): 종류·이름 · 진행 막대 · 상태 한 줄 · 실패하면 [다시 올리기]·[빼기].
export function pendingCellHtml(file, esc) {
  const name = String(file?.name || '파일'), kind = fileKind(name);
  return `<span class="file-kind" data-kind="${esc(kind.key)}" aria-hidden="true">${esc(kind.label)}</span><span class="nb-file-main"><b class="nb-file-name">${esc(name)}</b>`
    + `<span class="nb-pend-track" role="progressbar" aria-label="업로드" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><span class="nb-pend-bar" data-nb-pend-bar></span></span>`
    + `<small class="nb-file-meta" data-nb-pend-note role="status">올리는 중…</small></span>`
    + `<span class="nb-pend-acts"><button type="button" class="icon-btn" data-nb-pend-retry hidden>다시 올리기</button><button type="button" class="icon-btn" data-nb-pend-drop aria-label="이 칸 빼기" title="빼기">✕</button></span>`;
}

// [파일] 고르기 창 줄: 이미 있는 파일 칸 노트(사진 아닌 파일 하나뿐인 노트)를 최근 바뀐 순으로. 이 보드에 이미 있으면 고를 수 없고 '이 보드에 있음'.
// notes = 지금 읽은 내 노트 목록(owner RLS로 서버에서 읽은 것), onBoard(id) = 이 보드에 놓였나. → library-move-picker rows 모양 {recent, all, total}.
export function pickFileRows(notes, {query = '', onBoard = () => false, hidden = () => false} = {}) {
  const q = String(query || '').trim().toLocaleLowerCase('ko');
  const rows = [];
  for (const n of notes || []) {
    if (hidden(n)) continue;
    const f = fileOnlyFile(n); if (!f) continue;
    const name = attachmentName(f);
    if (q && !name.toLocaleLowerCase('ko').includes(q)) continue;
    const here = !!onBoard(n.id);
    rows.push({id:n.id, label:name, name, kind:fileKind(name).label, meta:Number(f.size_bytes) > 0 ? fileSize(Number(f.size_bytes)) : '',
      enabled:!here, ...(here ? {tag:'이 보드에 있음'} : {}), at:String(n.updated_at || n.created_at || '')});
  }
  rows.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
  return {recent:[], all:rows.map(({at, ...r}) => r), total:rows.length, ...(q ? {} : {allLabel:'올린 파일'})};
}
