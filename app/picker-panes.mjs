// V91-MD1 ② 매체 고르기 C안(사용자 선택: 두 칸 목록 — 왼쪽 묶음·오른쪽 매체, 이름 앞 로고, 없으면 첫 글자 네모).
// 공용 고르기 창(library-move-picker.js)의 두 칸 보기(panes 옵션)가 쓰는 순수 계산. DOM·네트워크 없음.
// 줄 규칙: 깊이 0 = 왼쪽 줄(묶음·묶음 줄), 깊이 1 = 바로 앞 깊이 0 줄 아래 매체(오른쪽). 줄 id·이름은 부른 쪽(now-model.mjs pickRows)이 정한 그대로.

// 줄 → {left: 깊이 0 줄(매체 수 count 붙임), kids: 묶음 id → 그 아래 매체 줄}. 매체가 없는 깊이 0 줄(전체 글 등)은 kids에 없다.
export function splitPanes(rows = []) {
  const left = [], kids = new Map();
  let cur = null;
  for (const r of rows || []) {
    if (!r || typeof r.id !== 'string') continue;
    if ((r.depth || 0) === 0) { cur = r; left.push(r); continue; }
    if (!cur) continue;
    if (!kids.has(cur.id)) kids.set(cur.id, []);
    kids.get(cur.id).push(r);
  }
  return {left: left.map(r => ({...r, count: kids.get(r.id)?.length || 0})), kids};
}

// 지금 오른쪽에 열 묶음 id. 사람이 왼쪽에서 누른 칸(want) → 고른 값(pick)이 묶음 자신이거나 그 아래 매체인 칸 → 매체가 있는 첫 묶음. 없으면 ''.
export function paneOpen({left, kids}, {pick = '', want = ''} = {}) {
  if (want && kids.has(want)) return want;
  for (const [id, list] of kids) if (id === pick || list.some(r => r.id === pick)) return id;
  return left.find(r => kids.has(r.id))?.id || '';
}

// 이름 앞 로고 자리의 첫 글자 네모 글자: 이름의 첫 글자·숫자(영문은 대문자), 기호·공백은 건너뛰고 없으면 '·'.
export function markOf(name) {
  const ch = [...String(name ?? '').trim()].find(c => /[\p{L}\p{N}]/u.test(c));
  return ch ? ch.toUpperCase() : '·';
}
