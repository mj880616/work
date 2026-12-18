// HOME-급한것(요청 #4510·#4696, 고른 안 docs/design/approved/home-urgent.md): 홈 맨 위 '급한 것' 한 줄의 계산 한 곳.
// 홈 하루 카드가 이미 받은 할 일(tasksPart: todo·overdue)·원장 기한 지난 약속(제목·상대·확인일) → 한 줄 칸·펼칠 항목. 일정은 아래 '오늘 일정' 카드에만(여기 두 번 보이지 않음).
// 순수 함수(DOM 없음). 네트워크는 readUrgentPromises 하나뿐이고 rt를 받아 시험에서 바꿔 끼운다.
// 처음 그리기(RC5-01): 둘 중 하나라도 받는 중이면 ready:false — 화면은 같은 높이 자리만 잡고, 다 받은 뒤 한 번에 그린다(숫자가 0→2로 바뀌는 깜박임 없음).
// 약속을 못 받으면 그 칸만 뺀다(할 일·일정 줄을 막지 않는다).
import {dueDay} from './task-due.mjs';
import {overdueRecordsPath} from './ledger-browse-model.mjs';

export const URGENT_PROMISE_CAP = 100;
export const URGENT_PROMISE_ROWS = 5; // 펼쳤을 때 약속은 5줄까지, 나머지는 '그 밖 n건'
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

// 한 줄 전체. 입력:
//  tasks    홈 하루 카드의 할 일 칸(dayCard().tasks): {loading, failed?, todo:[{id, text, task, open}], overdue:[…]}
//  promises {status:'loading'|'ok'|'failed', count, items:[{id, title, counterparty, followUpOn}]}
//  today    서울 날짜 'YYYY-MM-DD'
// 출력: ready:false(받는 중) | {ready:true, empty, parts:[{key, label, count, text, late}], text, items}
//  parts  한 줄 앞쪽 숫자 칸(0인 칸은 없음). late:true는 경고 색(지남·약속 지남).
//  empty  급한 것(지남·오늘 마감·약속 지남)이 하나도 없음 → 화면은 줄 자체를 그리지 않는다(빈 안내문 없음).
//  items  펼칠 항목, 위에서 아래 순서: 지남(오래된 것 먼저) → 오늘 마감 → 기한 지난 약속(최대 5줄, 한 줄씩) → '그 밖 n건'.
export function urgentLine({tasks, promises, today} = {}) {
  if (!tasks || tasks.loading || !promises || promises.status === 'loading') return {ready: false};
  const overdue = (tasks.overdue || []).map(item => {
    const days = daysLate(dueDay(item.task), today);
    return {key: 'over', id: item.id, text: item.text, days, dayText: lateText(days), open: item.open, task: item.task};
  });
  const due = (tasks.todo || []).map(item => ({key: 'due', id: item.id, text: item.text, days: 0, dayText: '오늘', open: item.open, task: item.task}));
  const ok = promises.status === 'ok';
  const promise = ok && Number.isFinite(promises.count) && promises.count > 0 ? Math.min(promises.count, URGENT_PROMISE_CAP) : 0;
  const parts = [];
  if (overdue.length) parts.push({key: 'over', label: '지남', count: overdue.length, text: String(overdue.length), late: true});
  if (due.length) parts.push({key: 'due', label: '오늘 마감', count: due.length, text: String(due.length), late: false});
  if (promise) parts.push({key: 'promise', label: '약속 지남', count: promise, text: countText(promise), late: true});
  const items = [...overdue, ...due];
  const rows = promise && Array.isArray(promises.items) ? promises.items.slice(0, URGENT_PROMISE_ROWS).map(row => promiseRow(row, today)) : [];
  items.push(...rows);
  if (promise && promise > rows.length) items.push({key: 'promise-more', id: 'promise-more', text: `그 밖 ${countText(promise - rows.length)}건`, dayText: '', open: null});
  return {ready: true, empty: parts.length === 0, parts, text: parts.map(p => `${p.label} ${p.text}`).join(' · '), items};
}

// 약속 한 줄: `확인일(지난 날 수) · 제목 · 상대`. 보기만(열기·고치기 없음, open:null).
function promiseRow(row, today) {
  const day = String(row?.followUpOn || ''), days = daysLate(day, today);
  const title = String(row?.title || '').trim() || '(제목 없음)', who = String(row?.counterparty || '').trim();
  const date = DAY_RE.test(day) ? `${day.slice(5)}${days ? `(${days}일 지남)` : ''}` : '';
  return {key: 'promise', id: row?.id, text: [date, title, who].filter(Boolean).join(' · '), date, title, who, days, dayText: '', open: null};
}

// D①: 원장 기한 지난 약속. 주인만 읽는 RLS(ledger_records_owner_all) 아래 로그인 토큰으로 받는다.
// 조건은 원장 '안 지킨 약속'(ledger-browse-model.mjs overdueRecordsPath) 그대로. 못 받으면 {status:'failed'} — 한 줄은 그 칸만 뺀다.
export async function readUrgentPromises({rt, workspaceId, today}) {
  if (!rt?.api || !workspaceId || !DAY_RE.test(String(today || ''))) return {status: 'failed'};
  try {
    const rows = await rt.api(overdueRecordsPath(workspaceId, today, URGENT_PROMISE_CAP), {singleFlight: false});
    if (!Array.isArray(rows)) return {status: 'failed'};
    const items = rows.map(r => ({id: r?.id, title: r?.title || '', counterparty: r?.counterparty || '', followUpOn: r?.follow_up_on || ''}));
    return {status: 'ok', count: items.length, items};
  } catch {
    return {status: 'failed'};
  }
}
