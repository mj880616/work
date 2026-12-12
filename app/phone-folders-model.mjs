// PHOTO-폴더스위치 ②·③(요청함 10/31 11:04): 사진 [폴더]의 폰 폴더 스위치·폴더 관리 규칙(화면 없이 시험).
// - 폰 폴더 = 안드로이드 사진첩 relative_path('DCIM/Camera/'). 빈 폴더는 폰에 없다(사진이 들어가야 생긴다).
// - 스위치: 끈 폴더 목록 view_prefs.phone_folders_off(서버 저장, 기기 저장 없음). 끈 폴더 바로 안 사진은 [사진]·[달력]·앨범·★ 어디에도 안 보인다
//   (앱 0.4.1이 목록 읽기에서 뺀다). 하위 폴더는 따로 켜고 끈다(원드라이브 전체 보기와 같음).
// - 바꾸기(앱 PhoneMediaRules.folderOp와 같은 규칙): 옮길 곳은 DCIM/·Pictures/ 아래만, 이름 1~60자('/'·'\'·제어문자·앞 '.' 없음).
export const PHONE_OFF_MAX = 80;
export const PHONE_TOPS = Object.freeze(['DCIM/', 'Pictures/']);
export const PHONE_NAME_MAX = 60;
const CC = /[\p{Cc}]/u;

// 서버 값 → 끈 폴더 Set(모양이 틀린 칸은 버림).
export function parsePhoneOff(value) {
  return new Set(Array.isArray(value) ? value.filter(v => typeof v === 'string' && v.length <= 255 && !CC.test(v)).slice(0, PHONE_OFF_MAX) : []);
}
// Set → 서버 값(정렬, 80개까지). 넘치면 null(저장하지 않고 알림).
export function phoneOffValue(set) {
  const list = [...set].filter(v => typeof v === 'string' && v.length <= 255 && !CC.test(v)).sort();
  return list.length <= PHONE_OFF_MAX ? list : null;
}
export const under = (path, folder) => path === folder || path.startsWith(folder);
// 이름 바꾸기·폴더 옮기기 뒤: from(과 그 아래)을 to(와 그 아래)로. 지우기 뒤: to = null이면 뺀다.
export function remapPhoneOff(set, from, to) {
  const out = new Set();
  for (const p of set) {
    if (!under(p, from)) out.add(p);
    else if (to) out.add(to + p.slice(from.length));
  }
  return out;
}
export function cleanPhoneName(v) {
  const s = String(v ?? '').trim();
  return s.length >= 1 && s.length <= PHONE_NAME_MAX && !s.startsWith('.') && !/[/\\]/.test(s) && !CC.test(s) ? s : '';
}
export const phoneParent = path => { const s = path.slice(0, -1); const i = s.lastIndexOf('/'); return i < 0 ? '' : s.slice(0, i + 1); };
export const phoneLeaf = path => path.slice(0, -1).split('/').pop() || '';
// 옮길 곳이 될 수 있는 경로('DCIM/' 'Pictures/…/').
export function isPhoneTarget(path) {
  if (typeof path !== 'string' || path.length > 255 || !path.endsWith('/') || !PHONE_TOPS.some(t => path.startsWith(t))) return false;
  return path.slice(0, -1).split('/').slice(1).every(p => p !== '' && cleanPhoneName(p) === p);
}
// 이름 바꾸기·옮기기·지우기를 할 수 있는 폴더(DCIM·Pictures 자체는 안 됨, 그 아래만).
export const isPhoneMovable = path => isPhoneTarget(path) && !PHONE_TOPS.includes(path);
// 지우기(폰 휴지통)는 어느 폴더든(사진첩 맨 위·DCIM·Pictures 자체는 안 됨).
export const isPhoneTrashable = path => typeof path === 'string' && path.endsWith('/') && path.length <= 255 && !PHONE_TOPS.includes(path) && !CC.test(path);
// 새 폴더 경로: 부모가 옮길 곳이 될 수 있으면 그 아래, 아니면 Pictures/ 아래.
export function newPhonePath(parent, name) {
  const n = cleanPhoneName(name); if (!n) return '';
  const base = isPhoneTarget(parent) ? parent : 'Pictures/';
  const p = base + n + '/';
  return isPhoneTarget(p) ? p : '';
}
export const renamedPhonePath = (from, name) => { const n = cleanPhoneName(name); const p = n ? phoneParent(from) + n + '/' : ''; return isPhoneTarget(p) ? p : ''; };
export const movedPhonePath = (from, into) => { const p = into + phoneLeaf(from) + '/'; return isPhoneTarget(p) ? p : ''; };
// 고르는 창 줄: 폴더 목록(+ DCIM·Pictures 맨 위). kind 'folder'면 자기·자기 아래·지금 부모를 막는다, 'photos'면 지금 보는 폴더를 막는다.
export function phonePickRows(folders, {moving = null, here = null} = {}) {
  const paths = new Set(PHONE_TOPS);
  // 경로 중간 폴더(예: 'Pictures/A/' — 사진이 직접 없어 목록에 없음)도 나무(PHOTO-폰폴더나무)에 보이는 폴더라 옮길 곳이 된다.
  for (const f of folders || []) if (isPhoneTarget(f?.id)) for (let p = f.id; p && !PHONE_TOPS.includes(p); p = phoneParent(p)) if (isPhoneTarget(p)) paths.add(p);
  return [...paths].sort((a, b) => a.localeCompare(b)).map(p => {
    const depth = p.slice(0, -1).split('/').length - 1;
    const off = moving ? under(p, moving) || p === phoneParent(moving) || !movedPhonePath(moving, p) : p === here;
    return {id:p, name:phoneLeaf(p), indent:depth, current:off};
  });
}
// 앱 답 → 화면 글.
export function phoneOpText(res, done) {
  if (res?.ok) return done;
  const e = res?.error || '';
  if (e === 'refused') return '폰에서 바꾸지 않았어요(확인 창에서 취소).';
  if (e === 'none') return '바꿀 사진이 없어요.';
  if (e === 'old') return '폰 폴더를 바꾸려면 앱 새 판이 필요해요.';
  if (e === 'busy') return '앞의 바꾸기가 끝난 뒤 다시 해 주세요.';
  return '폰 폴더를 바꾸지 못했어요.';
}

