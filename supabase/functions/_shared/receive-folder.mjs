// PC-끌어놓기세칸 ①(사용자 결정 2026-11-30, docs/design/approved/pc-drop-three-slots.md): 자료실 받는 폴더('잡동사니' — 이름은 사람마다)가
// 지금 켜져 있는지 서버에서 다시 찾는다. 찾는 규칙은 넣기 뒤 트리거 private.app_documents_receive_folder(migration 20261111181000)와 같다:
// 이 사람(작업공간 owner)의 프로필 칸 library_receive_folder가 가리키는 폴더가 같은 작업공간 것이고 휴지통에 없을 때만 켜짐.
// 화면·PC가 보낸 폴더 id는 읽지 않는다(요청에는 '받는 폴더로' 바람 하나만 있다). 읽기만 하고 쓰지 않는다.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// 요청 칸 receive: 없음 → null(지금 그대로), 'required' → 받는 폴더로만(꺼져 있으면 거절). 그 밖의 값은 거절(허용 목록).
// 다른 자료실 길(사업 보고·사업영역·파일 바꾸기·한 줄 제안)과 함께 오면 뜻이 겹치므로 거절한다.
export function receiveWish(form) {
  const raw = form.get('receive');
  if (raw === null) return {ok: true, wish: null};
  if (raw !== 'required') return {ok: false};
  for (const other of ['mode', 'replace_document_id', 'project_id', 'meeting_id']) {
    if (form.get(other) !== null) return {ok: false};
  }
  return {ok: true, wish: 'required'};
}

// {status:'on', id} | {status:'off'} | {status:'error'} — 서버 키(admin)로 읽되 user·workspace는 서버가 확인한 값만 받는다.
export async function liveReceiveFolder(admin, userId, workspaceId) {
  if (typeof userId !== 'string' || !userId || typeof workspaceId !== 'string' || !UUID.test(workspaceId)) return {status: 'error'};
  const profile = await admin.from('app_profiles').select('library_receive_folder').eq('user_id', userId).maybeSingle();
  if (profile.error) return {status: 'error'};
  const id = profile.data?.library_receive_folder ?? null;
  if (id === null) return {status: 'off'};
  if (typeof id !== 'string' || !UUID.test(id)) return {status: 'error'};
  const folder = await admin.from('app_library_folders').select('id').eq('id', id).eq('workspace_id', workspaceId)
    .is('deleted_at', null).maybeSingle();
  if (folder.error) return {status: 'error'};
  return folder.data?.id === id ? {status: 'on', id} : {status: 'off'};
}
