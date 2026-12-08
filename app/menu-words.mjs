// 메뉴 항목 글자와 메뉴 모양 규칙 한 곳(V91-MU1, 2026-12-08 사용자 결정 "모두 ㅇ" — 조사·제안 docs/qa/menu-audit-20261208.md).
// 같은 일을 화면마다 다른 말로 부르던 것(이름 수정·이름 고치기·받기·휴지통·…에서 빼기·노트로 만들기 등)을 이 글자 하나로 맞춘다.
// 화면 파일은 메뉴 항목 글자를 여기서 읽는다. 기준표: docs/design/ui-words.md '메뉴 항목 말(MU1)' · 규칙: docs/design/standard-interactions.md 19절(MN).
// DOM 없이 읽히는 순수 모듈(시험이 그대로 읽는다).

export const MENU_WORDS = Object.freeze({
  open: '열기',
  openBig: '크게 보기',
  openDrive: 'Drive에서 열기', // '드라이브에서 열기'·'Drive 원본 열기' 아님(라-15)
  download: '내려받기', // 파일을 기기로 — 업로드와 짝. AI 요약 [받기]는 다른 뜻이라 그대로(라-2)
  downloadMany: '여러 개 내려받기',
  rename: '이름 바꾸기', // 이름 수정·이름 고치기·이름 아님(라-1)
  remove: '빼기', // 원본은 두고 목록·보고·칸에서만 뺀다. 어디서 빼는지는 메뉴 머리·안내에(라-4)
  delete: '삭제', // 휴지통으로 가는 것도 [삭제](라-3)
  deleteForever: '영구 삭제', // 휴지통 안에서만(바로 삭제 아님)
  newFolder: '새 폴더', // 새 하위 폴더·안에 새 폴더·맨 위에 새 폴더 아님 — 자리는 누른 곳이 정한다(라-6)
  moveToFolder: '폴더로 옮기기…', // 옮기기·옮기기…·폴더로 옮기기 ›·폴더로 아님 — 늘 '옮길 곳' 창 하나(라-7)
  color: '색 선택…',
  toNote: '노트로', // 노트로 만들기·노트로 보내기·노트로 옮기기 아님(라-8)
  toDay: '하루 기록으로', // 하루 기록으로 보내기·하루 기록에 넣기 아님(라-8)
  link: '연결하기', // 기록을 다른 기록에 이어 붙임(라-9)
  unlink: '연결 해제', // 이어 붙인 것을 뗌(연결 빼기 아님)
  disconnect: '연결 끊기', // 바깥 서비스 계정 연결을 끊음
  sortModified: '수정한 날', // 정렬: 수정일·수정한 날 순 아님(라-12)
  select: '선택', // 고르기 갈래(라-14, ui-words '고르기' 행)
  selectAll: '모두 선택',
  barSelectAll: '전체 선택', // 고르기 막대의 켜고 끄는 칸만
  selectEnd: '선택 끝내기', // 선택 풀기·선택 해제 아님
});

// 메뉴 모양 규칙(standard-interactions.md 19절):
// MN1 한 메뉴는 구분선 빼고 8줄 안쪽 · MN2 같은 갈래가 3줄 이상이면 '…' 하위 창 하나 · MN3 항목 1개짜리 ⋯는 두지 않고 바깥 단추로 · MN4 하위 창을 여는 항목 표시는 늘 '…'.
export const MENU_RULES = Object.freeze({maxItems: 8, groupMin: 3, minItems: 2, more: '…'});
const OLD_MORE = /\s*[\u203A\u25B8>]\s*$/; // 옛 하위 창 표시(꺾쇠·세모·>)

// MN4: 하위 창(작은 메뉴·고르기 창)을 여는 항목의 보이는 글자. 끝의 옛 표시(꺾쇠·세모)는 떼고 '…' 하나만 붙인다.
export function subLabel(label) {
  const s = String(label ?? '').replace(OLD_MORE, '').replace(/\s*(?:…|\.\.\.)$/, '');
  return s ? s + MENU_RULES.more : s;
}

// 항목 표 [{label|text, sep?, popup?}] 하나가 규칙을 어기는 곳을 돌려준다(시험·개발 확인용). 구분선만 있는 항목({sep:true}이고 글자 없음)은 세지 않는다.
// opts.group: 항목 → 갈래 이름(같은 갈래 3줄 이상이면 MN2), opts.single: 항목 1개가 정상인 곳(우클릭만 있고 ⋯ 그림이 없는 줄 — 다-3)
export function menuRuleIssues(items, {group = null, single = false} = {}) {
  const list = (items || []).filter(Boolean).filter(it => String(it.label ?? it.text ?? '').trim());
  const out = [];
  if (list.length > MENU_RULES.maxItems) out.push(`MN1: ${list.length}줄(8줄 안쪽)`);
  if (!single && list.length > 0 && list.length < MENU_RULES.minItems) out.push('MN3: 항목 1개짜리 메뉴 — 바깥 단추로');
  if (group) {
    const n = new Map();
    for (const it of list) { const g = group(it); if (g) n.set(g, (n.get(g) || 0) + 1); }
    for (const [g, c] of n) if (c >= MENU_RULES.groupMin) out.push(`MN2: '${g}' 갈래 ${c}줄 — '…' 하위 창 하나로`);
  }
  for (const it of list) {
    const t = String(it.label ?? it.text ?? '');
    if (OLD_MORE.test(t)) out.push(`MN4: '${t}' — 하위 창 표시는 '…'`);
    else if (it.popup && !t.endsWith(MENU_RULES.more)) out.push(`MN4: '${t}' — 하위 창을 여는 항목은 '…'로 끝남`);
  }
  return out;
}
