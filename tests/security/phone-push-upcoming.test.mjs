// FORGETWORK ④-b(요청 4411, 설계 docs/design/forget-work-repurpose.md 4절): 아침 예약(slot=morning)이 '다가오는 것'(내일 업무 일정 준비·곧 기한 할 일)을
// 기기 주인 자기 Google 연결로 읽어 폰 알림 한 통(종류 morning)으로 보낸다. 사용자 결정(12/14): 하루 전 아침·업무 달력만·반복/하루 종일 빼기·일정 제목까지 보이기.
// 네트워크 없음, 모두 지어낸 값(가상 이름만).
import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
const H = await import('../../supabase/functions/phone-push/handler.ts');
const U = await import('../../supabase/functions/phone-push/upcoming.ts');
const M = await import('../../app/forget-upcoming-model.mjs');
const RC = await import('../../app/report-calendar.mjs');

const SB = 'https://synthetic.supabase.test', SERVICE = 'synthetic-service-role-key', SECRET = 'synthetic-phone-push-cron-secret-0123456789';
const WS = 'a0000000-0000-4000-8000-000000000001', WS2 = 'a0000000-0000-4000-8000-000000000002';
const USER = 'b0000000-0000-4000-8000-000000000001', USER2 = 'b0000000-0000-4000-8000-000000000002';
const FN = 'https://synthetic.supabase.test/functions/v1/phone-push';
const {privateKey} = generateKeyPairSync('rsa', {modulusLength: 2048});
const SA = JSON.stringify({type: 'service_account', project_id: 'web2-phone-test', client_email: 'push-sender@web2-phone-test.iam.gserviceaccount.com', private_key: privateKey.export({type: 'pkcs8', format: 'pem'})});
const reply = (status, body) => new Response(body === undefined ? null : JSON.stringify(body), {status, headers: {'Content-Type': 'application/json'}});

const MORNING = Date.parse('2026-12-16T23:03:00Z'); // 12/17 08:03 KST → 내일 = 12/18
const TOMORROW = '2026-12-18';
const at = (day, hm) => `${day}T${hm}:00+09:00`;
const CALS = [{id: 'cal-work', summary: '업무 달력'}, {id: 'cal-home', summary: '집'}, {id: 'me@example.test', summary: '나', primary: true}];
const EVENTS = {
  'cal-work': [
    {id: 'ev-b', summary: '가상공사 3차 본교섭', start: {dateTime: at(TOMORROW, '14:00')}},
    {id: 'ev-a', summary: '가상지부 간담회', start: {dateTime: at(TOMORROW, '10:00')}},
    {id: 'ev-allday', summary: '하루 종일', start: {date: TOMORROW}},
    {id: 'ev-rec_20261218', summary: '주간 회의', recurringEventId: 'ev-rec', start: {dateTime: at(TOMORROW, '09:00')}},
    {id: 'ev-cancel', summary: '취소됨', status: 'cancelled', start: {dateTime: at(TOMORROW, '11:00')}},
    {id: 'ev-off', summary: '알림 끈 일정', start: {dateTime: at(TOMORROW, '16:00')}},
    {id: 'ev-late', summary: '모레 일정', start: {dateTime: at('2026-12-19', '00:30')}},
  ],
  'cal-home': [{id: 'ev-home', summary: '집 일정', start: {dateTime: at(TOMORROW, '08:00')}}],
};
const TASKS = [
  {id: 't-old', title: '가상 비교표', due: `${TOMORROW}T00:00:00.000Z`, updated: '2026-12-10T01:00:00Z', status: 'needsAction'},
  {id: 't-new', title: '방금 만든 할 일', due: `${TOMORROW}T00:00:00.000Z`, updated: '2026-12-16T01:00:00Z', status: 'needsAction'},
  {id: 't-other', title: '모레 기한', due: '2026-12-19T00:00:00.000Z', updated: '2026-12-01T01:00:00Z', status: 'needsAction'},
];
const OFF_MARK = `o:${U.idKey('ev-off')}:${TOMORROW}`;

