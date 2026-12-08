// V90-BR1 사업 보고 서식 저장(이슈 3757): the small pure rules for keeping a 사업 보고 text's saved form (ed1) next to its letters.
// No DOM; Node tests run it. The 결과 원문 (transcript_text) and 특이사항 (notes) letters stay the copy every other reader uses
// (검색·AI·주간 보고·업무일지·전사 — unchanged); the saved form is kept in transcript_doc / notes_doc (20261208140000_meeting_doc_columns).
//   DOC_COLUMN               — letters column → its saved-form column.
//   lettersOf(value)         — the letters stored for a saved form: the same markdown letters the field held before (docToMarkdown).
//   keptDoc(value)           — the saved form worth storing, or null: a text of plain paragraphs (no format, no blank-line paragraphs
//                              beyond what the letters keep) reads back the same from its letters, so it stores no saved form.
//   liveDoc(row, key)        — the row's saved form for the letters column key, only while the stored letters are still what that
//                              saved form writes. Any path that changes the letters alone (전사 붙이기·합치기 되돌리기·파일 글 붙이기·
//                              AI 초안 확정) leaves an older saved form behind, and the screens then read the letters as before.
//   readLines(row, key)      — V91-BR2(PR 3768 검증 남은 문제 2): the lines a reader shows (주간 보고 2. 2) 세부 내용·주요 사업 창·한글 파일):
//                              the saved form read as lines when it is live (table cell paragraphs stay lines, blank lines stay, bold = **…**),
//                              else the letters read as markdown (cell-format.mjs markdownLines: no &nbsp; / \[ / | marks left).
//   docPatch(row, key, doc)  — the saved-form part of a PATCH body: {[column]: doc} when there is one to store or the row already has the
//                              column (so a format taken out is cleared); {} otherwise (a server before the column exists is not sent it).
import {cleanDoc, DEFAULT_BODY} from './ed-schema.mjs';
import {docToMarkdown} from './ed-markdown-out.mjs';
import {cellLetters, cellLines, markdownLines} from './cell-format.mjs';

export const DOC_COLUMN = Object.freeze({transcript_text: 'transcript_doc', notes: 'notes_doc'});
const letters = value => String(value ?? '').replace(/\r\n?/g, '\n');

export const lettersOf = value => docToMarkdown(value);

const plainInline = node => node.type === 'hard_break' || (node.type === 'text' && !(node.marks && node.marks.length));
const plainParagraph = node => node?.type === 'paragraph' &&
  Object.entries(node.attrs || {}).every(([k, v]) => k === 'style' ? v === DEFAULT_BODY : !v) &&
  (node.content || []).every(plainInline);

export function keptDoc(value) {
  const clean = cleanDoc(value);
  if (!clean) return null;
  const content = clean.doc.content || [];
  if (content.every(plainParagraph)) return null;
  return clean;
}

export function liveDoc(row, key) {
  const column = DOC_COLUMN[key];
  if (!column || !row) return null;
  const clean = keptDoc(row[column]);
  if (!clean) return null;
  return lettersOf(clean) === letters(row[key]) ? clean : null;
}

export function docPatch(row, key, doc) {
  const column = DOC_COLUMN[key];
  if (!column) return {};
  const kept = keptDoc(doc);
  if (kept) return {[column]: kept};
  return row && Object.prototype.hasOwnProperty.call(row, column) && row[column] != null ? {[column]: null} : {};
}

// The same JSON value whatever the key order (jsonb gives keys back in its own order): used to confirm a saved row.
export function sameJson(a, b) {
  const sorted = v => Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object'
    ? Object.fromEntries(Object.keys(v).sort().map(k => [k, sorted(v[k])])) : v;
  return JSON.stringify(sorted(a ?? null)) === JSON.stringify(sorted(b ?? null));
}

export function readLines(row, key) {
  const doc = liveDoc(row, key);
  return doc ? cellLines(cellLetters(doc)) : markdownLines(row?.[key]);
}