// S53-7 FILES-이폰지우기: 폰 사진 휴지통이 안 됐을 때 이유와 할 일 한 줄(앱 0.5.4+가 이유를 준다, phone-photos trash 답 error).
// 무반응·막연한 '못했어요' 대신 — 크게 보기·고르기·사진 정리·폴더째 지우기가 모두 이 글을 쓴다.
export function phoneTrashText(error) {
  switch (error) {
    case 'refused': return '폰에서 삭제하지 않았어요(안드로이드 확인 창에서 취소).';
    case 'none': return '폰에서 그 사진을 찾지 못해 삭제하지 않았어요. 사진 목록을 다시 열고 해 주세요.';
    case 'old': return '이 폰(안드로이드 10 이하)은 여기서 삭제할 수 없어요. 갤러리 앱에서 삭제해 주세요.';
    case 'timeout': return '폰이 답하지 않아 삭제하지 않았어요. 다시 해 주세요.';
    case 'busy': return '앞의 삭제가 끝난 뒤 다시 해 주세요.';
    case 'failed': return '폰에서 삭제하지 못했어요. 폰 앱을 껐다 켠 뒤 다시 해 주세요.';
    default: return '폰에서 삭제하지 않았어요.';
  }
}

// S48-31 새 폰 폴더는 꺼진 채(요청함 10/31 11:04 사진 폴더 [사용자 결정] '새로 생긴 폴더는 꺼진 채로 시작'을 폰 폴더까지).
// - 아는 폴더 view_prefs.phone_folders_known = 보이는(끈 목록에 없는) 폰 폴더 경로의 지문(FNV-1a 32비트, 소문자 16진수 8자) 배열, 120개까지.
//   경로 원문 대신 지문만 둔다(화면 기억 전체 4000바이트 상한 안에 들게). 서버 저장, 기기 저장 없음.
// - 아는 폴더가 없으면(처음 한 번) 지금 보이는 폰 폴더를 모두 넣는다 — 끈 목록은 그대로라 지금 보이는 상태가 바뀌지 않는다.
// - 그 뒤 아는 폴더에도 끈 목록에도 없는 폴더 = 새 폴더 → 끈 목록에 더한다(80개 넘게는 더하지 않음 — 그 폴더는 다음에 다시 본다).
// - 스위치를 켜면 아는 폴더에 더하고, 끄면 뺀다. 이름 바꾸기·옮기기는 아는 폴더도 새 경로를 따라간다(스스로 바꾼 폴더가 새 폴더로 꺼지지 않게).
export const PHONE_KNOWN_MAX = 120;
const KEY_RE = /^[0-9a-f]{8}$/;
export function phoneFolderKey(path) {
  let h = 0x811c9dc5;
  for (const ch of String(path)) {
    const c = ch.codePointAt(0);
    for (const b of c < 0x80 ? [c] : new TextEncoder().encode(ch)) { h ^= b; h = Math.imul(h, 0x01000193) >>> 0; }
  }
  return h.toString(16).padStart(8, '0');
}
// 서버 값 → 지문 Set. 칸이 없거나 모양이 틀리면 null(아직 모름 = 처음 한 번 채운다).
export function parsePhoneKnown(value) {
  if (!Array.isArray(value) || value.length > PHONE_KNOWN_MAX || !value.every(v => typeof v === 'string' && KEY_RE.test(v))) return null;
  return new Set(value);
}
// Set → 서버 값(정렬). 120개를 넘으면 지금 있는 폴더(alive 지문)만 남기고, 그래도 넘치면 null(저장하지 않음).
export function phoneKnownValue(set, alive = null) {
  let list = [...set].filter(v => KEY_RE.test(v));
  if (list.length > PHONE_KNOWN_MAX && alive) list = list.filter(v => alive.has(v));
  return list.length <= PHONE_KNOWN_MAX ? list.sort() : null;
}
const sameList = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
// 폰 폴더 목록(f.id = 경로)·끈 목록(Set)·아는 폴더(Set|null) → {off, known(서버 값 또는 null), offChanged, knownChanged, added(새로 끈 경로)}.
export function reconcilePhoneFolders({folders, off, known}) {
  const paths = (folders || []).map(f => f?.id).filter(p => typeof p === 'string' && p.length <= 255 && !CC.test(p));
  const alive = new Set(paths.map(phoneFolderKey));
  const offSet = new Set(off || []);
  if (!known) {
    const value = phoneKnownValue(new Set(paths.filter(p => !offSet.has(p)).map(phoneFolderKey)), alive);
    return {off:offSet, known:value, offChanged:false, knownChanged:!!value, added:[]};
  }
  const fresh = paths.filter(p => !offSet.has(p) && !known.has(phoneFolderKey(p))).sort();
  const added = fresh.slice(0, Math.max(0, PHONE_OFF_MAX - offSet.size));
  for (const p of added) offSet.add(p);
  return {off:offSet, known:[...known].sort(), offChanged:added.length > 0, knownChanged:false, added};
}
// 스위치를 바꾼 뒤: 켠 폴더(prev에 있고 next에 없음)는 아는 폴더에 더하고, 끈 폴더는 뺀다. known이 null이면 null(아직 모름).
export function knownAfterOff(known, prevOff, nextOff, folders = null) {
  if (!known) return null;
  const out = new Set(known);
  for (const p of prevOff) if (!nextOff.has(p)) out.add(phoneFolderKey(p));
  for (const p of nextOff) if (!prevOff.has(p)) out.delete(phoneFolderKey(p));
  const alive = folders ? new Set(folders.map(f => phoneFolderKey(f.id))) : null;
  return phoneKnownValue(out, alive);
}
// 이름 바꾸기·옮기기(to)·지우기(to = null) 뒤: from(과 그 아래) 폴더 중 아는 것은 새 경로로 옮겨 적는다. folders = 바꾸기 전 폰 폴더 목록.
export function remapPhoneKnown(known, folders, from, to) {
  if (!known) return null;
  const out = new Set(known);
  const paths = new Set([from, ...(folders || []).map(f => f?.id).filter(p => typeof p === 'string' && under(p, from))]);
  for (const p of paths) {
    const k = phoneFolderKey(p);
    if (!out.has(k)) continue;
    out.delete(k);
    if (to) out.add(phoneFolderKey(to + p.slice(from.length)));
  }
  return phoneKnownValue(out);
}
// 고른 사진을 옮겨 넣은 폴더(새로 만든 폴더 포함)는 끈 목록에 없으면 아는 폴더로.
export function knownWith(known, path, off) {
  if (!known || off?.has(path)) return known ? phoneKnownValue(known) : null;
  return phoneKnownValue(new Set([...known, phoneFolderKey(path)]));
}
export const sameKnown = (a, b) => Array.isArray(a) && Array.isArray(b) && sameList([...a].sort(), [...b].sort());

