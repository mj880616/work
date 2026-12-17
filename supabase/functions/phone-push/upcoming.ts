// FORGETWORK ④-b(요청 4411, 설계 docs/design/forget-work-repurpose.md 4절): 아침 예약(slot=morning, 08:0x 서울)의 '다가오는 것' 폰 알림.
// 잊지 말기 '다가오는 것' 묶음(app/forget-upcoming-model.mjs, ④-a)과 같은 규칙을 서버에서 다시 계산한다(화면 파일은 Edge 묶음에 못 넣으므로
// 순수 계산만 옮기고, 두 쪽이 같은지는 tests/security/phone-push-upcoming.test.mjs가 같은 자료로 대조한다).
// 사용자 결정(2026-12-14 19:02): 하루 전 아침 · 업무 달력만(report_calendar, 이름이 없으면 고른 달력 전부) · 반복 일정·하루 종일 일정 빼기 ·
//   알림에 일정 제목까지 보이기(추천과 다름 — 잠금 화면에 제목이 보인다, 사용자 선택). 할 일 제목은 싣지 않는다(개수만).
// - 받는 사람: 살아 있는 기기가 있는 작업공간의 단독 owner(서버가 정함, 요청 값 없음). 그 사람 자기 Google 연결(app_google_calendar_connections
//   한 행, _shared/google-calendar-token.ts)로 그 사람 일정·할 일만 읽는다 — 남의 연결로 읽지 않는다. 일정·할 일에는 쓰지 않는다.
// - [준비됨]·[알림 끄기] 표시(view_prefs.upcoming_done, 일정 id 해시 열쇠)를 따른다: 표시한 일정은 알림에서도 빠진다.
// - 종류는 기존 'morning'(아침 묶음) — DB 검사·설정 칩·폰 앱 종류 목록에 이미 있다(새 종류·DB 변경 없음). 끄기 kinds.morning=false.
// - 하루 한 번: 기록 열쇠 up:<서울 날짜>. 기록에는 종류·열쇠·날짜·상태만(제목·개수 없음). 줄이 없으면 보내지도 적지도 않는다.
// - 응답·로그에는 숫자·단계 코드만(제목·토큰·Google 응답 원문 없음).

import { lineKey } from "../_shared/family-remind-model.mjs"; // 앱 규칙 사본(가족 기억할 것과 같은 짧은 해시)

export const UPCOMING_KIND = "morning";
export const upcomingRef = (day: string) => `up:${day}`;
export const DUE_SOON_MIN_LEAD = 3; // forget-upcoming-model.mjs와 같음
export const MAX_CALENDARS = 6;
export const TITLE_MAX = 40;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86400000;
const DONE_KEY_RE = /^[do]:[0-9a-z]{8}:\d{4}-\d{2}-\d{2}$/;

export const kstDayOf = (ms: number) => new Date(ms + 9 * 3600000).toISOString().slice(0, 10);
export const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
export const dayStartIso = (day: string) => new Date(Date.parse(`${day}T00:00:00+09:00`)).toISOString();

export const idKey = (id: string) => lineKey(`e:${id}`).padEnd(8, "0").slice(0, 8);
export function readMarks(value: unknown, today: string) {
  return (Array.isArray(value) ? value : []).filter((k): k is string => typeof k === "string" && DONE_KEY_RE.test(k) && k.slice(-10) >= today);
}
export const isMarked = (marks: string[], id: string, day: string) => marks.includes(`d:${idKey(id)}:${day}`) || marks.includes(`o:${idKey(id)}:${day}`);
// app/report-calendar.mjs calendarKey와 같음.
export const calendarKey = (name: unknown) => String(name ?? "").normalize("NFC").replace(/\s+/g, " ").trim().toLowerCase();

// 읽을 달력: 연결에 고른 달력(calendar_ids, 없으면 primary) 중 업무 달력 이름과 같은 것. 이름이 없으면 고른 달력 전부(화면과 같음).
export function pickCalendars(list: unknown, selected: unknown, workName: unknown): string[] {
  const items = (Array.isArray(list) ? list : []) as Record<string, unknown>[];
  const ids = (Array.isArray(selected) && selected.length ? selected : ["primary"]).filter((v): v is string => typeof v === "string" && v.length > 0 && v.length <= 200);
  const key = calendarKey(workName);
  const summaryOf = (id: string) => {
    const c = items.find((x) => x?.id === id || (id === "primary" && x?.primary === true));
    return c ? String(c.summary ?? "") : "";
  };
  return [...new Set(ids)].filter((id) => !key || calendarKey(summaryOf(id)) === key).slice(0, MAX_CALENDARS);
}

