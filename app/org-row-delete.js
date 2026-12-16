// ORG-뺀줄지난줄메뉴 + TRASH-조직기록 ②(이슈 3636번): 조직 한 줄(기록·메모·타임라인) 삭제의 서버 길 하나.
// 조직 창(workplace-detail.js — 기록 ⋯ [삭제]·메모 [삭제]·타임라인 [삭제])과 조직보고 창(record-window-view.js 줄 ⋯ [기록 삭제])이 이 함수를 같이 쓴다.
// 새 삭제 길·권한을 만들지 않는다: 기존 owner RLS REST DELETE 그대로(그 조직 id를 함께 건다). 서버의 삭제 가로채기 트리거
// (20261208200000_org_record_trash_db)가 그 요청을 휴지통 표시로 바꾸므로 돌려받는 줄은 없고, 휴지통에 들어갔는지는 app_trash_list('org_record')로 확인한다.
// 서버가 아직 휴지통 종류를 모르면(DB 적용 전) '준비 중'을 알리고 지우기 요청을 보내지 않는다(그때 보내면 영구 삭제가 되므로).
// 되돌리기 알림이 있으므로 묻지 않고 바로 옮긴다(K1: 되돌리기가 있으면 확인 없음). 알림 글·화면 다시 그리기는 부르는 화면이 정한다. 브라우저 저장소 없음.
import {deleteToTrash} from './trash-actions.js';

const enc = encodeURIComponent;
export const ORG_ROW_TABLE = Object.freeze({update: 'app_suborganization_updates', memo: 'app_suborganization_status_items', timeline: 'app_suborganization_timeline'});
export const orgRowDeletePath = (table, id, orgId) => `/rest/v1/${table}?id=eq.${enc(id)}&organization_id=eq.${enc(orgId)}`;

// kind: 'update' | 'memo' | 'timeline'. afterChange(): 화면 다시 읽기(옮긴 뒤·되돌린 뒤). notify(text): 막혔을 때 한 줄.
// 반환은 deleteToTrash 그대로: status 'moved' | 'blocked' | 'unconfirmed' | 'failed'.
// hide·show(요청 3885): 주면 줄을 곧바로 빼고 서버 일은 뒤에서(trash-actions.js deleteToTrash 바로 반영 길).
export function deleteOrgRowToTrash({kind = 'update', id, orgId, rt = globalThis.window?.KPTURuntime, afterChange = async () => {}, notify = () => {}, closeBefore = () => {}, hide = null, show = null, anchor} = {}) {
  const table = ORG_ROW_TABLE[kind];
  if (!table || !id || !orgId) return Promise.resolve({status: 'failed', error: new Error('삭제할 줄을 찾지 못했어요.')});
  return deleteToTrash({kind: 'org_record', id, detail: {table: kind}, rt, notify, closeBefore, hide, show, anchor,
    ask: async () => true,
    remove: () => rt.api(orgRowDeletePath(table, id, orgId), {method: 'DELETE', prefer: 'return=minimal', singleFlight: false}),
    afterChange: async () => { await afterChange(); window.dispatchEvent(new Event('kptu:org-records-changed')); }});
}
