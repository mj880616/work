// DRVFIX: 앱 폴더 id 저장(app_drive_settings)과 작업공간 잠금(app_drive_folder_locks)을 서버 키 REST로 읽고 쓰는 한 곳.
// resolveAppFolder(app-folders.mjs)의 store, 백업 실행 잠금(record-backup)이 쓴다. 칸 이름은 FOLDER_ID_COLUMN 목록만 받는다(부르는 쪽 글자 아님).
// 작업공간 id는 부르는 쪽이 서버에서 정한 것(로그인 확인·owner 하나)만 넘긴다. 화면이 보낸 id를 받지 않는다. 로그에는 코드만.
import { FOLDER_ID_COLUMN, isDriveId } from './app-folders.mjs';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LOCK_KEY = /^[a-z_]{1,24}(:[a-z_]{1,24})?$/;
const COLUMNS = new Set(Object.values(FOLDER_ID_COLUMN));

export function restFolderStore({ fetcher = fetch, url, key }) {
  if (typeof url !== 'string' || !url || typeof key !== 'string' || !key) throw new Error('folder_store_config');
  const headers = extra => ({ apikey: key, Authorization: `Bearer ${key}`, Accept: 'application/json', ...extra });
  const send = async (path, init) => {
    const res = await fetcher(`${url}/rest/v1/${path}`, { ...init, signal: AbortSignal.timeout(15000) });
    if (!res.ok) throw new Error('folder_store_http');
    const text = await res.text();
    return text ? JSON.parse(text) : null;
  };
  const check = (ws, column) => {
    if (!UUID.test(String(ws))) throw new Error('folder_store_workspace');
    if (column !== undefined && !COLUMNS.has(column)) throw new Error('folder_store_column');
  };
  return {
    async get(ws, column) {
      check(ws, column);
      const rows = await send(`app_drive_settings?workspace_id=eq.${ws}&select=${column}&limit=1`, { headers: headers() });
      if (!Array.isArray(rows)) throw new Error('folder_store_read');
      const v = rows[0]?.[column];
      return typeof v === 'string' && v ? v : null;
    },
    // 맨 위 앱 폴더 id(root_folder_id, 읽기만 — 이 파일은 그 칸을 쓰지 않는다). 없거나 모양이 틀리면 null.
    async root(ws) {
      check(ws);
      const rows = await send(`app_drive_settings?workspace_id=eq.${ws}&select=root_folder_id&limit=1`, { headers: headers() });
      const v = Array.isArray(rows) ? rows[0]?.root_folder_id : null;
      return isDriveId(v) ? v : null;
    },
    // 그 칸 하나만 고친다(행이 없으면 만든다). 다른 칸(root·library 등)은 보내지 않아 그대로.
    async save(ws, column, id) {
      check(ws, column);
      if (!isDriveId(id)) throw new Error('folder_store_id');
      await send('app_drive_settings?on_conflict=workspace_id', {
        method: 'POST', headers: headers({ 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' }),
        body: JSON.stringify({ workspace_id: ws, [column]: id, updated_at: new Date().toISOString() }),
      });
    },
    // 잠금표(uuid) 또는 null(다른 실행이 잡고 있음). 시간이 지나면 저절로 풀린다(DB 함수).
    async lock(ws, lockKey, seconds) {
      check(ws);
      if (!LOCK_KEY.test(lockKey)) throw new Error('folder_store_lock_key');
      const r = await send('rpc/app_drive_folder_lock_take', { method: 'POST', headers: headers({ 'Content-Type': 'application/json' }), body: JSON.stringify({ p_workspace: ws, p_key: lockKey, p_seconds: seconds }) });
      return typeof r === 'string' && UUID.test(r) ? r : null;
    },
    async unlock(ws, lockKey, ticket) {
      check(ws);
      if (!LOCK_KEY.test(lockKey) || !UUID.test(String(ticket))) return false;
      return (await send('rpc/app_drive_folder_lock_free', { method: 'POST', headers: headers({ 'Content-Type': 'application/json' }), body: JSON.stringify({ p_workspace: ws, p_key: lockKey, p_ticket: ticket }) })) === true;
    },
  };
}
