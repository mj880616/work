// TRASH-조직기록 ②(이슈 3636번): 조직 기록 휴지통 보기. 조직 관리 화면 ⋯ 맨 아래 '휴지통 N'(trash-standard 3-1 — 나무가 없는 화면은 ⋯ 맨 아래)을 누르면 여는 창.
// 지운 조직 기록·조직 메모·조직 타임라인(서버 휴지통 종류 org_record, 세 표 묶음)을 공용 휴지통 창(trash-sheet.js → trash-box.js → trash-row.js 줄 '마')으로 보인다:
// 줄 = '조직 · (메모·타임라인 항목이면 그 이름 ·) 제목·본문 앞부분' + 지운 날 + 그림 단추 ↶ 되살리기·휴지통X 영구 삭제, 꾹 눌러(Ctrl+클릭) 고르기 막대, 폰 왼쪽 밀기 칸.
// 머리 = '휴지통 N' + [휴지통 비우기](글자색만 경고색, 되돌릴 수 없다는 확인 한 번). PC 우클릭은 창 어디서나 [휴지통 비우기] 한 줄(C15 공용 data-ctx-trash).
// 담당조직이 휴지통에 있으면 그 줄의 되살리기는 잠기고 날짜 자리에 '담당조직을 먼저 되살려 주세요.'(서버도 TRASH_PARENT_IN_TRASH로 거절).
// 서버 길은 app_trash_list/restore/purge('org_record')뿐. 기기 저장 없음.
import {createTrashSheet, TRASH_SHEET_NAME} from './trash-sheet.js';
import {TRASH_TEXT, orgRecordWord} from './project-trash-model.mjs';
import {word} from './brand/brand.mjs'; // 사람마다 고친 이름(조직 기록 등)으로 보인다(APP-기록+이름바꾸기)

export const ORG_TRASH_KEY = 'org-record-trash';
export const ORG_TRASH_NAME = TRASH_SHEET_NAME;
// 줄 이름: 조직 · (메모·타임라인 항목이면 그 이름 ·) 제목 또는 본문 앞부분.
export const orgTrashRowName = r => [r.organization_name, r.org_table && r.org_table !== 'update' ? orgRecordWord(r.org_table) : '', r.name].filter(Boolean).join(' · ');

const sheet = createTrashSheet({kind: 'org_record', key: ORG_TRASH_KEY, sheetAttr: 'data-org-trash-sheet', titleId: 'ortTitle', closeAttr: 'data-ort-close', cls: 'ort-sheet',
  pickLayer: 'org-trash-pick', unit: '기록', listLabel: word('휴지통에 있는 조직 기록'), restoredMsg: '기록을 되살렸어요.', rowName: orgTrashRowName,
  restoreHint: r => (r.parent_in_trash ? TRASH_TEXT.PARENT_FIRST_ORG : ''), onRestored: () => window.dispatchEvent(new Event('kptu:org-records-changed'))});

// ⋯ 메뉴 줄 '휴지통 N'에 쓸 건수. 서버가 아직 이 종류를 모르면(DB 적용 전) null(줄 없음), 읽기 실패면 ''(건수 없이 줄만).
export const orgTrashCount = (rt = globalThis.window?.KPTURuntime) => sheet.count(rt);
// 목록을 먼저 읽고 창을 연다(열 때 한 번에 최종 모양 — 머리 건수·[휴지통 비우기]·줄이 나중에 끼어들지 않게).
export const openOrgRecordTrash = ({trigger = null, rt = globalThis.window?.KPTURuntime} = {}) => sheet.open({trigger, rt});
export const orgRecordTrashOpen = () => sheet.isOpen();