function harness({now = MORNING, prefs = null, view = {report_calendar: '업무 달력', upcoming_done: [OFF_MARK]}, log = [], conn = true, google = {}, fcm = true, two = false} = {}) {
  const state = {log: structuredClone(log), fcm: [], rest: [], google: []};
  const fetcher = async (url, init = {}) => {
    const u = new URL(url), method = init.method ?? 'GET', headers = new Headers(init.headers);
    if (u.origin === 'https://oauth2.googleapis.com') {
      const p = new URLSearchParams(init.body || '');
      if (p.get('grant_type') === 'refresh_token') { state.google.push({refresh: p.get('refresh_token')}); return reply(200, {access_token: 'ya29.user-' + p.get('refresh_token')}); }
      return reply(200, {access_token: 'ya29.synthetic'});
    }
    if (u.origin === 'https://fcm.googleapis.com') { state.fcm.push(JSON.parse(init.body)); return reply(200, {name: 'projects/x/messages/1'}); }
    if (u.origin === 'https://www.googleapis.com' || u.origin === 'https://tasks.googleapis.com') {
      const tok = headers.get('authorization');
      state.google.push({path: u.pathname, tok, q: Object.fromEntries(u.searchParams)});
      if (google.fail && tok?.includes(google.fail)) return reply(500, {});
      if (u.pathname.endsWith('/calendarList')) return reply(200, {items: CALS});
      const m = /^\/calendar\/v3\/calendars\/([^/]+)\/events$/.exec(u.pathname);
      if (m) return reply(200, {items: EVENTS[decodeURIComponent(m[1])] ?? []});
      if (u.pathname === '/tasks/v1/lists/@default/tasks' || u.pathname === '/tasks/v1/lists/%40default/tasks') return reply(200, {items: TASKS});
      throw new Error('unexpected google ' + u.pathname);
    }
    assert.equal(u.origin, SB);
    assert.equal(headers.get('authorization'), 'Bearer ' + SERVICE);
    const table = u.pathname.slice('/rest/v1/'.length), q = u.searchParams, body = init.body ? JSON.parse(init.body) : undefined;
    state.rest.push({method, table, select: q.get('select'), q: u.search});
    const eq = k => q.get(k)?.startsWith('eq.') ? decodeURIComponent(q.get(k).slice(3)) : null;
    if (table === 'app_push_log' && method === 'DELETE') return reply(200, []);
    if (table === 'app_push_log' && method === 'GET') {
      let rows = state.log.filter(r => r.workspace_id === eq('workspace_id'));
      if (eq('kind')) rows = rows.filter(r => r.kind === eq('kind'));
      if (eq('ref_key')) rows = rows.filter(r => r.ref_key === eq('ref_key'));
      return reply(200, rows);
    }
    if (table === 'app_push_log' && method === 'POST') {
      for (const k of Object.keys(body)) assert.ok(['workspace_id', 'kind', 'ref_key', 'day', 'status'].includes(k), '기록에는 제목·개수가 없다: ' + k);
      state.log.push(body);
      return reply(201);
    }
    if (table === 'app_push_devices' && method === 'GET') {
      const all = [{id: 'c0000000-0000-4000-8000-0000000000a1', workspace_id: WS, fcm_token: 'devTokenAAAA_bbbb:cccc-000111'},
        ...(two ? [{id: 'c0000000-0000-4000-8000-0000000000a2', workspace_id: WS2, fcm_token: 'devTokenBBBB_cccc:dddd-222333'}] : [])];
      const ws = eq('workspace_id'); return reply(200, ws ? all.filter(d => d.workspace_id === ws) : all);
    }
    if (table === 'app_workspace_members') { const ws = eq('workspace_id'); return reply(200, ws === WS ? [{user_id: USER}] : ws === WS2 ? [{user_id: USER2}] : []); }
    if (table === 'app_profiles') {
      assert.equal(method, 'GET');
      assert.equal(q.get('select'), 'notify_prefs,report_calendar:view_prefs->report_calendar,upcoming_done:view_prefs->upcoming_done', '화면 기억은 두 칸만');
      return reply(200, [{notify_prefs: prefs, report_calendar: view.report_calendar, upcoming_done: view.upcoming_done}]);
    }
    if (table === 'app_google_calendar_connections') {
      assert.equal(method, 'GET', '연결 행에는 쓰지 않는다');
      const uid = eq('user_id');
      assert.ok(uid === USER || uid === USER2, '기기 주인 자기 연결만');
      if (!conn) return reply(200, []);
      return reply(200, [{user_id: uid, calendar_ids: ['cal-work', 'cal-home'], access_token: null, refresh_token: 'rt-' + uid.slice(-2), token_expires_at: null}]);
    }
    if (table === 'public_policy_drive_config') return reply(200, [{google_client_id: 'cid', google_client_secret: 'csecret'}]);
    throw new Error('unexpected ' + method + ' ' + table);
  };
  const env = n => ({SUPABASE_URL: SB, SUPABASE_SERVICE_ROLE_KEY: SERVICE, PHONE_PUSH_CRON_SECRET: SECRET, ...(fcm ? {FCM_SERVICE_ACCOUNT_JSON: SA} : {})})[n];
  const logs = [];
  const handler = H.createPhonePushHandler({env, fetch: fetcher, now: () => now, log: (code, d) => logs.push({code, ...(d ?? {})})});
  const cron = (slot = 'morning') => handler(new Request(`${FN}?action=run&slot=${slot}`, {method: 'POST', headers: {'Content-Type': 'application/json', 'x-phone-push-cron-secret': SECRET}, body: '{}'}));
  return {cron, state, logs};
}

