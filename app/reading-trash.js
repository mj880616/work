// TRASH-저장한글(이슈 3636번 4단계): 저장한 글 휴지통. 저장한 글 화면 폴더 나무 맨 아래 '휴지통 N'(trash-standard 3-1 — 나무가 있는 화면은 나무 맨 아래)을
// 누르면 공용 휴지통 창(trash-sheet.js → trash-box.js → trash-row.js 줄 '마')을 연다. 줄 = 제목(없으면 매체·주소) + 지운 날 + ↶ 되살리기·영구 삭제,
// 머리 = '휴지통 N' + [휴지통 비우기], PC 우클릭은 창·나무 줄 어디서나 [휴지통 비우기] 한 줄(C15 공용 data-ctx-trash).
// 휴지통에 드는 것은 직접 넣은 글뿐이다(서버 20261213100000 — 읽을 거리에서 저장한 글의 [삭제]는 저장 끄기, 5초 되돌리기).
// 지우기는 공용 바로 반영 길(trash-actions.js deleteToTrash·deleteManyToTrash — 누르면 줄이 바로 빠지고 서버는 뒤에서, 실패하면 되돌림·알림).
// 서버 길은 기존 owner RLS REST DELETE(서버 가로채기 트리거가 휴지통 표시로 바꿈)와 app_trash_list/restore/purge('reading')뿐. 기기 저장 없음.
import {createTrashSheet} from './trash-sheet.js';
import {READING_TRASH_KIND, restoredText} from './project-trash-model.mjs';
import {deleteToTrash, deleteManyToTrash} from './trash-actions.js';
import {notify} from './small-notice.js';

export const READING_TRASH_KEY = 'reading-trash';
export const READING_CHANGED = 'kptu:reading-changed';
const changed = () => { try { window.dispatchEvent(new CustomEvent(READING_CHANGED, {detail: {kind: 'trash'}})); } catch { /* 듣는 화면이 일을 막지 않는다 */ } };
const enc = encodeURIComponent;
const ws = rt => rt?.context?.read?.()?.workspace?.id || '';
const removePath = (id, rt) => `/rest/v1/app_reading_items?id=eq.${enc(id)}&workspace_id=eq.${enc(ws(rt))}`;

// 되살리기는 'kptu:reading-changed'(kind trash)로 알린다 — 저장한 글 화면·노트 '저장한 글' 칸이 다시 읽는다. 지우기는 부른 화면이 afterChange로 다시 읽는다.
let countNow = null; // 나무 줄 '휴지통 N' 건수(서버 답, 화면 메모리만). null = 서버가 이 종류를 모름(줄 없음), '' = 못 읽음(건수 없이 줄만).
const listeners = new Set();
export const readingTrashCount = () => countNow;
export const onReadingTrashCount = fn => { listeners.add(fn); return () => listeners.delete(fn); };
const setCount = n => { if (n === countNow) return; countNow = n; for (const fn of listeners) { try { fn(n); } catch { /* 다른 화면이 일을 막지 않는다 */ } } };
export async function loadReadingTrashCount(rt = globalThis.window?.KPTURuntime) { setCount(await sheet.count(rt)); return countNow; }

const sheet = createTrashSheet({kind: READING_TRASH_KIND, key: READING_TRASH_KEY, sheetAttr: 'data-reading-trash-sheet', titleId: 'rdtTitle', closeAttr: 'data-rdt-close', cls: 'rdt-sheet',
  unit: '글', listLabel: '휴지통에 있는 저장한 글', restoredMsg: restoredText(READING_TRASH_KIND), rowName: r => r.name,
  onRestored: () => changed(), onChanged: () => { void loadReadingTrashCount(); }});
export const openReadingTrash = ({trigger = null, rt = globalThis.window?.KPTURuntime} = {}) => sheet.open({trigger, rt});
export const readingTrashOpen = () => sheet.isOpen();

// 한 줄 [삭제]: 묻지 않고 휴지통으로(K1 — 되돌리기 알림이 있다). hide()·show(): 그 줄을 화면에서 바로 빼고 / 서버가 거절하면 다시 보인다.
export function trashReadingRow(id, {hide, show, afterChange = async () => {}, anchor, rt = globalThis.window?.KPTURuntime} = {}) {
  return deleteToTrash({kind: READING_TRASH_KIND, id, rt, anchor, hide, show, ask: async () => true, notify: t => notify(t, {error: true, record: false}),
    remove: () => rt.api(removePath(id, rt), {method: 'DELETE', prefer: 'return=minimal', singleFlight: false}),
    afterChange: async () => { await afterChange(); await loadReadingTrashCount(rt); }});
}
// 고른 줄 [삭제]: 한 번에 휴지통으로, 알림 하나 'n개를 휴지통으로 옮겼어요 · 되돌리기'(누르면 모두 되살림).
export function trashReadingRows(ids, {hide, show, afterChange = async () => {}, rt = globalThis.window?.KPTURuntime} = {}) {
  return deleteManyToTrash({kind: READING_TRASH_KIND, ids, rt, hide, show, notify: t => notify(t, {error: true, record: false}),
    movedText: n => `${n}개를 휴지통으로 옮겼어요.`,
    remove: id => rt.api(removePath(id, rt), {method: 'DELETE', prefer: 'return=minimal', singleFlight: false}),
    afterChange: async () => { await afterChange(); await loadReadingTrashCount(rt); }});
}
