// TRASH-사업기록 ②(이슈 3636번): 사업 기록 한 줄(사업 기록 줄·진행 기록·진행상황) 삭제의 서버 길 하나.
// 사업 보고 2) 주요 사업 창(biz-detail-window.js — 사업 기록 줄 ⋯ [삭제])과 사업영역 상세(project-system-v3.js — 진행 기록·진행상황 ⋯ [삭제], 진행상황 창 [삭제])가 같이 쓴다.
// 조직 기록의 org-row-delete.js와 같은 틀: 새 삭제 길·권한을 만들지 않는다 — 기존 owner RLS REST DELETE 그대로(그 작업공간·그 사업영역 id를 함께 건다).
// 서버의 삭제 가로채기 트리거(20261212003000_project_record_trash_db)가 그 요청을 휴지통 표시로 바꾸므로 돌려받는 줄은 없고,
// 휴지통에 들어갔는지는 app_trash_list('project_record')로 확인한다. 서버가 아직 휴지통 종류를 모르면(DB 적용 전) '준비 중'을 알리고 지우기 요청을 보내지 않는다
// (그때 보내면 영구 삭제가 되므로). 되돌리기 알림이 있으므로 묻지 않고 바로 옮긴다(K1). 알림 글·화면 다시 그리기는 부르는 화면이 정한다. 브라우저 저장소 없음.
import {deleteToTrash} from './trash-actions.js';

const enc = encodeURIComponent;
export const PROJECT_RECORD_EVENT = 'kptu:project-records-changed';
// table: 'record'(사업 기록 줄, 작업공간으로 묶음) | 'progress'(진행 기록) | 'workstream'(진행상황) — 둘은 사업영역으로 묶음.
export const PROJECT_ROW_TABLE = Object.freeze({record: 'app_business_records', progress: 'app_project_progress_updates', workstream: 'app_project_workstreams'});
export function projectRowDeletePath(table, id, scopeId) {
  const name = PROJECT_ROW_TABLE[table];
  if (!name || !id || !scopeId) return '';
  return `/rest/v1/${name}?id=eq.${enc(id)}&${table === 'record' ? 'workspace_id' : 'project_id'}=eq.${enc(scopeId)}`;
}

// scopeId: 사업 기록 줄은 작업공간 id, 진행 기록·진행상황은 사업영역 id. afterChange(): 화면 다시 읽기(옮긴 뒤·되돌린 뒤). notify(text): 막혔을 때 한 줄.
// 반환은 deleteToTrash 그대로: status 'moved' | 'blocked' | 'unconfirmed' | 'failed'.
export function deleteProjectRecordToTrash({table = 'record', id, scopeId, rt = globalThis.window?.KPTURuntime, afterChange = async () => {}, notify = () => {}, closeBefore = () => {}, anchor} = {}) {
  const path = projectRowDeletePath(table, id, scopeId);
  if (!path) return Promise.resolve({status: 'failed', error: new Error('삭제할 줄을 찾지 못했어요.')});
  return deleteToTrash({kind: 'project_record', id, detail: {table}, rt, notify, closeBefore, anchor,
    ask: async () => true,
    remove: () => rt.api(path, {method: 'DELETE', prefer: 'return=minimal', singleFlight: false}),
    afterChange: async () => { await afterChange(); window.dispatchEvent(new CustomEvent(PROJECT_RECORD_EVENT, {detail: {table}})); }});
}
