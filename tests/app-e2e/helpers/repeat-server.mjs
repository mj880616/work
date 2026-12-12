// HAB-홈·HAB-운동(요청 4184): '꾸준히' 표(app_repeat_tracks·app_repeat_checks·app_repeat_entries)를 흉내 내는 가짜 서버(시험 쪽 메모리).
// openHome의 beforeLoad로 설치한다. 날짜 기준은 openHome 기본 시계 2026-10-06(화). 가짜 이름·값만 쓴다.
const SB = 'https://xmlkxfjeagycwttklxjw.supabase.co';
export const REPEAT_TODAY = '2026-10-06';
export const repeatTrack = (id, name, extra = {}) => ({ id, name, shape: 'check', cadence: 'daily', per_week: null, weekdays: null, fields: {}, remind_at: null, in_review: false, sort: 0, archived_at: null, created_at: '2026-10-01T00:00:00Z', updated_at: '2026-10-01T00:00:00Z', ...extra });
export const repeatEntry = (id, trackId, day, kind, data, extra = {}) => ({ id, track_id: trackId, day, kind, data, estimated: false, source: 'app', memo: null, sort: 0, deleted_at: null, created_at: `${day}T01:00:00Z`, updated_at: `${day}T01:00:00Z`, ...extra });

// HAB-식사음주: foods = 영양 참고 표(app_food_ref) 가짜 줄, ai = 식사 사진 AI 가짜 답(body → {status, body} 또는 Promise) — 주면 ai-assist meal_photo만 받는다.
export function repeatServer(page, { tracks = [], checks = [], entries = [], hold = null, missing = false, foods = [], ai = null } = {}) {
  const state = { tracks: tracks.map(t => ({ ...t })), checks: checks.map(c => ({ num: null, minutes: null, memo: null, ...c })), entries: entries.map(e => ({ ...e })), calls: [], aiCalls: [] };
  let seq = 0;
  const install = async () => {
  if (ai) await page.route(SB + '/functions/v1/ai-assist', async route => {
    const body = route.request().postDataJSON?.() ?? null;
    if (body?.kind !== 'meal_photo') return route.fallback();
    state.aiCalls.push(body);
    const r = await ai(body);
    return route.fulfill({ status: r.status ?? 200, contentType: 'application/json', body: JSON.stringify(r.body) });
  });
  await page.route(SB + '/rest/v1/app_food_ref**', route => {
    const u = new URL(route.request().url()), q = decodeURIComponent((u.searchParams.get('name') || '').replace(/^ilike\./, '')).replace(/\*/g, '');
    state.calls.push({ path: u.pathname, method: route.request().method(), query: u.search, body: null });
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(foods.filter(f => f.name.includes(q)).slice(0, 8)) });
  });
  // HAB-모양바꾸기(요청 #4270): 서버 함수 app_repeat_track_reshape 흉내(migration 20261212213000과 같은 규칙).
  // 판(updated_at) 다르면 stale, 다른 모양 살아 있는 줄 n개를 trash로 확인 안 했으면 confirm(안 바뀜), 확인하면 휴지통 + 바꿈, restore_at이면 되살림.
  await page.route(SB + '/rest/v1/rpc/app_repeat_track_reshape', async route => {
    const b = route.request().postDataJSON?.() ?? {};
    state.calls.push({ path: '/rest/v1/rpc/app_repeat_track_reshape', method: 'POST', query: '', body: b });
    const ok = data => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(data) });
    const row = state.tracks.find(t => t.id === b.p_track_id);
    if (!row) return route.fulfill({ status: 403, contentType: 'application/json', body: '{"code":"42501","message":"REPEAT_TRACK_NOT_FOUND"}' });
    if (row.updated_at !== b.p_updated_at) return ok({ status: 'stale' });
    const other = state.entries.filter(e => e.track_id === row.id && !e.deleted_at && e.kind !== b.p_shape);
    if (other.length && b.p_trash !== other.length) return ok({ status: 'confirm', count: other.length });
    const at = new Date(Date.parse(row.updated_at) + 60000).toISOString();
    for (const e of other) e.deleted_at = at;
    Object.assign(row, { shape: b.p_shape, name: b.p_name, cadence: b.p_cadence, per_week: b.p_per_week, weekdays: b.p_weekdays, fields: b.p_fields || {}, updated_at: at });
    let restored = 0;
    if (b.p_restore_at) for (const e of state.entries) if (e.track_id === row.id && e.deleted_at === b.p_restore_at && e.kind === b.p_shape) { e.deleted_at = null; restored++; }
    return ok({ status: 'ok', track: { ...row }, trashed: other.length, trashed_at: other.length ? at : null, restored });
  });
  return page.route(SB + '/rest/v1/app_repeat_**', async route => {
    const req = route.request(), u = new URL(req.url()), p = u.pathname, m = req.method();
    const body = req.postDataJSON?.() ?? null;
    state.calls.push({ path: p, method: m, query: u.search, body });
    const ok = (data, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) });
    if (missing) return route.fulfill({ status: 404, contentType: 'application/json', body: '{"code":"PGRST205","message":"Could not find the table"}' });
    if (hold) await hold;
    const eq = k => (u.searchParams.getAll(k).find(v => v.startsWith('eq.')) || '').slice(3);
    if (p.endsWith('/app_repeat_tracks')) {
      if (m === 'GET') return ok(state.tracks);
      if (m === 'POST') { const row = repeatTrack('t' + (state.tracks.length + 1), body.name, { ...body }); delete row.workspace_id; state.tracks.push(row); return ok([row], 201); }
      if (m === 'PATCH') { const row = state.tracks.find(t => t.id === eq('id')); Object.assign(row, body); return ok([row]); }
    }
    if (p.endsWith('/app_repeat_checks')) {
      if (m === 'GET') return ok(state.checks);
      if (m === 'POST') { const row = { track_id: body.track_id, day: body.day, num: body.num ?? null, minutes: body.minutes ?? null, memo: body.memo ?? null }; state.checks.push(row); return ok([row], 201); }
      if (m === 'DELETE') { state.checks = state.checks.filter(c => !(c.track_id === eq('track_id') && c.day === eq('day'))); return ok(null, 204); }
      if (m === 'PATCH') { const row = state.checks.find(c => c.track_id === eq('track_id') && c.day === eq('day')); Object.assign(row, body); return ok([row]); }
    }
    if (p.endsWith('/app_repeat_entries')) {
      if (m === 'GET') return ok(state.entries.filter(e => !e.deleted_at));
      if (m === 'POST') {
        const row = repeatEntry('e' + (++seq), body.track_id, body.day, body.kind, body.data, { estimated: body.estimated ?? false });
        state.entries.push(row);
        if (!state.checks.some(c => c.track_id === body.track_id && c.day === body.day)) state.checks.push({ track_id: body.track_id, day: body.day, num: null, minutes: null, memo: null }); // 서버 트리거
        return ok([row], 201);
      }
      if (m === 'PATCH') { const row = state.entries.find(e => e.id === eq('id')); Object.assign(row, body, { updated_at: new Date().toISOString() }); return ok([row]); }
    }
    return ok([]);
  });
  };
  return { state, install };
}
