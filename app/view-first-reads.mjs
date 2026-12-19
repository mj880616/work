// 요청 4488(CC130): 시작 화면이 맨 처음 묻는 우리 서버 읽기 주소. 앱 시작(loader-v2.js)이 소속·잠금 확인 직후 미리 보내 두고(KPTURuntime.prefetch — 메모리만),
// 화면이 같은 주소를 처음 물을 때 그 결과를 받아 쓴다. 구글 읽기(홈 오늘)는 home-first-reads.mjs.
// 전에는 화면 프로그램을 다 받고 실행한 뒤에야 폴더를 물어, 폴더 → 노트 → 기록으로 이어지는 기다림이 그 뒤에 그대로 더해졌다(식물 실측: 0.9초에 물을 수 있는 것을 1.6초에 물음).
// 여기에는 잠금 대상이 아닌 화면의, 작업공간만 알면 주소가 정해지는 첫 읽기만 둔다. 앱 전체 잠금이면 부르는 쪽(loader)이 보내지 않는다.
export const FIELDS_BASE = 'id,parent_id,name,sort_order,created_at';
export const FIELDS_FULL = FIELDS_BASE + ',record_role,record_ref,color,note_sort,props_def,table_view';
// note-folders-data.js readNoteFolders의 첫 물음과 같은 주소(그쪽이 이 함수를 쓴다 — 주소가 다르면 미리 보낸 결과를 못 받는다).
export const noteFoldersPath = (workspaceId, fields = FIELDS_FULL) => `/rest/v1/app_note_folders?workspace_id=eq.${workspaceId}&select=${fields}&order=sort_order.asc,created_at.asc&limit=2000`;

const FOLDER_VIEWS = new Set(['plants', 'wardrobe']);
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export function viewFirstReadPaths(search, workspaceId) {
  const view = new URLSearchParams(search || '').get('view');
  return FOLDER_VIEWS.has(view) && UUID.test(String(workspaceId || '')) ? [noteFoldersPath(workspaceId)] : [];
}
