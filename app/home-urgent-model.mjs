// HOME-급한것(요청 #4510, 고른 안 docs/design/approved/home-urgent.md A①·B①·C①·D①): 홈 맨 위 '급한 것' 한 줄의 계산 한 곳.
// 홈 하루 카드가 이미 받은 할 일(tasksPart: todo·overdue)·그날 일정·원장 기한 지난 약속 숫자 → 한 줄 칸·펼칠 항목.
// 순수 함수(DOM 없음). 네트워크는 readUrgentPromises 하나뿐이고 rt를 받아 시험에서 바꿔 끼운다.
// 처음 그리기(RC5-01): 셋 중 하나라도 받는 중이면 ready:false — 화면은 같은 높이 자리만 잡고, 다 받은 뒤 한 번에 그린다(숫자가 0→2로 바뀌는 깜박임 없음).
// 약속 숫자를 못 받으면 그 칸만 뺀다(할 일·일정 줄을 막지 않는다).
import {dueDay} from './task-due.mjs';
import {seoulClock} from './meeting-time.js';
import {overduePromiseIdsPath} from './ledger-browse-model.mjs';

export const URGENT_PROMISE_CAP = 100;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const dayMs = day => Date.parse(`${day}T00:00:00Z`);

// B①: 기한이 오늘(서울 날짜 'YYYY-MM-DD')보다 며칠 앞인가. 지나지 않았거나 날짜가 아니면 0.
export function daysLate(due, today) {
  if (!DAY_RE.test(String(due || '')) || !DAY_RE.test(String(today || ''))) return 0;
  const n = Math.round((dayMs(today) - dayMs(due)) / 86400000);
  return n > 0 ? n : 0;
}
export const lateText = days => (days > 0 ? `${days}일 지남` : '');
const countText = n => (n >= URGENT_PROMISE_CAP ? `${URGENT_PROMISE_CAP - 1}+` : String(n));

// '다음 일정': 그날 일정 가운데 끝이 지금 뒤인 것 중 가장 먼저 시작하는 것. 이미 시작했으면 now:true('(지금)'). 종일 일정은 넣지 않는다.
// events: 그날 일정(Google 일정 모양 {id, title, start, end, allDay, calendarId}).
export function nextEvent(events, now = Date.now()) {
  const at = typeof now === 'number' ? now : Date.parse(now);
  let best = null, bestStart = Infinity;
  for (const event of events || []) {
    if (!event?.start || event.allDay) continue;
    const start = Date.parse(event.start), end = Date.parse(event.end || event.start);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= at) continue;
    if (start < bestStart) { best = event; bestStart = start; }
  }
  if (!best) return null;
  const title = String(best.title || '').trim() || '(제목 없음)';
  return {id: best.id, time: seoulClock(best.start), end: best.end ? seoulClock(best.end) : '', title, now: bestStart <= at,
    open: {type: 'event', id: best.id, calendarId: best.calendarId || 'primary'}};
}
export const nextText = next => (next ? `다음 ${next.time} ${next.title}${next.now ? ' (지금)' : ''}` : '남은 일정 없음');

// 한 줄 전체. 입력:
//  tasks    홈 하루 카드의 할 일 칸(dayCard().tasks): {loading, failed?, todo:[{id, text, task, open}], overdue:[…]}
//  events   {loading, failed?, items:[그날 Google 일정]}
//  promises {status:'loading'|'ok'|'failed', count}
//  today    서울 날짜 'YYYY-MM-DD', now 지금(ms 또는 ISO)
// 출력: ready:false(받는 중) | {ready:true, calm, parts:[{key, label, count, text, late}], next, nextText, text, items}
//  parts  한 줄 앞쪽 숫자 칸(0인 칸은 없음). late:true는 경고 색(지남·약속 지남).
//  calm   C①: 급한 것(지남·오늘 마감·약속 지남)이 없음 → 화면은 '급한 것 없음 · 다음 …' 한 줄을 같은 자리에.
//  items  펼칠 항목, 위에서 아래 순서: 지남(오래된 것 먼저) → 오늘 마감 → 기한 지난 약속 한 줄 → 다음 일정.
export function urgentLine({tasks, events, promises, today, now = Date.now()} = {}) {
  if (!tasks || tasks.loading || !events || events.loading || !promises || promises.status === 'loading') return {ready: false};
  const overdue = (tasks.overdue || []).map(item => {
    const days = daysLate(dueDay(item.task), today);
    return {key: 'over', id: item.id, text: item.text, days, dayText: lateText(days), open: item.open, task: item.task};
  });
  const due = (tasks.todo || []).map(item => ({key: 'due', id: item.id, text: item.text, days: 0, dayText: '오늘', open: item.open, task: item.task}));
  const promise = promises.status === 'ok' && Number.isFinite(promises.count) && promises.count > 0 ? Math.min(promises.count, URGENT_PROMISE_CAP) : 0;
  const next = events.failed ? null : nextEvent(events.items, now);
  const parts = [];
  if (overdue.length) parts.push({key: 'over', label: '지남', count: overdue.length, text: String(overdue.length), late: true});
  if (due.length) parts.push({key: 'due', label: '오늘 마감', count: due.length, text: String(due.length), late: false});
  if (promise) parts.push({key: 'promise', label: '약속 지남', count: promise, text: countText(promise), late: true});
  const calm = parts.length === 0;
  const items = [...overdue, ...due];
  if (promise) items.push({key: 'promise', id: 'promise', text: `기한 지난 약속 ${countText(promise)}건`, dayText: '', open: null});
  if (next) items.push({key: 'event', id: next.id, text: next.title, time: next.time, end: next.end, now: next.now, dayText: '', open: next.open});
  const head = calm ? ['급한 것 없음'] : parts.map(p => `${p.label} ${p.text}`);
  return {ready: true, calm, parts, next, nextText: nextText(next), text: [...head, nextText(next)].join(' · '), items};
}

// D①: 원장 기한 지난 약속 숫자. 주인만 읽는 RLS(ledger_records_owner_all) 아래 로그인 토큰으로 id만 받는다(제목·내용은 받지 않음).
// 조건은 원장 '안 지킨 약속'(ledger-browse-model.mjs overdueRecordsPath)과 같다. 못 받으면 {status:'failed'} — 한 줄은 그 칸만 뺀다.
export async function readUrgentPromises({rt, workspaceId, today}) {
  if (!rt?.api || !workspaceId || !DAY_RE.test(String(today || ''))) return {status: 'failed'};
  try {
    const rows = await rt.api(overduePromiseIdsPath(workspaceId, today, URGENT_PROMISE_CAP), {singleFlight: false});
    if (!Array.isArray(rows)) return {status: 'failed'};
    return {status: 'ok', count: rows.length};
  } catch {
    return {status: 'failed'};
  }
}
