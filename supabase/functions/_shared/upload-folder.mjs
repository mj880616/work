// 요청 #3838 LB4 WEEKLY-내보내기폴더(사용자 결정 2026-12-09 13:58 "이거는 여기다 자동으로 넣어야해 — 개인 주간 보고 폴더"):
// 앱이 만든 파일(주간 보고 한글 내보내기 등)을 처음부터 업무 자료의 정해진 폴더에 만든다 — 드라이브 자리 = 업무 자료 자리.
// 전에는 늘 드라이브 '자료실' 맨 위에 먼저 만들고 나중에 폴더 연결(화면)·드라이브 맞추기(workspace-drive)가 옮겼다.
// 맞추기가 돌기 전에 같은 주를 다시 확정하면 교체로 남은 옛 판(previous_files)이 맨 위에 남아, 업무 자료에는 없고 드라이브에만 보였다.
// 이 파일은 그 규칙 하나만 맡는다(네트워크는 부르는 쪽이 넘긴 DB 클라이언트로만):
//   ① 요청 칸 folder_id 읽기(허용 목록) ② 그 폴더가 내 작업공간의 살아 있는 폴더인지 서버에서 확인(내 로그인 토큰 = owner RLS, 남의 폴더는 안 보임 → 거절)
//   ③ 자료가 든 폴더의 짝 드라이브 폴더 ④ 새 자료를 그 폴더에 연결(내 토큰, 받는 폴더 트리거가 먼저 넣은 줄은 고쳐 씀).
// 화면이 보낸 작업공간·소유자 값은 쓰지 않는다(AGENTS.md 3절 3). 시험: tests/security/library-upload-folder.test.mjs

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// 드라이브 파일·폴더 id 모양(library-mirror.mjs isDriveId와 같은 뜻 — 글자·숫자·_- 10자 이상).
const isDriveId = v => typeof v === 'string' && /^[A-Za-z0-9_-]{10,200}$/.test(v);

// 요청 칸 folder_id: 없음 → {ok:true, id:null}(지금 그대로), uuid 하나 → {ok:true, id}. 그 밖의 값, 또는 다른 자료실 길과 같이 오면 거절.
export function folderWish(form) {
  const raw = form.get('folder_id');
  if (raw === null) return {ok: true, id: null};
  const id = String(raw).trim();
  if (!UUID.test(id)) return {ok: false};
  for (const other of ['receive', 'mode', 'replace_document_id', 'meeting_id']) {
    if (form.get(other) !== null) return {ok: false};
  }
  return {ok: true, id};
}

// 그 폴더가 이 작업공간의 휴지통 아닌 폴더인지. db = 요청한 사람 토큰의 클라이언트(owner RLS).
// {status:'ok', id, drive: 짝 드라이브 폴더 id|null} | {status:'missing'}(남의 폴더·휴지통·없음) | {status:'error'}
export async function readUploadFolder(db, workspaceId, id) {
  if (!db || !UUID.test(String(workspaceId || '')) || !UUID.test(String(id || ''))) return {status: 'error'};
  try {
    const r = await db.from('app_library_folders').select('id,workspace_id,drive_folder_id')
      .eq('id', id).eq('workspace_id', workspaceId).is('deleted_at', null).maybeSingle();
    if (r.error) return {status: 'error'};
    const f = r.data;
    if (!f || f.id !== id || f.workspace_id !== workspaceId) return {status: 'missing'};
    return {status: 'ok', id, drive: isDriveId(f.drive_folder_id) ? f.drive_folder_id : null};
  } catch { return {status: 'error'}; }
}

// 그 자료가 지금 든 폴더의 짝 드라이브 폴더 id(없거나 모르면 null — 부르는 쪽은 지금처럼 자료실 맨 위).
export async function readDocumentFolderDrive(db, workspaceId, documentId) {
  if (!db || !UUID.test(String(workspaceId || '')) || !UUID.test(String(documentId || ''))) return null;
  try {
    const it = await db.from('app_library_folder_items').select('folder_id').eq('document_id', documentId).eq('workspace_id', workspaceId).maybeSingle();
    const folderId = it?.data?.folder_id;
    if (it?.error || !UUID.test(String(folderId || ''))) return null;
    const f = await readUploadFolder(db, workspaceId, folderId);
    return f.status === 'ok' ? f.drive : null;
  } catch { return null; }
}

// 새 자료를 그 폴더에 연결. 받는 폴더 트리거(app_documents_receive_folder)가 같은 자료를 먼저 넣었으면 그 줄의 폴더만 바꾼다.
// 반환 true(그 폴더에 있음) | false(연결 못 함 — 자료는 폴더 밖·받는 폴더에 남는다).
export async function fileIntoFolder(db, {workspaceId, documentId, folderId}) {
  if (!db || !UUID.test(String(workspaceId || '')) || !UUID.test(String(documentId || '')) || !UUID.test(String(folderId || ''))) return false;
  const T = 'app_library_folder_items';
  try {
    const up = await db.from(T).update({folder_id: folderId}).eq('document_id', documentId).eq('workspace_id', workspaceId).select('document_id,folder_id');
    if (!up.error && Array.isArray(up.data) && up.data.length === 1) return up.data[0].folder_id === folderId;
    if (up.error) return false;
    const ins = await db.from(T).insert({document_id: documentId, folder_id: folderId, workspace_id: workspaceId}).select('document_id,folder_id');
    return !ins.error && Array.isArray(ins.data) && ins.data.length === 1 && ins.data[0].folder_id === folderId;
  } catch { return false; }
}

// 올릴 드라이브 폴더 순서: 짝 드라이브 폴더가 있으면 그것 먼저, 실패하면 자료실 맨 위(지금처럼 — 맞추기가 나중에 옮김).
export const uploadParents = (pair, library) => [...new Set([isDriveId(pair) ? pair : null, library].filter(Boolean))];
