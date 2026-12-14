// FW111-4a FORGETWORK ④-a(요청 4411): 잊지 말기 '다가오는 것' 묶음의 재료 읽기·상태. 그리는 곳은 forget-list.js 하나(유일한 renderer).
// - 일정·할 일 원본은 Google: 화면이 이미 쓰는 길(google-calendar action=events·status, google-tasks action=tasks)을 그대로 읽는다. 새 권한 범위 없음, AI 호출 없음.
// - [준비됨]·[알림 끄기] 표시(일정 id 해시·날짜만, 제목 저장 없음)는 서버 화면 기억 view_prefs.upcoming_done에 둔다(FW112, 공용 저장 길 view-prefs.js 그대로, 기기 저장 없음).
//   새로 고쳐도·다른 기기에서도 그대로다. 지난 날짜 열쇠는 새로 표시할 때 저절로 버린다(forget-upcoming-model.mjs addMark).
//   DB 검사가 칸을 아직 모르면(migration 20261214180000 적용 전, 쓰기 400) view-prefs가 이 칸만 되돌리므로 이번 접속 동안만 화면 메모리로 기억한다(ed-grips.js와 같은 방식).
// - 할 일 [했음]은 google-tasks toggle(기존 길), [기한 바꾸기]는 기존 할 일 편집 창(KPTUGoogleTasks.openEditor).
import {seoulDateKey, addSeoulDays} from './meeting-time.js';
import {reportCalendarName} from './report-calendar.mjs';
import {viewPrefs} from './view-prefs.js';
import {upcomingItems, doneKey, readMarks, addMark as withMark} from './forget-upcoming-model.mjs';

const enc = encodeURIComponent;
// [준비됨]·[알림 끄기] 표. 홈 숫자와 묶음이 같은 표(서버 칸 하나)를 본다. session = 서버가 칸을 거절했을 때만 쓰는 이번 접속 값.
let session = null, serverRefused = false;
globalThis.addEventListener?.('kptu:view-prefs-rejected', e => { if ((e.detail?.paths || []).includes('upcoming_done')) serverRefused = true; });
const savedMarks = () => (serverRefused && session ? session : viewPrefs.get('upcoming_done'));
const marksOf = (now = new Date()) => readMarks(savedMarks(), seoulDateKey(now));
function addMark(key, now = new Date()) {
  const next = withMark(savedMarks(), key, seoulDateKey(now));
  session = next || [];
  viewPrefs.set('upcoming_done', next, {rejectable: true});
  void viewPrefs.flush?.();
}
const dayStart = key => new Date(`${key}T00:00:00+09:00`).toISOString();

// 홈 숫자(home-summary.js)와 잊지 말기 묶음이 같은 재료를 한 번만 읽는다(같은 사람·작업공간, 60초 안이면 이어 쓰고 동시에 부르면 한 번만 읽음).
// 읽는 쪽은 실패해도 던지지 않는다(못 읽은 쪽은 빈 목록).
const TTL_MS = 60 * 1000;
let shared = null;
const sharedScope = rt => { const c = rt.context?.read?.(); return `${c?.user?.id || ''}:${c?.workspace?.id || ''}`; };
export function readUpcomingMaterial(rt = window.KPTURuntime, {fresh = false, now = () => new Date()} = {}) {
  const scope = sharedScope(rt), t = Date.now();
  if (!fresh && shared && shared.scope === scope && t - shared.at < TTL_MS) return shared.promise;
  const promise = (async () => {
    const [e, k] = await Promise.allSettled([readEvents(rt, now), readTasks(rt)]);
    return {events: e.status === 'fulfilled' ? e.value : [], tasks: k.status === 'fulfilled' ? k.value : []};
  })();
  shared = {scope, at: t, promise};
  return promise;
}
export const dropUpcomingMaterial = () => { shared = null; };
// 홈 숫자용: 지금 보이는 '다가오는 것' 줄 수(재료를 못 읽으면 0).
export async function readUpcomingCount(rt = window.KPTURuntime, now = () => new Date()) {
  const {events, tasks} = await readUpcomingMaterial(rt, {now});
  return upcomingItems({events, tasks, now: now(), calName: reportCalendarName(), marks: marksOf(now())}).length;
}

async function readEvents(rt, now) {
  const today = seoulDateKey(now()), end = seoulDateKey(addSeoulDays(today, 2));
  const [data, status] = await Promise.all([
    rt.api(`/functions/v1/google-calendar?action=events&timeMin=${enc(dayStart(today))}&timeMax=${enc(dayStart(end))}`),
    rt.api('/functions/v1/google-calendar?action=status').catch(() => null)]);
  if (!Array.isArray(data?.events) || data?.connected === false || data?.needs_reconnect || data?.authorized === false) return [];
  const names = new Map((Array.isArray(status?.calendars) ? status.calendars : []).map(c => [c?.id, String(c?.summary ?? '')]));
  return data.events.map(e => ({...e, calendarName: names.get(e.calendarId) ?? ''}));
}
async function readTasks(rt) {
  const data = await rt.api('/functions/v1/google-tasks?action=tasks&pending_scope=all');
  return Array.isArray(data?.tasks) && !data?.needs_reconnect && !data?.error ? data.tasks : [];
}

export function createUpcoming({rt = window.KPTURuntime, win = window, now = () => new Date(), onChange = () => {}} = {}) {
  let events = [], tasks = [], loaded = false, run = 0, busy = new Set();
  const marks = () => marksOf(now());
  const items = () => upcomingItems({events, tasks, now: now(), calName: reportCalendarName(), marks: marks()});

  // 두 읽기는 따로 실패해도 된다(Google을 연결하지 않았거나 한쪽이 느려도 다른 쪽 줄은 그린다). 끝나면 loaded = true(그 전에는 묶음을 그리지 않는다).
  async function refresh({fresh = false} = {}) {
    const mine = ++run;
    const got = await readUpcomingMaterial(rt, {fresh, now});
    if (mine !== run) return;
    events = got.events; tasks = got.tasks; loaded = true;
    onChange();
  }
  function mark(kind, item) {
    addMark(doneKey(kind, item.id, item.day), now());
    onChange();
  }
  async function taskDone(item) {
    const task = item.task;
    busy.add(`t:${item.id}`); onChange();
    try {
      const data = await rt.api('/functions/v1/google-tasks?action=toggle', {method: 'POST', body: {action: 'toggle', task_list_id: task.taskListId || '@default', task_id: task.id, completed: true}});
      if (data?.error) throw new Error('toggle');
      tasks = tasks.filter(x => x.id !== task.id); dropUpcomingMaterial();
      win.dispatchEvent(new CustomEvent('kptu:todo-radar-changed', {detail: {reload: true}}));
      return true;
    } catch { return false; }
    finally { busy.delete(`t:${item.id}`); onChange(); }
  }
  return {
    refresh, items, mark, taskDone,
    get loaded() { return loaded; },
    isBusy: item => busy.has(`${item.kind[0]}:${item.id}`),
    editTask: item => win.KPTUGoogleTasks?.openEditor?.(item.task),
  };
}
