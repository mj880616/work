// ORN1 조직 폴더 번호(요청 4251, 사용자 결정 12/12): 업무 자료 조직 폴더(자료실 폴더 중 담당조직과 짝인 것)와 노트 '조직 기록' 아래 조직 노트 이름 앞에
// 조직 관리 순서대로 '01. ○○' 번호를 붙이고, 순서를 바꾸거나 조직을 더하거나 지우거나 이름을 바꾸면 저절로 따라가게 하는 화면 쪽 한 곳.
// - 번호를 붙이는 일(이름 글자·폴더 순서·노트 제목)은 서버 함수 app_org_numbers_apply 한 곳이 한다(migration 20261212150000). 번호는 이름 글자로 저장되어
//   드라이브 실제 폴더 이름도 같은 글자가 된다(드라이브 맞추기 drive-follow.mjs → 서버 library-mirror.mjs가 앱 이름을 드라이브에 옮긴다).
// - 화면은 순서만 보낸다: 조직 관리 목록과 같은 순서(organization-order.js 정렬 + 보관한 조직은 맨 아래 가나다순 — org-order-edit.mjs splitExcluded).
//   서버는 자기 작업공간 조직인지만 확인하고, 목록에 없는 내 조직은 이름순으로 뒤에 붙인다.
// - 화면 버튼은 없다(AGENTS.md 4절): 조직 관리 화면이 조직 목록을 읽을 때·순서를 저장할 때 부른다. 첫 부름이 지금 순서로 한 번 붙이기(①)다.
// - 같은 순서·같은 이름 바꾸기 알림이면 이 탭에서 다시 부르지 않는다. 서버 함수가 아직 없으면(적용 전) 조용히 건너뛴다. 기기 저장 없음.
// 시험: tests/org-numbers.test.mjs, tests/app-e2e/org-numbers.spec.mjs, 서버 tests/auth-handoff/org-list-numbers-db.test.mjs
import {splitExcluded} from './org-order-edit.mjs';

export const ORG_NUMBERS_PATH = '/rest/v1/rpc/app_org_numbers_apply';

// 조직 관리 목록 순서의 조직 id. sort = organization-order.js sort(보이는 조직), hidden = 보관한 조직 이름(org_order.hidden).
export function orgNumberIds(orgs, {sort = list => list, hidden = []} = {}) {
  const list = (Array.isArray(orgs) ? orgs : []).filter(o => o && o.id);
  const {shown, excluded} = splitExcluded(list, {groups: [], hidden});
  const out = [];
  for (const o of [...sort(shown), ...excluded]) if (!out.includes(o.id)) out.push(o.id);
  return out;
}

// 화면을 보기만 해서는 쓰지 않는다: 읽은 조직 행의 번호(list_no)가 이미 이 순서와 같으면 부르지 않는다.
// all = 읽은 내 작업공간 조직 전부(휴지통 밖·쓰는 중), ids = orgNumberIds 순서. 서버와 같은 규칙: ids 순서 → 나머지는 이름(글자 차례)·id 순.
// 반환: 'absent'(번호 칸이 없는 서버 = 적용 전, 부르지 않음) | 'same'(이미 맞음) | 'stale'(다름 = 부름).
export function numbersState(all, ids) {
  const list = (Array.isArray(all) ? all : []).filter(o => o && o.id);
  if (!list.length) return 'same';
  if (!list.every(o => Object.prototype.hasOwnProperty.call(o, 'list_no'))) return 'absent';
  const byId = new Map(list.map(o => [o.id, o])), order = [];
  for (const id of ids || []) if (byId.has(id) && !order.includes(id)) order.push(id);
  const code = s => String(s ?? '');
  const rest = list.filter(o => !order.includes(o.id)).sort((a, b) => (code(a.name) < code(b.name) ? -1 : code(a.name) > code(b.name) ? 1 : String(a.id) < String(b.id) ? -1 : 1));
  const want = [...order, ...rest.map(o => o.id)];
  return want.every((id, i) => Number(byId.get(id).list_no) === i + 1) ? 'same' : 'stale';
}

// 같은 부탁인지 보는 열쇠(작업공간 + 순서 + 이름 바꾸기 알림).
export const orgNumbersKey = (workspace, ids, renamed = {}) =>
  JSON.stringify([String(workspace || ''), ids || [], Object.entries(renamed || {}).sort(([a], [b]) => a.localeCompare(b))]);

// 서버 함수가 아직 없음(적용 전) — 404·PGRST202·'Could not find the function'.
export const numbersMissing = error =>
  /(^|\D)404(\D|$)|PGRST202|could not find the function/i.test(`${error?.status || ''} ${error?.code || ''} ${error?.message || ''}`);

/**
 * 맞추기 하나. api(path, options) = 앱 api, askDrive(api) = 드라이브도 같게 부탁(drive-follow.mjs askDriveFollow).
 * sync({workspace, ids, renamed}) → 서버 답(숫자만) | null(건너뜀·없음·실패). 폴더 이름이 바뀌었으면 드라이브 맞추기를 부탁한다.
 */
export function createOrgNumbersSync({api, askDrive = () => {}} = {}) {
  let lastKey = null, running = null, queued = null;
  async function once({workspace, ids, renamed}) {
    const key = orgNumbersKey(workspace, ids, renamed);
    if (key === lastKey) return null;
    lastKey = key;
    let result = null;
    try {
      result = await api(ORG_NUMBERS_PATH, {method: 'POST', body: {p_workspace: workspace, p_orgs: ids, p_renamed: renamed && Object.keys(renamed).length ? renamed : null}, singleFlight: false});
    } catch (error) {
      if (!numbersMissing(error)) { lastKey = null; console.warn('org numbers failed', error?.name || 'Error'); }
      return null;
    }
    if (!result || typeof result !== 'object' || result.ok !== true) return null;
    if (Number(result.folders_renamed) > 0) { try { askDrive(api); } catch { /* 다음 드라이브 맞추기에서 서버가 다시 */ } }
    return result;
  }
  // 겹친 부탁은 마지막 것 하나만 이어서(도는 중에 순서가 또 바뀌면 끝난 뒤 새 순서로 한 번 더).
  function sync(request) {
    if (!api || !request?.workspace || !Array.isArray(request.ids)) return Promise.resolve(null);
    if (running) { queued = request; return running; }
    running = (async () => {
      let r = await once(request);
      while (queued) { const next = queued; queued = null; r = await once(next); }
      return r;
    })().finally(() => { running = null; });
    return running;
  }
  return {sync, reset: () => { lastKey = null; }};
}
