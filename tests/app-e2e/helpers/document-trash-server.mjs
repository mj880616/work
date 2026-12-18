// TRASH-자료실자료 ③: 업무 자료 휴지통의 가짜 서버(합성 자료만). 화면 시험의 라우트 안에서 먼저 물어보고, 휴지통 일이면 답(JSON)을 돌려준다(아니면 undefined).
// state.docs: 살아 있는 자료. state.docTrash: 휴지통 자료(지운 시각이 붙음). (폴더 휴지통 s.trash와 섞이지 않게 따로 둔다.) state.deletes·state.trashRpc: 받은 요청 기록. state.failIds: 서버가 거절할 자료.
// state.deleteHold: 이 약속이 끝난 뒤 답한다(느린 서버). state.noDocumentTrash: 휴지통을 모르는 서버(DB 적용 전).
export async function documentTrashReply(state, path, body) {
  state.docTrash ??= []; state.trashRpc ??= []; state.deletes ??= []; state.trashOrder ??= state.docs.map(d => d.id);
  const put = list => { state.docs = [...state.docs, ...list].sort((a, b) => state.trashOrder.indexOf(a.id) - state.trashOrder.indexOf(b.id)); };
  if (path === '/functions/v1/document-actions' && ['delete', 'delete-many'].includes(body?.action)) {
    state.deletes.push(body);
    if (state.deleteHold) await state.deleteHold;
    const ids = body.document_ids || [body.document_id], bad = new Set(state.failIds || []);
    const gone = state.docs.filter(d => ids.includes(d.id) && !bad.has(d.id));
    state.docs = state.docs.filter(d => !gone.includes(d));
    state.docTrash.unshift(...gone.map(d => ({ ...d, deleted_at: '2026-12-18T01:00:00Z' })));
    const results = ids.map(id => gone.some(d => d.id === id) ? { id, ok: true, trashed: true, drive_result: 'preserved', drive_preserved: true, reason: 'linked_original' } : { id, ok: false, code: 'DOCUMENT_CHANGED' });
    return { ok: true, stopped: false, results };
  }
  if (path === '/functions/v1/document-actions' && body?.action === 'purge') {
    state.trashRpc.push({ fn: 'purge', ids: body.document_ids });
    const bad = new Set(state.purgeFailIds || []);
    const results = body.document_ids.map(id => bad.has(id) ? { id, ok: false, code: 'DRIVE_AUTH' } : { id, ok: true, drive_result: 'trashed', drive_preserved: false, reason: 'ordinary_library' });
    state.docTrash = state.docTrash.filter(d => !body.document_ids.includes(d.id) || bad.has(d.id));
    return { ok: true, stopped: bad.size > 0, results };
  }
  if (!/^\/rest\/v1\/rpc\/app_trash_(list|restore|purge)$/.test(path) || body?.p_kind !== 'document' || state.noDocumentTrash) return undefined;
  const fn = path.split('/').at(-1);
  if (fn === 'app_trash_list') return state.docTrash.map(d => ({ kind: 'document', id: d.id, workspace_id: d.workspace_id, title: d.title, file_name: d.file_name, has_file: !!d.file_id, deleted_at: d.deleted_at }));
  state.trashRpc.push({ fn, id: body.p_id });
  if (fn === 'app_trash_purge') throw new Error('document purge must go through document-actions');
  const back = state.docTrash.filter(d => d.id === body.p_id);
  state.docTrash = state.docTrash.filter(d => d.id !== body.p_id);
  put(back.map(({ deleted_at, ...d }) => d));
  return { ok: true, kind: 'document', id: body.p_id, restored: back.length };
}
