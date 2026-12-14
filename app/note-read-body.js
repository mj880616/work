// 노트 읽기 본문 그리기 한 곳(요청 4420 LIBNOTE): 노트 화면(basket-notes.js paintRead)과 업무 자료 오른쪽 칸 읽기(library-note-read.js)가 같이 쓴다.
// 순서는 노트 화면 그대로 — 새 편집기로 저장한 본문(doc) → 있는 그대로(마크다운 끔) → 마크다운(사진 있는 글 → 마크다운 그림).
// 화면마다 다른 일(밑줄 칠하기·사진 기다림 표시 등)은 onDoc·onText 콜백으로 받는다.
import {renderMarkdownInto, showPlainText} from './markdown-view.js';
import {addVideoBoxes} from './video-embed.mjs';
import {paintDoc, paintMarkdownPhotos} from './note-body.js';
import {noteMarkdown} from './note-markdown.mjs';

// docNote: 본문(doc)으로 그릴 때 쓸 노트 값(하위 노트 블록 묶음이 다르면 노트 화면이 바꿔 준다). docOpts: paintDoc 추가 옵션(tasks·shape·subnote).
export function paintNoteBody(text, note, {rt, docNote = note, docOpts = {}, isCurrent = () => true, onDoc = () => {}, onText = () => {}} = {}) {
  const raw = note.raw_text || '';
  if (paintDoc(text, docNote, {rt, ...docOpts})) { onDoc(); return; }
  showPlainText(text, raw);
  text.dataset.noteView = noteMarkdown(note) ? 'markdown' : 'plain';
  // NOTE-유튜브보기: 있는 그대로 보기에서도 글 속 유튜브 주소마다 영상 칸(글 끝에). 글자는 그대로.
  if (!noteMarkdown(note)) { addVideoBoxes(text, {whole: true}); onText(); return; }
  // IMG1: 글 줄에 사진(`![설명](drive:<id>)`)이 있는 마크다운 노트는 변환한 모양으로 사진을 그 자리에.
  void paintMarkdownPhotos(text, note, {rt, isCurrent}).then(drew => drew ? onText() : renderMarkdownInto(text, raw, {isCurrent, videos: true}).then(onText));
}