export type PrepEvent = { id: string; at: number; title: string };
// 내일(서울) 시작하는 시각 있는 일정만. 취소·하루 종일·반복·표시한 것 뺌. Google 원본 모양(start.dateTime·recurringEventId)을 받는다.
export function prepEvents(raw: unknown, tomorrow: string, marks: string[]): PrepEvent[] {
  const out: PrepEvent[] = [];
  // deno-lint-ignore no-explicit-any
  for (const e of (Array.isArray(raw) ? raw : []) as Record<string, any>[]) {
    if (typeof e?.id !== "string" || !e.id || e.status === "cancelled") continue;
    if (e.recurringEventId || (Array.isArray(e.recurrence) && e.recurrence.length)) continue;
    const at = Date.parse(typeof e.start?.dateTime === "string" ? e.start.dateTime : "");
    if (!Number.isFinite(at)) continue; // 날짜만 = 하루 종일
    if (kstDayOf(at) !== tomorrow || isMarked(marks, e.id, tomorrow)) continue;
    if (out.some((x) => x.id === e.id)) continue;
    out.push({ id: e.id, at, title: String(e.summary || "").replace(/[\u0000-\u001f\u007f]+/g, " ").trim() || "(제목 없음)" });
  }
  return out.sort((a, b) => a.at - b.at);
}

// 곧 기한 할 일: 기한이 내일이고, 기한 3일 전 이전에 마지막으로 손댄 것(forget-upcoming-model.mjs dueSoonTasks와 같음). 개수만 쓴다.
export function dueSoonCount(raw: unknown, tomorrow: string) {
  const seen = new Set<string>();
  for (const t of (Array.isArray(raw) ? raw : []) as Record<string, unknown>[]) {
    if (typeof t?.id !== "string" || t.status === "completed" || t.deleted === true) continue;
    const due = String(t.due || "").slice(0, 10);
    if (!DAY.test(due) || due !== tomorrow) continue;
    const upd = Date.parse(String(t.updated || ""));
    if (!Number.isFinite(upd) || kstDayOf(upd) > addDays(tomorrow, -DUE_SOON_MIN_LEAD)) continue;
    seen.add(t.id);
  }
  return seen.size;
}

const clock = (ms: number) => { const d = new Date(ms + 9 * 3600000); return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`; };
const cut = (s: string) => { const c = [...s]; return c.length > TITLE_MAX ? c.slice(0, TITLE_MAX - 1).join("") + "…" : s; };
// 알림 제목 한 줄: '내일 10:00 제목 외 2 · 곧 기한 할 일 1' / 할 일만: '내일 기한 할 일 1'. 줄이 없으면 null.
export function morningTitle(events: PrepEvent[], tasks: number): string | null {
  const parts: string[] = [];
  if (events.length) parts.push(`내일 ${clock(events[0].at)} ${cut(events[0].title)}${events.length > 1 ? ` 외 ${events.length - 1}` : ""}`);
  if (tasks > 0) parts.push(events.length ? `곧 기한 할 일 ${tasks}` : `내일 기한 할 일 ${tasks}`);
  return parts.length ? parts.join(" · ") : null;
}

// ---- Google 읽기(그 사람 자기 연결 토큰) -------------------------------------------------------------------------------

export class GoogleReadError extends Error {
  code: string;
  constructor(code: string) { super(code); this.code = code; }
}
async function google(doFetch: typeof fetch, url: string, token: string) {
  let r: Response;
  try {
    r = await doFetch(url, { headers: { Authorization: `Bearer ${token}`, Accept: "application/json" }, redirect: "error", signal: AbortSignal.timeout(10000) });
  } catch { throw new GoogleReadError("google_unreachable"); }
  if (!r.ok) { try { await r.body?.cancel(); } catch { /* ignore */ } throw new GoogleReadError(r.status === 401 || r.status === 403 ? "google_auth" : "google_failed"); }
  try { return await r.json() as Record<string, unknown>; } catch { throw new GoogleReadError("google_failed"); }
}

export async function readCalendarEvents(doFetch: typeof fetch, token: string, selected: unknown, workName: unknown, tomorrow: string) {
  const list = await google(doFetch, "https://www.googleapis.com/calendar/v3/users/me/calendarList?minAccessRole=reader&maxResults=250", token);
  const ids = pickCalendars(list.items, selected, workName);
  const out: unknown[] = [];
  for (const id of ids) {
    const q = new URLSearchParams({ timeMin: dayStartIso(tomorrow), timeMax: dayStartIso(addDays(tomorrow, 1)), singleEvents: "true", orderBy: "startTime", maxResults: "100" });
    const d = await google(doFetch, `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(id)}/events?${q}`, token);
    if (Array.isArray(d.items)) out.push(...d.items);
  }
  return out;
}

// 기본 할 일 목록(google-tasks와 같은 '@default')에서 기한이 내일 앞뒤인 열린 할 일. 기한 비교 규칙이 문서에 없어 하루씩 넓혀 읽고 날짜로 거른다.
export async function readDueTasks(doFetch: typeof fetch, token: string, tomorrow: string) {
  const q = new URLSearchParams({ showCompleted: "false", maxResults: "100", dueMin: `${addDays(tomorrow, -1)}T00:00:00.000Z`, dueMax: `${addDays(tomorrow, 2)}T00:00:00.000Z` });
  const d = await google(doFetch, `https://tasks.googleapis.com/tasks/v1/lists/%40default/tasks?${q}`, token);
  return Array.isArray(d.items) ? d.items : [];
}
