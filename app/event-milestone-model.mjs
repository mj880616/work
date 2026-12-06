// CAL-일정사본맞추기(S86-06): 사업영역 '주요 일정' 행(app_project_milestones)은 구글 일정의 사본(제목·시작)이다.
// 일정 창·끌기로 일정을 고쳐도 사본이 그대로면 홈 '다가오는 일'(D-숫자)·사업영역 목록이 옛 제목·옛 날짜를 보인다.
// 여기는 순수 계산만: 일정(Edge google-calendar normEvent 모양: id·calendarId·title·start·allDay·status)과 사본 행을 맞춘다.
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const stamp = (v) => { const t = Date.parse(v); return Number.isFinite(t) ? t : NaN; };

// 일정의 시작 시각(ISO). 종일은 그날 한국 0시, 시각이 없거나 읽을 수 없으면 null.
export function eventStartIso(event) {
  const start = String(event?.start ?? '');
  if (event?.allDay || DAY.test(start)) { const day = start.slice(0, 10); return DAY.test(day) ? new Date(`${day}T00:00:00+09:00`).toISOString() : null; }
  const t = stamp(start);
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}
const titleOf = (event) => String(event?.title ?? '').trim();

// 사본 행이 일정과 다른 칸만 {title?, start_at?}. 같거나 일정을 읽을 수 없으면 {}.
export function milestoneCopyPatch(row, event) {
  if (!row || !event || String(row.google_event_id ?? '') !== String(event.id ?? '')) return {};
  const patch = {}, title = titleOf(event), start = eventStartIso(event);
  if (title && row.title !== title) patch.title = title;
  if (start && stamp(row.start_at) !== stamp(start)) patch.start_at = start;
  return patch;
}

// 주요 일정 행들을 살아 있는 일정으로 맞춘다.
// live: 일정 id → 일정(읽은 것). gone: 지워졌거나 취소된 일정 id 모음. 일정 없이 만든 행(google_event_id 없음)과 못 읽은 일정의 행은 그대로.
// 돌려주는 {rows, patches}: rows는 화면에 쓸 행(제목·시작을 일정 것으로), patches는 사본에 저절로 고쳐 쓸 [{id, patch}].
export function liveMilestones(rows, live = new Map(), gone = new Set()) {
  const out = [], patches = [];
  for (const row of Array.isArray(rows) ? rows : []) {
    const eid = String(row?.google_event_id ?? '');
    if (!eid) { out.push(row); continue; }
    const event = live.get(eid);
    if (gone.has(eid) || event?.status === 'cancelled') continue;
    if (!event) { out.push(row); continue; }
    const patch = milestoneCopyPatch(row, event);
    if (Object.keys(patch).length) patches.push({id: row.id, patch});
    out.push({...row, ...patch});
  }
  return {rows: out, patches};
}
