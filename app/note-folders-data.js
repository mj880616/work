// NOTE-탐색기: 노트 폴더 표(app_note_folders, migration 20261028170000) 읽기·쓰기. 기존 owner-RLS REST 길(rt.api)만 쓴다.
// 표가 아직 없으면(DB 적용 전, PostgREST 404/PGRST205) readNoteFolders가 {ready:false}를 돌려주고 화면은 노트에 적힌 이름 폴더를 읽기 전용으로 보인다.
// 기기 저장 없음. 노트가 어느 폴더에 있는지는 basket-data.js setNoteFolderRef(노트 metadata)가 적는다.
const ws = rt => { const id = rt.context.read()?.workspace?.id; if (!id) throw new Error('작업공간을 확인하지 못했어요.'); return encodeURIComponent(id); };
// color: FOLDER-순서·색 ②(migration 20261104200500, 1~8 또는 null). note_sort: NOR1(migration 20261211000000, 폴더마다 정렬 changed·manual 또는 null).
// 적용 전이면 그 칸 읽기가 400(42703)이라 뒤 칸부터 하나씩 빼고 다시 읽는다(readNoteFolders).
const FIELDS_BASE = 'id,parent_id,name,sort_order,created_at';
// NTP 노트 속성(migration 20261211080000): props_def(칸 세트)·table_view(표 설정). 적용 전이면 이 두 칸부터 빼고 다시 읽는다.
const FIELDS_TRIES = [FIELDS_BASE + ',color,note_sort,props_def,table_view', FIELDS_BASE + ',color,note_sort', FIELDS_BASE + ',color', FIELDS_BASE];
const missingColumn = error => /(^|\D)400(\D|$)|42703|color|note_sort|props_def|table_view/.test(`${error?.status || ''} ${error?.code || ''} ${error?.message || ''}`);
export async function readNoteFolders(rt = window.KPTURuntime) {
  try {
    let rows;
    for (let i = 0; ; i++) {
      try { rows = await rt.api(`/rest/v1/app_note_folders?workspace_id=eq.${ws(rt)}&select=${FIELDS_TRIES[i]}&order=sort_order.asc,created_at.asc&limit=2000`); break; }
      catch (error) { if (i === FIELDS_TRIES.length - 1 || !missingColumn(error)) throw error; } // 칸 이름 때문에 거절됐으면 칸을 하나 빼고 다시. 그 밖의 오류는 아래 처리 그대로.
    }
    return {ready: true, folders: Array.isArray(rows) ? rows : []};
  } catch (error) {
    // 표가 없거나(적용 전) 읽기가 실패해도 노트 목록은 그대로 보인다: 이름 폴더 읽기 전용(missing: 표 없음, 아니면 일시 실패).
    const text = `${error?.status || ''} ${error?.code || ''} ${error?.message || ''}`;
    return {ready: false, folders: [], missing: /404|PGRST205|42P01|app_note_folders/.test(text)};
  }
}
const one = rows => { if (!Array.isArray(rows) || rows.length !== 1) throw new Error('폴더를 저장하지 못했어요.'); return rows[0]; };
// id(선택): 지운 폴더 되돌리기에서 같은 id로 다시 만든다(노트의 metadata.folder_id가 그대로 이어짐).
export async function createNoteFolder({id, name, parent_id = null, sort_order = 0}, rt = window.KPTURuntime) {
  const body = {workspace_id: rt.context.read()?.workspace?.id, parent_id, name, sort_order, ...(id ? {id} : {})};
  return one(await rt.api('/rest/v1/app_note_folders?select=' + FIELDS_BASE, {method: 'POST', prefer: 'return=representation', body}));
}
export async function updateNoteFolder(id, changes, rt = window.KPTURuntime) {
  const body = {};
  for (const key of ['name', 'parent_id', 'sort_order']) if (Object.hasOwn(changes, key)) body[key] = changes[key];
  return one(await rt.api(`/rest/v1/app_note_folders?id=eq.${encodeURIComponent(id)}&workspace_id=eq.${ws(rt)}&select=${FIELDS_BASE}`, {method: 'PATCH', prefer: 'return=representation', body}));
}
// 지우면 DB 트리거가 아래 폴더를 한 단 위로 올린다. 노트는 부르는 쪽이 먼저 한 단 위로 옮긴다.
export async function deleteNoteFolder(id, rt = window.KPTURuntime) {
  const rows = await rt.api(`/rest/v1/app_note_folders?id=eq.${encodeURIComponent(id)}&workspace_id=eq.${ws(rt)}&select=id`, {method: 'DELETE', prefer: 'return=representation'});
  if (!Array.isArray(rows) || rows.length !== 1) throw new Error('폴더를 삭제하지 못했어요.');
}
// 폴더 색 고르기(1~8, null = 기본): 표 권한을 넓히지 않고 서버 함수(owner만)로만 쓴다. 적용 전이면 이 호출이 404/42883으로 실패해 부르는 쪽이 되돌리고 알린다.
export async function setNoteFolderColor(id, color, rt = window.KPTURuntime) {
  if (color !== null && !(Number.isInteger(color) && color >= 1 && color <= 8)) throw new Error('폴더 색을 확인하지 못했어요.');
  const result = await rt.api('/rest/v1/rpc/app_note_folder_set_color', {method: 'POST', body: {p_id: id, p_color: color}, singleFlight: false});
  if (!result || result.ok !== true) throw new Error('폴더 색을 저장하지 못했어요.');
  return color;
}
// NOR1 폴더마다 노트 정렬('changed'·'manual', null = 작업공간 설정 note_sort를 따름): 표 권한을 넓히지 않고 서버 함수(owner만)로만 쓴다.
// 적용 전이면 이 호출이 404/42883으로 실패해 부르는 쪽이 알린다(순서 값은 그대로 남는다).
export async function setNoteFolderSort(id, sort, rt = window.KPTURuntime) {
  if (sort !== null && sort !== 'changed' && sort !== 'manual') throw new Error('폴더 정렬을 확인하지 못했어요.');
  const result = await rt.api('/rest/v1/rpc/app_note_folder_set_sort', {method: 'POST', body: {p_id: id, p_sort: sort}, singleFlight: false});
  if (!result || result.ok !== true) throw new Error('폴더 정렬을 저장하지 못했어요.');
  return sort;
}
// NTP 노트 속성: 폴더 칸 세트(props_def, 배열 또는 null) — 표 권한을 넓히지 않고 서버 함수(owner만, 모양 검사)로만 쓴다.
// 적용 전이면 이 호출이 404/42883으로 실패해 부르는 쪽이 앞 칸 세트로 되돌리고 알린다.
export async function setNoteFolderProps(id, def, rt = window.KPTURuntime) {
  const result = await rt.api('/rest/v1/rpc/app_note_folder_set_props_def', {method: 'POST', body: {p_id: id, p_def: def}, singleFlight: false});
  if (!result || result.ok !== true) throw new Error('속성 칸을 저장하지 못했어요.');
  return result.props_def ?? null;
}
// NTP-표(요청 3640번 ③, 설계 docs/design/note-properties.md 3-1): 폴더마다 [목록] 표 설정(table_view — 보일 속성 칸 cols·정렬 sort). 같은 주인 판정 서버 함수 하나로만 쓴다.
export async function setNoteFolderTableView(id, view, rt = window.KPTURuntime) {
  const result = await rt.api('/rest/v1/rpc/app_note_folder_set_table_view', {method: 'POST', body: {p_id: id, p_view: view}, singleFlight: false});
  if (!result || result.ok !== true) throw new Error('표 설정을 저장하지 못했어요.');
  return result.table_view ?? null;
}
