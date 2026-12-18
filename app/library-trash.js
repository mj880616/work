// TRASH-자료실자료 ③(이슈 3636번, 설계 docs/design/library-document-trash.md 5절 ③): 업무 자료 휴지통. 저장한 글 휴지통(reading-trash.js)과 같은 틀 —
// 업무 자료 폴더 나무(나무가 없는 묶기·폰은 목록) 맨 아래 '휴지통 N'을 누르면 공용 휴지통 창(trash-sheet.js → trash-box.js → trash-row.js)을 연다.
// 지우기는 공용 바로 반영 길(trash-actions.js deleteManyToTrash): 누르면 줄이 바로 빠지고 '휴지통으로 옮겼어요 · 되돌리기', 서버는 뒤에서.
// 자료실 줄·고르기 막대·폰 밀기·Delete 키와 사업 보고의 자료·사진 [삭제]가 모두 이 길 하나다(묻지 않음, K1 — 되돌리기가 있다).
// 서버 길: 넣기 = document-actions 'delete-many'(서버가 deleted_at만 채움, Drive 원본은 그대로), 목록·되살리기 = app_trash_list/restore('document'),
// 영구 삭제 = document-actions 'purge'(trash-rpc.js — Drive 원본을 Drive 휴지통으로 보낸 뒤 자료 행을 지움). 기기 저장 없음.
import {createTrashSheet} from './trash-sheet.js';
import {DOCUMENT_TRASH_KIND, DOCUMENT_TRASH_KEY, otherDeleteText, restoredText} from './project-trash-model.mjs';
import {deleteManyToTrash} from './trash-actions.js';
import {notify} from './small-notice.js';

export const TRASH_CHUNK = 40; // 서버 한 번 한도(document-actions DOCUMENTS_MAX 50)보다 작게
const changed = () => { try { window.dispatchEvent(new CustomEvent('kptu:documents-changed', {detail: {project_id: null, meeting_id: null}})); } catch { /* 듣는 화면이 일을 막지 않는다 */ } };

let closed = () => {}; // 창을 닫았거나 창 없이 비웠을 때 — 부른 화면이 '휴지통 N'을 다시 읽는다
const sheet = createTrashSheet({kind: DOCUMENT_TRASH_KIND, key: DOCUMENT_TRASH_KEY, sheetAttr: 'data-library-trash-sheet', titleId: 'lutTitle', closeAttr: 'data-lut-close', cls: 'lut-sheet',
  unit: '자료', listLabel: '휴지통에 있는 업무 자료', restoredMsg: restoredText(DOCUMENT_TRASH_KIND), rowName: r => r.name, onRestored: () => changed(), onChanged: () => closed()});
export const setLibraryTrashClosed = fn => { closed = typeof fn === 'function' ? fn : () => {}; };
export const openLibraryTrash = ({trigger = null, rt = globalThis.window?.KPTURuntime} = {}) => sheet.open({trigger, rt});

// 자료 하나 또는 여럿을 휴지통으로. epoch: 누를 때의 로그인 번호 — 그사이 로그인이 바뀌었으면 공용 api가 요청을 보내지 않는다.
// isCurrent(): 보내기 직전마다 누른 사람·작업공간 그대로인지(화면이 준 확인) — 아니면 보내지 않는다.
// hide(ids)·show(ids): 줄을 화면에서 바로 빼고 / 서버가 거절하면 다시 보인다(주지 않으면 서버 확인 뒤 안내). 반환은 deleteManyToTrash 그대로.
export function trashDocuments(ids, {hide = null, show = null, afterChange = async () => {}, epoch = null, isCurrent = () => true, rt = globalThis.window?.KPTURuntime} = {}) {
  return deleteManyToTrash({kind: DOCUMENT_TRASH_KIND, ids, rt, hide, show, afterChange, notify: t => notify(t, {error: true, record: false}),
    movedText: n => (n > 1 ? `${n}개를 휴지통으로 옮겼어요.` : otherDeleteText(DOCUMENT_TRASH_KIND).moved),
    removeMany: async list => {
      for (let i = 0; i < list.length; i += TRASH_CHUNK) {
        if (!isCurrent()) throw new Error('session changed');
        const r = await rt.api('/functions/v1/document-actions', {method: 'POST', body: {action: 'delete-many', document_ids: list.slice(i, i + TRASH_CHUNK)},
          singleFlight: false, refreshSession: false, expectedSessionEpoch: epoch, timeoutMs: 60000});
        if (r?.ok !== true) throw new Error('not moved');
      }
    }});
}