test('아침: 업무 달력의 내일 일정(반복·하루 종일·취소·알림 끔 뺌) + 곧 기한 할 일 수 → 한 통, 기록은 종류·열쇠·상태만', async () => {
  const h = harness();
  const out = await (await h.cron()).json();
  assert.equal(out.sent, 1);
  assert.deepEqual(out.morning, {sent: 1, held: 0, off: 0, none: 0, failed: 0});
  assert.equal(h.state.fcm.length, 1);
  const msg = h.state.fcm[0].message;
  assert.equal(msg.token, 'devTokenAAAA_bbbb:cccc-000111');
  assert.equal(msg.data.kind, 'morning');
  assert.equal(msg.data.title, '내일 10:00 가상지부 간담회 외 1 · 곧 기한 할 일 1', '사용자 결정: 일정 제목까지 보이기, 할 일은 개수만');
  assert.equal(msg.data.open, `/work/app/?view=basket&pane=todo&notice=morning.${encodeURIComponent('up:2026-12-17')}`);
  assert.equal(msg.data.body, undefined, '본문 없음');
  assert.doesNotMatch(JSON.stringify(h.state.fcm), /가상 비교표|집 일정|주간 회의|하루 종일|알림 끈 일정/, '할 일 제목·다른 달력·뺀 일정은 싣지 않음');
  assert.deepEqual(h.state.log.map(l => [l.workspace_id, l.kind, l.ref_key, l.day, l.status]), [[WS, 'morning', 'up:2026-12-17', '2026-12-17', 'sent']]);
  assert.doesNotMatch(JSON.stringify(out) + JSON.stringify(h.logs), /가상|간담회|ya29|rt-/, '응답·로그에 제목·토큰 없음');
  // 읽기: 업무 달력 하나만, 내일 하루 창, 그 사람 토큰.
  const evReads = h.state.google.filter(g => g.path?.includes('/events'));
  assert.deepEqual(evReads.map(g => decodeURIComponent(g.path.split('/')[4])), ['cal-work']);
  assert.equal(evReads[0].q.timeMin, '2026-12-17T15:00:00.000Z');
  assert.equal(evReads[0].q.timeMax, '2026-12-18T15:00:00.000Z');
  assert.equal(evReads[0].q.singleEvents, 'true');
  assert.ok(h.state.google.filter(g => g.path).every(g => g.tok === 'Bearer ya29.user-rt-01'), '기기 주인 자기 연결 토큰만');
  assert.ok(h.state.rest.every(r => !(r.table === 'app_google_calendar_connections' && r.method !== 'GET')), '연결 행에 다시 쓰지 않음');
});

test('업무 달력 이름이 없으면 고른 달력 전부(화면과 같은 규칙)', async () => {
  const h = harness({view: {report_calendar: null, upcoming_done: null}});
  await h.cron();
  assert.equal(h.state.fcm[0].message.data.title, '내일 08:00 집 일정 외 3 · 곧 기한 할 일 1');
});

test('하루 한 번: 같은 날 다시 돌면 Google도 안 읽고 안 보낸다', async () => {
  const h = harness();
  await h.cron();
  const again = harness({log: h.state.log});
  await again.cron();
  assert.equal(again.state.fcm.length, 0);
  assert.equal(again.state.google.length, 0);
});

test('끈 사람(kinds.morning=false)은 Google을 읽지도 보내지도 않는다. 조용한 시간이면 held_quiet만 남긴다', async () => {
  const off = harness({prefs: {kinds: {morning: false}}});
  const o = await (await off.cron()).json();
  assert.equal(o.morning.off, 1); assert.equal(off.state.fcm.length, 0); assert.equal(off.state.google.length, 0); assert.equal(off.state.log.length, 0);
  const quiet = harness({prefs: {quiet: {from: '07:00', to: '09:00'}}});
  await quiet.cron();
  assert.equal(quiet.state.fcm.length, 0);
  assert.deepEqual(quiet.state.log.map(l => l.status), ['held_quiet']);
});

