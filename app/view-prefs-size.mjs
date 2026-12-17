// FORGET(요청 4686): 화면 기억(view_prefs) 전체 크기 관리 — 공용 저장 길(view-prefs.js)이 서버에 보내기 직전에 한 번만 부른다.
// 원인: DB 검사(app_profiles_view_prefs_check)의 전체 크기 한도가 꽉 찬 사용자는 어떤 새 칸도 저장하지 못했다
//   (잊지 말기 [알림 끄기]가 '저장하지 못했다'로 되돌아오고 새로 고치면 다시 보임). 칸마다 상한을 다 지켜도 합이 한도를 넘을 수 있었다.
// 고침(구조): ① 날짜가 지난 열쇠(다가오는 것 표시·다시 볼 밑줄 본 기록·하루 숨김 날짜)는 보낼 때 저절로 버린다.
//   ② 그래도 한도를 넘으면 '기록형' 칸만 정한 차례로 오래된 것부터 버린다(설정 칸은 건드리지 않는다 — 사라지면 사용자가 고른 것이 바뀐다).
//   ③ 전체 한도는 '모든 칸이 자기 상한을 지키면 합도 들어가는' 크기로 다시 정한다(migration 20261217190000, 같은 값 VIEW_PREFS_BYTES_MAX).
// 앱이 모르는 칸(지운 기능의 찌꺼기)·모양이 틀린 값은 이미 parsePrefs가 버린다(applyChanges가 늘 parsePrefs를 거친다) — 여기서 다시 하지 않는다.
// 크기는 DB가 재는 그대로(octet_length(view_prefs::text), jsonb 글자 모양 '{"a": 1, "b": [1, 2]}')로 잰다.
export const VIEW_PREFS_BYTES_MAX = 16000;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const DONE_RE = /^[do]:[0-9a-z]{8}:(\d{4}-\d{2}-\d{2})$/;
export const RESURFACE_SEEN_DAYS = 14; // resurface-model.mjs SEEN_DAYS와 같음 — 그보다 오래된 본 기록은 고르기에 쓰이지 않는다
const plain = v => !!v && typeof v === 'object' && !Array.isArray(v);
const enc = new TextEncoder();
// jsonb::text와 같은 글자 모양(쉼표·쌍점 뒤 한 칸)으로 쓴 바이트 수. 글자 escape는 JSON.stringify와 같다.
export function jsonbText(value) {
  if (Array.isArray(value)) return '[' + value.map(jsonbText).join(', ') + ']';
  if (plain(value)) return '{' + Object.entries(value).filter(([, v]) => v !== undefined).map(([k, v]) => JSON.stringify(k) + ': ' + jsonbText(v)).join(', ') + '}';
  return JSON.stringify(value ?? null);
}
export const jsonbTextBytes = value => enc.encode(jsonbText(value)).length;
const addDays = (day, n) => new Date(Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10)) + n * 86400000).toISOString().slice(0, 10);

// ① 날짜가 지난 열쇠 버리기. today는 'YYYY-MM-DD'(한국 날짜). 모르면(빈 값) 아무것도 버리지 않는다.
function dropExpired(prefs, today) {
  const out = {...prefs};
  if (!DAY_RE.test(today || '')) return out;
  if (Array.isArray(out.upcoming_done)) {
    const kept = out.upcoming_done.filter(k => { const m = DONE_RE.exec(k); return !m || m[1] >= today; });
    if (kept.length) out.upcoming_done = kept; else delete out.upcoming_done;
  }
  if (plain(out.resurface) && plain(out.resurface.seen)) {
    const from = addDays(today, -RESURFACE_SEEN_DAYS);
    const seen = Object.fromEntries(Object.entries(out.resurface.seen).filter(([day]) => day >= from));
    const next = {...out.resurface};
    if (Object.keys(seen).length) next.seen = seen; else delete next.seen;
    if (Object.keys(next).length) out.resurface = next; else delete out.resurface;
  }
  // '오늘 하루 숨김' 날짜는 오늘이 아니면 뜻이 없다(collection-status.js·notice-lines.js가 오늘과 같을 때만 숨김).
  for (const key of ['collect_hidden_on', 'link_hidden_on']) if (typeof out[key] === 'string' && out[key] < today) delete out[key];
  return out;
}
// ② 한도를 넘을 때 줄이는 기록형 칸 차례 — 한 번에 하나씩 오래된 것부터. 버려도 '다시 후보가 되거나 다시 보일' 뿐인 칸만 둔다.
const TRIM_STEPS = [
  // 다시 볼 밑줄 본 기록: 오래된 날부터(다시 후보가 될 뿐).
  p => { const seen = p.resurface?.seen; const days = plain(seen) ? Object.keys(seen).sort() : []; if (!days.length) return false;
    const next = {...p.resurface, seen: {...seen}}; delete next.seen[days[0]]; if (!Object.keys(next.seen).length) delete next.seen;
    if (Object.keys(next).length) p.resurface = next; else delete p.resurface; return true; },
  // 다시 볼 밑줄 '다시 안 보기': 오래된 것부터(다시 후보가 될 뿐).
  p => { const skip = p.resurface?.skip; if (!Array.isArray(skip) || !skip.length) return false;
    const next = {...p.resurface, skip: skip.slice(1)}; if (!next.skip.length) delete next.skip;
    if (Object.keys(next).length) p.resurface = next; else delete p.resurface; return true; },
  // 파일 옮길 곳 최근 목록: 오래된 것부터(마지막 것이 최근).
  p => { const list = p.files_dest_recent; if (!Array.isArray(list) || !list.length) return false; if (list.length > 1) p.files_dest_recent = list.slice(0, -1); else delete p.files_dest_recent; return true; },
];
// 보낼 값 정리: ① 지난 열쇠 버리기 → ② 한도 넘으면 기록형 칸을 차례로 줄이기. 결과는 새 객체(입력은 그대로).
// ②로도 못 줄이면 그대로 돌려준다 — 서버가 거절하고 기존 거절 알림 길(kptu:view-prefs-rejected)이 화면에 알린다.
export function compactPrefs(prefs, today = '', max = VIEW_PREFS_BYTES_MAX) {
  const out = dropExpired(plain(prefs) ? prefs : {}, today);
  for (const step of TRIM_STEPS) while (jsonbTextBytes(out) > max && step(out)) { /* 한 칸씩 */ }
  return out;
}
