// TRASH-공용휴지통창(이슈 3636번): 앱 서버 휴지통 한 종류를 아래 창으로 여는 공용 부품. 조직 기록 휴지통(org-record-trash.js)에서 옮겨 왔고
// 저장한 글 휴지통(reading-trash.js)이 같은 부품을 쓴다. 화면마다 휴지통 창을 따로 만들지 않는다.
// 줄·머리·되살리기·영구 삭제·[휴지통 비우기]·고르기 막대·폰 밀기·PC 우클릭 [휴지통 비우기](C15 공용 data-ctx-trash)는 공용 trash-box.js가 맡고,
// 이 부품은 창(열기·닫기·뒤로가기 한 칸·한 번에 최종 모양 그리기)만 맡는다. 창 모양은 [파일] 휴지통과 같은 아래 창(folder-dest-sheet.css .fx-dest).
// 서버 길은 app_trash_list/restore/purge(종류 kind)뿐. 기기 저장 없음.
import {createTrashBox} from './trash-box.js';
import {readTrashKind} from './trash-rpc.js';
import {TRASH_STATE} from './project-trash-model.mjs';
import {partStyles} from './part-styles.js';
await partStyles('folder-dest-sheet');

export const TRASH_SHEET_NAME = '휴지통';

// ⋯ 메뉴 줄·나무 줄 '휴지통 N'에 쓸 건수. 서버가 아직 이 종류를 모르면(DB 적용 전) null(줄 없음), 읽기 실패면 ''(건수 없이 줄만).
export async function trashKindCount(kind, rt = globalThis.window?.KPTURuntime) {
  const r = await readTrashKind(kind, rt);
  return r.state === TRASH_STATE.READY ? r.rows.length : r.state === TRASH_STATE.MISSING ? null : '';
}

// kind: 서버 휴지통 종류. key: C15 우클릭 이름·뒤로가기 칸 이름. sheetAttr: 창 표시 속성(시험이 찾음). titleId: 머리 글 id. closeAttr: 닫기 단추 속성.
// cls: 창에 더할 이름. pickLayer: 고르기 막대의 뒤로가기 칸 이름. unit·listLabel·restoredMsg·rowName·restoreHint: trash-box.js에 그대로. onRestored(ids): 되살린 줄이 원래 화면에 돌아가게. onChanged(): 창을 닫았다(그 사이 건수가 바뀌었을 수 있음 — 부른 화면의 '휴지통 N'을 다시 읽음).
export function createTrashSheet({kind, key, sheetAttr, titleId, closeAttr, cls = '', pickLayer = `${key}-pick`, unit, listLabel, restoredMsg, rowName, restoreHint = () => '', onRestored = () => {}, onChanged = () => {}}) {
  let sheet = null, tb = null, layer = null, anchor = null, rtNow = null;
  const closeSel = `[${closeAttr}]`;
  function ensure(rt) {
    if (sheet?.isConnected) return;
    sheet = document.createElement('dialog');
    sheet.className = `fx-dest fd-sheet fx-trash ${cls}`.trim();
    sheet.setAttribute(sheetAttr, '');
    sheet.setAttribute('aria-labelledby', titleId);
    sheet.setAttribute('role', 'dialog'); // 창 안에서 여는 공용 줄 메뉴(C15 우클릭)가 이 창 안에 붙게(row-menu.js는 [role="dialog"] 안에 붙인다 — 모달 창 밖은 누를 수 없음)
    document.body.append(sheet);
    tb = createTrashBox({box: sheet, kind, unit, listLabel, restoredMsg, emptyKey: key, layer: pickLayer, rt: rtNow || rt, rowName, restoreHint,
      onChange: () => { if (sheet?.open) paint(); else if (!tb?.isBusy?.()) onChanged(); }, onRestored});
    sheet.addEventListener('cancel', e => { e.preventDefault(); close(); });
    sheet.addEventListener('pointerdown', e => {
      if (e.target !== sheet) return;
      const r = sheet.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) { e.preventDefault(); close(); }
    });
    sheet.addEventListener('click', e => { if (e.target.closest?.(closeSel)) close(); });
  }
  // C15 우클릭 [휴지통 비우기]는 창을 한 번도 열지 않았어도(부른 화면의 '휴지통' 줄에서) 같은 길이어야 한다: 아직 창(상자)이 없으면 만들고
  // 같은 요청을 다시 보내 공용 상자(trash-box.js)가 받게 한다. 창을 닫은 채 비웠으면 부른 화면의 '휴지통 N'을 다시 읽는다(onChanged).
  document.addEventListener('kptu:trash-empty', e => {
    if (e.detail?.key !== key || sheet?.isConnected) return;
    ensure(rtNow || globalThis.window?.KPTURuntime);
    document.dispatchEvent(new CustomEvent('kptu:trash-empty', {detail: e.detail}));
  });
  // 한 번에 최종 모양: 목록을 읽기 전에는 자리만(기다림 줄), 읽은 뒤 머리 건수·[휴지통 비우기]·줄을 한 번에 그린다.
  function paint() {
    if (!sheet?.open) return;
    tb.prunePick();
    const n = tb.count();
    const empty = tb.headActHtml('fx-ptr-btn');
    const ctxN = n === null ? '' : ` data-ctx-trash-n="${n}"`;
    sheet.innerHTML = `<div class="fx-dest-h" data-ctx-trash="${key}"${ctxN}><span id="${titleId}">${TRASH_SHEET_NAME}${n === null ? '' : ` <span class="nxt-n">${n}</span>`}</span>${empty}`
      + `<button type="button" class="icon-btn" ${closeAttr} aria-label="닫기">×</button></div>`
      + `<div class="fx-dest-tree fx-trash-list" data-ctx-trash="${key}"${ctxN}>${tb.listHtml()}</div>`;
  }
  // 목록을 먼저 읽고 창을 연다(열 때 한 번에 최종 모양 — 머리 건수·[휴지통 비우기]·줄이 나중에 끼어들지 않게).
  async function open({trigger = null, rt = globalThis.window?.KPTURuntime} = {}) {
    rtNow = rt;
    ensure(rt);
    if (sheet.open) return;
    anchor = trigger;
    tb.reset();
    await tb.load();
    if (sheet.open) return;
    try { sheet.showModal(); } catch { sheet.setAttribute('open', ''); }
    paint();
    layer ||= window.KPTURouter?.layer?.open(key, {reopen: () => paint(), close: () => { layer = null; close({fromBack: true}); return true; }}) || null;
    sheet.querySelector(closeSel)?.focus({preventScroll: true});
  }
  function close({fromBack = false} = {}) {
    if (!sheet?.open) return;
    tb.reset();
    try { sheet.close(); } catch { sheet.removeAttribute('open'); }
    sheet.innerHTML = '';
    const l = layer; layer = null;
    if (!fromBack) l?.close?.();
    if (anchor?.isConnected) anchor.focus?.({preventScroll: true});
    onChanged();
  }
  return {open, isOpen: () => !!sheet?.open, count: rt => trashKindCount(kind, rt)};
}
