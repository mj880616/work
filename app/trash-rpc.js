// 휴지통 목록·되돌리기·영구 삭제 호출(TRASH-화면2, S69-27 노트 휴지통에서 영구 삭제를 더함). 상태 판단은 app_trash_list(종류) 한 번의 결과뿐이다.
// trash-actions.js(deleteToTrash)와 basket-record-delete.js(노트·업데이트 [지우기])가 함께 쓴다. 브라우저 저장소는 쓰지 않는다.
import {DOCUMENT_TRASH_KIND, TRASH_TEXT, classifyTrashError, classifyTrashList, normalizeTrashRows, trashErrorText} from './project-trash-model.mjs';

const rpc = (rt, fn, body, options = {}) => rt.api(`/rest/v1/rpc/${fn}`, {method: 'POST', body, singleFlight: false, ...options});

export async function readTrashKind(kind, rt = window.KPTURuntime) {
  try {
    const data = await rpc(rt, 'app_trash_list', {p_kind: kind}, {readOnly: true}); // 읽기만 — '저장됨'(kptu:api-saved)으로 알리지 않는다
    return {state: classifyTrashList(data), rows: normalizeTrashRows(data, kind)};
  } catch (error) {
    return {state: classifyTrashError(error, kind), rows: []};
  }
}

export async function restoreFromTrashKind(kind, id, rt = window.KPTURuntime) {
  try {
    await rpc(rt, 'app_trash_restore', {p_kind: kind, p_id: id});
    return {ok: true};
  } catch (error) {
    return {ok: false, message: trashErrorText(error, TRASH_TEXT.UNDO_FAILED, kind)};
  }
}

// 영구 삭제(app_trash_purge, 서버가 종류·주인을 다시 확인한다). 되돌릴 수 없으니 묻기는 부르는 쪽이 먼저 한다.
// TRASH-자료실자료 ③: 업무 자료는 Drive 원본까지 다뤄야 해 DB 함수가 아니라 서버 함수(document-actions 'purge')가 지운다(여럿을 한 요청에).
// 자료마다 결과를 받아 지워진 것(done)과 첫 실패 글(message)을 돌려준다. 이미 없는 자료(NOT_FOUND)는 지워진 것으로 본다.
export const PURGE_CHUNK = 20;
export async function purgeDocuments(ids, rt = window.KPTURuntime) {
  const done = [];
  let code = '';
  for (let i = 0; i < ids.length && !code; i += PURGE_CHUNK) {
    const part = ids.slice(i, i + PURGE_CHUNK);
    let rows = null;
    try { rows = (await rt.api('/functions/v1/document-actions', {method: 'POST', body: {action: 'purge', document_ids: part}, singleFlight: false, refreshSession: false, timeoutMs: 120000}))?.results; } catch { /* 아래에서 결과 모름 */ }
    if (!Array.isArray(rows)) { code = 'RESULT_UNKNOWN'; break; }
    for (const id of part) {
      const r = rows.find((x) => x?.id === id);
      if (r?.ok === true || r?.code === 'NOT_FOUND') done.push(id); else code ||= r?.code || 'RESULT_UNKNOWN';
    }
  }
  const message = !code ? '' : code === 'DRIVE_AUTH' || code === 'SKIPPED' ? 'Google Drive 연결을 확인한 뒤 다시 시도해 주세요.'
    : code === 'RESULT_UNKNOWN' ? '결과를 확인하지 못했어요. 휴지통을 다시 열어 확인해 주세요.' : code === 'NOT_IN_TRASH' || code === 'DOCUMENT_CHANGED' ? '그사이 바뀐 자료는 그대로 뒀어요.' : '영구 삭제하지 못했어요. 다시 시도해 주세요.';
  return {ok: !code, done, message};
}
export async function purgeFromTrashKind(kind, id, rt = window.KPTURuntime) {
  if (kind === DOCUMENT_TRASH_KIND) return purgeDocuments([id], rt);
  try {
    await rpc(rt, 'app_trash_purge', {p_kind: kind, p_id: id});
    return {ok: true};
  } catch (error) {
    return {ok: false, message: trashErrorText(error, '영구 삭제하지 못했어요. 다시 시도해 주세요.')};
  }
}
