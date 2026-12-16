// ORG-기록첨부(S50-22): pictures and files put into an organization's record input (담당조직 상세 [기록] 칸).
// - Putting them in: the update input's own file part (basket-upload.js mountBasketPicker — clip, drop, Ctrl+V paste of PR 1860).
//   No new store and no new upload path: saving goes through the update-with-files path (update-places.js saveUpdateFilesBehind —
//   BIZ-저장먼저닫기 2차: the letters first, the files behind on the update's line):
//   the basket update with its files in Drive, linked to this organization as a record, and its files put into this
//   organization's 자료 (basket-file-docs.js putFilesIntoTargets — the same 자료 link as 정리함 [자료로 넣기]).
// - Letters written → the letters are the record and the files hang on it.
// - No letters → the record's one line is made from the files ('그림 1장 · 이름', record-file-line.mjs fallbackFileLine). RECATT-A(요청 4422번,
//   사용자 결정 "AI 한줄요약은 내가 요청할 때만"): saving never asks the server AI for a line; the AI line is made only when the person presses
//   ⋯ [수정] › [요약 만들기]. The record's row is drawn at once as an 'uploading' row (workplace-detail.js) and becomes the real row in place.
import { createUploadBatch, mountBasketPicker } from './basket-upload.js';

// The clip button and the file rows of a record input. box: the input's box (drop and paste land there).
export function mountRecordAttach({pickerHost, filesHost, box, id, isBusy = () => false, isActive = () => true, onError = () => {}, onChange = () => {}}) {
  let batch = createUploadBatch();
  const picker = mountBasketPicker(pickerHost, {id, filesHost, dropTarget:box, pasteTarget:box, getBatch:() => batch, isBusy, isActive, onChange, onError});
  return {
    getBatch: () => batch,
    pending: () => batch.entries.filter(entry => entry.kind !== 'success').length,
    render: () => picker.render(),
    add: files => picker.add(files),
    reset() { batch = createUploadBatch(); picker.render(); },
  };
}