// PHOTO-폰폴더나무(2026-11-29 사용자 "트리 모양 ㄱ"): 앱이 주는 폰 폴더는 사진이 든 폴더마다 평평한 목록(id = relative_path 'DCIM/Camera/')이다.
// 경로로 나무를 만들어 원드라이브 나무와 같은 모양 {src:'ph', top, folders:[{id, name, parent_id, count, group}]}으로 돌려준다(photos-model.mjs photoSubfolders·
// walkFolderTree가 그대로 걷는다 — 폰 전용 걷기 없음). 사진이 직접 없는 중간 폴더(경로에서 만든 묶음, 예: 'DCIM/')는 group:true·count:null(장수 비움).
// 순서는 앱이 준 순서 그대로(최근 사진 순) — 묶음 줄은 그 안 첫 폴더 자리. 경로 모양이 아닌 id(끝 '/'가 없음, 옛 앱)·빈 id는 맨 위 한 층에 그대로 둔다.
export const PHONE_TREE_TOP = '//phone-top';
const segsOf = id => (typeof id === 'string' && id.endsWith('/') && id.length > 1 ? id.slice(0, -1).split('/') : null);
export function phoneFolderTree(folders) {
  const list = (folders || []).filter(f => f && typeof f.id === 'string');
  const real = new Map(list.map(f => [f.id, f]));
  const out = [], have = new Set();
  const put = node => { if (!have.has(node.id)) { have.add(node.id); out.push(node); } };
  for (const f of list) {
    const segs = segsOf(f.id);
    if (!segs || segs.some(s => s === '')) { put({...f, parent_id:PHONE_TREE_TOP, group:false}); continue; }
    let parent = PHONE_TREE_TOP;
    for (let i = 0; i < segs.length; i++) {
      const id = segs.slice(0, i + 1).join('/') + '/', own = real.get(id);
      put(own ? {...own, parent_id:parent, group:false} : {id, name:segs[i], parent_id:parent, count:null, group:true});
      parent = id;
    }
  }
  // PHOTO-폴더장수합계(요청 4223번): 줄마다 total = 그 폴더 + 하위 폴더 전체 장수(경로로 셈, 묶음 줄 포함). 장수를 하나도 모르면 null.
  // 경로 모양이 아닌 id(옛 앱)는 하위가 없으니 그 폴더 장수 그대로(앞 글자가 같은 다른 폴더를 더하지 않게).
  for (const node of out) {
    if (!segsOf(node.id)) { node.total = Number.isInteger(node.count) ? node.count : null; continue; }
    const known = list.some(f => under(f.id, node.id) && Number.isInteger(f.count));
    node.total = known ? phoneTreeTotal(list, node.id) : null;
  }
  return {src:'ph', top:{id:PHONE_TREE_TOP, name:'폰', count:0}, folders:out};
}
// 그 폰 폴더(묶음 포함)와 그 아래 사진 장수 합(지우기 확인 글).
export const phoneTreeTotal = (folders, id) => (folders || []).reduce((n, f) => n + (typeof f?.id === 'string' && under(f.id, id) && Number.isInteger(f.count) ? f.count : 0), 0);

