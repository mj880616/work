// TRASH-조직기록 ②(이슈 3636번): 조직 기록 휴지통 보기. 조직 관리 화면 ⋯ 아래쪽('쓰는 법' 바로 위) '휴지통 N'(trash-standard 3-1 — 나무가 없는 화면은 ⋯ 맨 아래)을 누르면 여는 창.
// 지운 조직 기록·조직 메모·조직 타임라인(서버 휴지통 종류 org_record, 세 표 묶음)을 노트 휴지통과 같은 공용 부품(trash-box.js → trash-row.js 줄 '마')으로 보인다:
// 줄 = '조직 · (메모·타임라인 항목이면 그 이름 ·) 제목·본문 앞부분' + 지운 날 + 그림 단추 ↶ 되살리기·휴지통X 영구 삭제, 꾹 눌러(Ctrl+클릭) 고르기 막대, 폰 왼쪽 밀기 칸.
// 머리 = '휴지통 N' + [휴지통 비우기](글자색만 경고색, 되돌릴 수 없다는 확인 한 번). PC 우클릭은 창 어디서나 [휴지통 비우기] 한 줄(C15 공용 data-ctx-trash).
// 담당조직이 휴지통에 있으면 그 줄의 되살리기는 잠기고 날짜 자리에 '담당조직을 먼저 되살려 주세요.'(서버도 TRASH_PARENT_IN_TRASH로 거절).
// 창 모양은 [파일] 휴지통과 같은 아래 창(folder-dest-sheet.css .fx-dest). 서버 길은 app_trash_list/restore/purge('org_record')뿐. 기기 저장 없음.
import {createTrashBox} from './trash-box.js';
import {readTrashKind} from './trash-rpc.js';
import {TRASH_STATE, TRASH_TEXT, orgRecordWord} from './project-trash-model.mjs';
import {partStyles} from './part-styles.js';
import {word} from './brand/brand.mjs'; // 사람마다 고친 이름(조직 기록 등)으로 보인다(APP-기록+이름바꾸기)
await partStyles('folder-dest-sheet');

export const ORG_TRASH_KEY = 'org-record-trash';
export const ORG_TRASH_NAME = '휴지통';
// 줄 이름: 조직 · (메모·타임라인 항목이면 그 이름 ·) 제목 또는 본문 앞부분.
export const orgTrashRowName = r => [r.organization_name, r.org_table && r.org_table !== 'update' ? orgRecordWord(r.org_table) : '', r.name].filter(Boolean).join(' · ');

// ⋯ 메뉴 줄 '휴지통 N'에 쓸 건수. 서버가 아직 이 종류를 모르면(DB 적용 전) null(줄 없음), 읽기 실패면 ''(건수 없이 줄만).
export async function orgTrashCount(rt = globalThis.window?.KPTURuntime) {
  const r = await readTrashKind('org_record', rt);
  return r.state === TRASH_STATE.READY ? r.rows.length : r.state === TRASH_STATE.MISSING ? null : '';
}

let sheet = null, tb = null, layer = null, anchor = null, rtNow = null;
function ensure(rt) {
  if (sheet?.isConnected) return;
  sheet = document.createElement('dialog');
  sheet.className = 'fx-dest fd-sheet fx-trash ort-sheet';
  sheet.setAttribute('data-org-trash-sheet', '');
  sheet.setAttribute('aria-labelledby', 'ortTitle');
  sheet.setAttribute('role', 'dialog'); // 창 안에서 여는 공용 줄 메뉴(C15 우클릭)가 이 창 안에 붙게(row-menu.js는 [role="dialog"] 안에 붙인다 — 모달 창 밖은 누를 수 없음)
  document.body.append(sheet);
  tb = createTrashBox({box: sheet, kind: 'org_record', unit: '기록', listLabel: word('휴지통에 있는 조직 기록'), restoredMsg: '기록을 되살렸어요.', emptyKey: ORG_TRASH_KEY,
    layer: 'org-trash-pick', rt: rtNow || rt, rowName: orgTrashRowName, restoreHint: r => (r.parent_in_trash ? TRASH_TEXT.PARENT_FIRST_ORG : ''),
    onChange: () => paint(), onRestored: () => window.dispatchEvent(new Event('kptu:org-records-changed'))});
  sheet.addEventListener('cancel', e => { e.preventDefault(); close(); });
  sheet.addEventListener('pointerdown', e => {
    if (e.target !== sheet) return;
    const r = sheet.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) { e.preventDefault(); close(); }
  });
  sheet.addEventListener('click', e => { if (e.target.closest?.('[data-ort-close]')) close(); });
}
// 한 번에 최종 모양: 목록을 읽기 전에는 자리만(기다림 줄), 읽은 뒤 머리 건수·[휴지통 비우기]·줄을 한 번에 그린다.
function paint() {
  if (!sheet?.open) return;
  tb.prunePick();
  const n = tb.count(), rows = tb.rows();
  const empty = rows && rows.length && !tb.picking() ? tb.emptyBtnHtml('fx-ptr-btn fx-ptr-empty') : '';
  const ctxN = n === null ? '' : ` data-ctx-trash-n="${n}"`;
  sheet.innerHTML = `<div class="fx-dest-h" data-ctx-trash="${ORG_TRASH_KEY}"${ctxN}><span id="ortTitle">${ORG_TRASH_NAME}${n === null ? '' : ` <span class="nxt-n">${n}</span>`}</span>${empty}`
    + '<button type="button" class="icon-btn" data-ort-close aria-label="닫기">×</button></div>'
    + `<div class="fx-dest-tree fx-trash-list" data-ctx-trash="${ORG_TRASH_KEY}"${ctxN}>${tb.listHtml()}</div>`;
}
// 목록을 먼저 읽고 창을 연다(열 때 한 번에 최종 모양 — 머리 건수·[휴지통 비우기]·줄이 나중에 끼어들지 않게).
export async function openOrgRecordTrash({trigger = null, rt = globalThis.window?.KPTURuntime} = {}) {
  rtNow = rt;
  ensure(rt);
  if (sheet.open) return;
  anchor = trigger;
  tb.reset();
  await tb.load();
  if (sheet.open) return;
  try { sheet.showModal(); } catch { sheet.setAttribute('open', ''); }
  paint();
  layer ||= window.KPTURouter?.layer?.open('org-record-trash', {reopen: () => paint(), close: () => { layer = null; close({fromBack: true}); return true; }}) || null;
  sheet.querySelector('[data-ort-close]')?.focus({preventScroll: true});
}
export const orgRecordTrashOpen = () => !!sheet?.open;
function close({fromBack = false} = {}) {
  if (!sheet?.open) return;
  tb.reset();
  try { sheet.close(); } catch { sheet.removeAttribute('open'); }
  sheet.innerHTML = '';
  const l = layer; layer = null;
  if (!fromBack) l?.close?.();
  if (anchor?.isConnected) anchor.focus?.({preventScroll: true});
}
