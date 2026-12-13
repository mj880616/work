// REC-말로남기기(요청 4213): '말로 남기기' 창의 [넣기] — 넣을 곳 셋에 글을 넣고, 되돌리기 함수를 돌려준다. 새 저장 길·새 표 없음.
// - 하루 기록: 오늘(서울) 하루 기록 끝에 '· 14:20 글' 한 줄(diary-data.js readDiaryDay·createDiary·saveDiaryText, 판 비교 strict 저장).
//   하루 기록은 지금처럼 AI 내보내기 꺼짐(createDiary가 ai_export_allowed:false). 글 모양(doc)이 있으면 같은 줄을 문단으로 함께 붙인다(diary-send.js와 같은 길).
//   되돌리기: 방금 만든 하루 기록이면 지우고(사진이 없을 때만 — dropEmptyDiary), 있던 하루 기록이면 넣기 전 글로 판 비교 저장(그사이 바뀌었으면 덮어쓰지 않음).
// - 노트: 새 노트 한 장(basket-data.js createNoteDoc, 제목 = 첫 줄). 되돌리기는 그 노트를 휴지통으로(30일 안 되살리기, basket-record-delete.js).
// - 업무 · 기억할 것: 기존 '기억할 것으로 보내기'와 같은 길(family-note-send.js addLine kind 'work', '☐ 글' 한 줄). 업무 노트가 아직 없으면
//   폴더를 묻지 않고 폴더 밖에 만든다(창 위에 또 창을 띄우지 않음). 되돌리기는 그 줄 하나만 뺀다(undoDone).
// 실패하면 던진다(부른 창은 닫히지 않고 글을 그대로 둔다). 기기에 아무것도 저장하지 않는다.
import {readDiaryDay, createDiary, saveDiaryText, dropEmptyDiary, diaryText, validateDiaryText, todayKey} from './diary-data.js';
import {diaryStartDoc, joinDiaryDocs, diaryHasDoc} from './diary-doc.mjs';
import {plainToDocKeep} from './ed-markdown.mjs';
import {seoulClock} from './meeting-time.js';
import {diaryLine, appendDiaryText, cleanVoice, destOf} from './voice-model.mjs';

const conflict = {status: 'conflict'};

async function putDiary(text, rt, now) {
  const day = todayKey(), line = diaryLine(text, seoulClock(now));
  if (!line) throw new Error('넣을 글이 없어요.');
  let row = await readDiaryDay(day, rt), created = false;
  if (!row) {
    try { row = await createDiary({day, text: line}, rt); created = true; }
    catch (error) { if (error?.code !== 'diary_exists') throw error; row = await readDiaryDay(day, rt); if (!row) throw error; }
  }
  if (created) {
    const id = row.id;
    return async () => {
      const fresh = await readDiaryDay(day, rt);
      if (!fresh || fresh.id !== id) return conflict;
      if (fresh.updated_at !== row.updated_at || fresh.attachments?.length) return conflict;
      await dropEmptyDiary(fresh, rt);
      return {status: 'ok'};
    };
  }
  const before = {text: diaryText(row), doc: diaryHasDoc(row) ? row.doc : null};
  const joined = appendDiaryText(before.text, line);
  validateDiaryText(joined);
  const saved = await saveDiaryText(row, joined, rt, {doc: joinDiaryDocs(diaryStartDoc(row), plainToDocKeep(line)), strict: true});
  return async () => {
    const fresh = await readDiaryDay(day, rt);
    if (!fresh || fresh.id !== saved.id || fresh.updated_at !== saved.updated_at) return conflict;
    await saveDiaryText(fresh, before.text, rt, {...(before.doc ? {doc: before.doc} : {}), strict: true});
    return {status: 'ok'};
  };
}

async function putNote(text, rt) {
  const [{createNoteDoc, noteTitleFromText}, {deleteNoteOriginal}] = await Promise.all([import('./basket-data.js'), import('./basket-record-delete.js')]);
  const doc = plainToDocKeep(text);
  const saved = await createNoteDoc({title: [...noteTitleFromText(text)].slice(0, 40).join('') || '새 노트', raw_text: text, doc}, rt);
  const id = saved?.id;
  if (!id) throw new Error('노트를 만들지 못했어요.');
  return async () => {
    const r = await deleteNoteOriginal(id, {rt, trash: true, confirmed: true});
    return r?.status === 'deleted' ? {status: 'ok'} : r;
  };
}

async function putWork(text, rt) {
  const {addLine, undoDone, listLine} = await import('./family-note-send.js');
  const line = listLine(text);
  const sent = await addLine(rt, {kind: 'work', line, body: text, pick: async () => null});
  if (!sent?.noteId) throw new Error('업무 · 기억할 것에 넣지 못했어요.');
  return async () => { await undoDone(rt, {noteId: sent.noteId, line: sent.line}); return {status: 'ok'}; };
}

/** 글을 넣을 곳에 넣는다. 반환: 되돌리기 함수(small-notice.js notify의 undo 모양). */
export async function putVoice(dest, text, {rt = window.KPTURuntime, now = new Date()} = {}) {
  const clean = cleanVoice(text);
  if (!clean) throw new Error('넣을 글이 없어요.');
  switch (destOf(dest)) {
    case 'note': return putNote(clean, rt);
    case 'work': return putWork(clean, rt);
    default: return putDiary(clean, rt, now);
  }
}