// PHOTO-빈폰폴더(요청 4195): 사진 [폴더]·'옮길 곳' 창에서 만든 폰 폴더는 사진을 옮겨 넣기 전에는 폰 사진첩에 없다(위 '빈 폴더는 폰에 없다').
// 그 경로를 서버 화면 기억 view_prefs.phone_folders_new(20개까지, DB 검사 migration 20261212145000과 같은 모양)에 두어 새로고침·다른 기기에서도 보인다.
// 사진이 들어가 폰 목록에 그 경로(또는 그 아래 폴더)가 나타나면 지운다(그때부터는 폰 사진첩이 원본). 기기 저장 없음.
export const PHONE_NEW_MAX = 20;
const NEW_RE = /^(DCIM|Pictures)\/[^\p{Cc}]{1,240}\/$/u;
const newOk = p => typeof p === 'string' && NEW_RE.test(p) && isPhoneMovable(p);
// 서버 값 → 경로 배열(모양이 틀린 칸·겹침은 버림, 받은 순서 그대로, 20개까지).
export function parsePhoneNew(value) {
  const out = [];
  for (const p of Array.isArray(value) ? value : []) if (newOk(p) && !out.includes(p) && out.length < PHONE_NEW_MAX) out.push(p);
  return out;
}
// 경로 배열 → 서버 값. 비면 null(칸을 지운다). 20개를 넘거나 모양이 틀리면 false(저장하지 않음).
export function phoneNewValue(list) {
  const uniq = [...new Set(list || [])];
  if (!uniq.every(newOk)) return false;
  if (uniq.length > PHONE_NEW_MAX) return false;
  return uniq.length ? uniq : null;
}
// 폰 목록(f.id = 경로)에 나타난 경로(그 경로 자체 또는 그 아래 폴더)는 뺀다 — 이제 폰 사진첩에 있다.
export const phoneNewPrune = (list, folders) => (list || []).filter(p => !(folders || []).some(f => typeof f?.id === 'string' && under(f.id, p)));
// 이름 바꾸기·옮기기(to)·지우기(to = null) 뒤: from(과 그 아래) 경로를 새 경로로(지우기면 뺀다). 모양이 틀려지면 뺀다.
export function remapPhoneNew(list, from, to) {
  const out = [];
  for (const p of list || []) {
    const next = !under(p, from) ? p : to ? to + p.slice(from.length) : null;
    if (next && newOk(next) && !out.includes(next)) out.push(next);
  }
  return out;
}
// 화면 줄(장수 0, pending): 폰 목록과 같은 모양 {id, name, count, pending}.
export const phoneNewRows = list => (list || []).map(p => ({id:p, name:phoneLeaf(p), count:0, pending:true}));