test('Google을 잇지 않았거나 줄이 없으면 보내지도 적지도 않는다', async () => {
  const none = harness({conn: false});
  const n = await (await none.cron()).json();
  assert.equal(n.morning.none, 1); assert.equal(none.state.fcm.length, 0); assert.equal(none.state.log.length, 0);
  const empty = harness({now: Date.parse('2026-12-17T23:03:00Z')}); // 내일 = 12/19 → 일정 ev-late 00:30 하나뿐
  await empty.cron();
  assert.equal(empty.state.fcm[0].message.data.title, '내일 00:30 모레 일정 · 곧 기한 할 일 1');
});

test('한 작업공간의 Google 읽기가 실패해도 다음 작업공간은 보낸다(로그는 단계 코드만)', async () => {
  const h = harness({two: true, google: {fail: 'rt-01'}});
  const out = await (await h.cron()).json();
  assert.equal(out.morning.failed, 1); assert.equal(out.morning.sent, 1);
  assert.deepEqual(h.state.fcm.map(f => f.message.token), ['devTokenBBBB_cccc:dddd-222333']);
  assert.deepEqual(h.logs.map(l => l.code), ['morning_push_failed']);
  assert.deepEqual(h.logs[0], {code: 'morning_push_failed', stage: 'google_failed'});
});

test('FCM 비밀값이 없으면 아침 예약은 아무것도 읽지 않는다. 다른 예약은 아침 알림을 보내지 않는다', async () => {
  const h = harness({fcm: false});
  await h.cron();
  assert.equal(h.state.google.length, 0); assert.ok(h.state.rest.every(r => r.table !== 'app_google_calendar_connections'));
  const ev = harness();
  await ev.cron('evening').catch(() => {});
  assert.ok(ev.state.rest.every(r => r.table !== 'app_google_calendar_connections'), '저녁 예약은 Google 연결을 읽지 않음');
});

test('화면 규칙(app/forget-upcoming-model.mjs)과 같은 열쇠·달력 이름·곧 기한 판정', () => {
  for (const id of ['ev-a', 'abc_20261218T010000Z', '가상', '']) assert.equal(U.idKey(id), M.idKey(id));
  assert.equal(U.calendarKey('  업무   달력 '), RC.calendarKey('  업무   달력 '));
  assert.ok(U.isMarked([M.doneKey('d', 'ev-a', TOMORROW)], 'ev-a', TOMORROW), '화면이 남긴 [준비됨] 열쇠를 서버가 알아봄');
  // 곧 기한: 화면은 아침(오늘 = 12/17)에 내일 기한 할 일을 같은 기준으로 고른다.
  const now = new Date(MORNING);
  assert.deepEqual(M.dueSoonTasks(TASKS, {now}).map(t => t.id), ['t-old']);
  assert.equal(U.dueSoonCount(TASKS, TOMORROW), 1);
  // 일정: 화면 모양(google-calendar normEvent)으로 바꿔 같은 일정을 고르는지.
  const norm = EVENTS['cal-work'].map(e => ({id: e.id, title: e.summary, start: e.start.dateTime || e.start.date, allDay: !!e.start.date, recurring: !!e.recurringEventId, status: e.status, calendarName: '업무 달력'}));
  const screen = M.prepEvents(norm, {now, calName: '업무 달력', marks: [OFF_MARK]}).filter(x => x.day === TOMORROW).map(x => x.id);
  assert.deepEqual(U.prepEvents(EVENTS['cal-work'], TOMORROW, U.readMarks([OFF_MARK], '2026-12-17')).map(x => x.id), screen);
});

test('제목 한 줄: 긴 제목은 자르고, 할 일만 있으면 "내일 기한 할 일 n"', () => {
  assert.equal(U.morningTitle([], 0), null);
  assert.equal(U.morningTitle([], 2), '내일 기한 할 일 2');
  const long = '가'.repeat(60);
  assert.equal(U.morningTitle([{id: 'x', at: Date.parse(at(TOMORROW, '09:05')), title: long}], 0), `내일 09:05 ${'가'.repeat(39)}…`);
  assert.deepEqual(U.pickCalendars(CALS, ['primary', 'cal-work'], '나'), ['primary']);
  assert.deepEqual(U.pickCalendars(CALS, null, ''), ['primary']);
});
