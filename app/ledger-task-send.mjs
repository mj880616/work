// 요청 4696 2b(설계 docs/design/ledger-commitment-auto.md 7절): 서버 AI가 사용자가 쓴 기록에서 찾은 '우리가 상대에게 하기로 한 일'(보낼 줄 표
// app_ledger_task_outbox)을 있는 할 일 만들기 길(google-tasks)로 구글 할 일에 넣는다. 화면·버튼 없음. DOM 없음(rt·now만 받음, 단위 시험 tests/ledger-auto-model.test.mjs).
// - 무엇을 보낼지는 서버와 DB가 정한다: 통화·캘린더에서 나온 줄은 표가 거절하고, 적히는 것도 하루 5건까지다. 여기서도 종류를 한 번 더 본다.
// - 두 번 만들지 않는다: ① 줄을 먼저 잡는다(google_list_id에 'claim:시각:표'를 조건부로 적음 — 두 기기·두 탭이 함께 열려도 하나만) ② 잡은 뒤 구글 목록을
//   새로 읽어 같은 이름의 열린 할 일이 있으면 만들지 않고 잇는다 ③ 만든 답을 못 받으면 줄을 놓지 않고 5분 뒤 ②부터 다시 본다.
// - 사용자가 끝내거나 지운 할 일은 다시 만들지 않는다: 같은 이름으로 이미 보낸 줄이 있으면 새로 만들지 않는다. 기한이 다르면 새 회차로 본다.
// - 원래 글을 지웠으면 보내지 않고 줄을 취소한다. 하루에 만드는 것은 5건까지(며칠 만에 앱을 열어도 한꺼번에 쏟아지지 않게), 나머지는 다음 날.
// - 할 일 제목·글은 로그에 쓰지 않는다. 브라우저 저장소를 쓰지 않는다(상태는 서버 줄과 이 탭 메모리뿐).
import { createGoogleTask } from './quick-save.js';
import { noteTaskEntry, recordNoteTask } from './basket-note-tasks.js';

export const DAILY_MAX = 5;
export const CLAIM_MS = 5 * 60 * 1000;
const TABLE = '/rest/v1/app_ledger_task_outbox';
const NOTE_KINDS = Object.freeze(['basket', 'note', 'work']);
export const SEND_KINDS = Object.freeze([...NOTE_KINDS, 'meeting', 'org_update', 'project_update']);
const enc = encodeURIComponent;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const titleKey = v => String(v ?? '').toLowerCase().normalize('NFKC').replace(/[\s\p{P}\p{S}]+/gu, '');
const day = v => (/^\d{4}-\d{2}-\d{2}/.test(String(v ?? '')) ? String(v).slice(0, 10) : null);
// 같은 이름이면서 기한이 같거나 한쪽에 기한이 없으면 같은 일.
const sameWork = (row, title, due) => titleKey(title) === titleKey(row.title) && (!day(due) || !day(row.due_on) || day(due) === day(row.due_on));
export const claimAge = (value, now) => { const m = /^claim:(\d{10,16}):/.exec(String(value ?? '')); return m ? now - Number(m[1]) : null; };
export const sendable = (row, now) => !!row && UUID.test(String(row.id)) && SEND_KINDS.includes(row.source_kind) && UUID.test(String(row.source_id))
  && !!titleKey(row.title) && (row.google_list_id == null || (claimAge(row.google_list_id, now) ?? -1) >= CLAIM_MS);
export const taskNotes = row => [row.counterparty ? `상대: ${row.counterparty}` : '', row.quote ? `적어 둔 말: ${row.quote}` : ''].filter(Boolean).join('\n');
const koreanDayStart = now => new Date(Math.floor((now + 9 * 3600000) / 86400000) * 86400000 - 9 * 3600000).toISOString();

// 한 줄을 어떻게 할지(순수 판단). tasks = 방금 읽은 구글 할 일(열린 것 전부 + 최근 끝낸 것), sent = 이미 보낸 줄.
export function decide(row, tasks, sent) {
  const open = tasks.find(t => t?.id && t.status !== 'completed' && titleKey(t.title) === titleKey(row.title));
  if (open) return { act: 'link', task: open };
  const done = tasks.find(t => t?.id && t.status === 'completed' && sameWork(row, t.title, t.due));
  if (done) return { act: 'mark', taskId: done.id };
  const before = sent.find(s => s?.google_task_id && sameWork(row, s.title, s.due_on));
  return before ? { act: 'mark', taskId: before.google_task_id } : { act: 'create' };
}

// alive(): 아직 같은 사람의 로그인인가. 반환 {created, linked, cancelled, left} 또는 {off:true}(표가 아직 없음)·{skipped:true}.
export function createTaskSender({ rt, alive = () => true, now = () => Date.now(), nonce = () => Math.random().toString(36).slice(2, 12), onSent = () => {}, log = () => {} }) {
  let flight = null, off = false, again = false;
  const api = (path, options = {}) => rt.api(path, { singleFlight: false, expectedSessionEpoch: rt.session?.epoch?.() ?? null, ...options });
  const patch = async (id, where, body) => {
    const rows = await api(`${TABLE}?id=eq.${enc(id)}&status=eq.pending&${where}&select=id`, { method: 'PATCH', prefer: 'return=representation', body });
    return Array.isArray(rows) && rows.length === 1;
  };

  // 원래 기록: 지워졌나, 어디에 이어 붙일까.
  async function origin(row) {
    const id = enc(row.source_id);
    if (NOTE_KINDS.includes(row.source_kind)) {
      const rows = await api(`/rest/v1/app_notes?id=eq.${id}&select=id,deleted_at`);
      return { gone: !rows?.[0] || rows[0].deleted_at != null, links: [], note: row.source_id };
    }
    const [table, col, key] = row.source_kind === 'meeting' ? ['app_meetings', 'id', 'meeting_id']
      : row.source_kind === 'org_update' ? ['app_suborganization_updates', 'organization_id', 'organization_id'] : ['app_project_progress_updates', 'project_id', 'project_id'];
    const rows = await api(`/rest/v1/${table}?id=eq.${id}&select=${col}`);
    const target = rows?.[0]?.[col];
    return { gone: !rows?.[0], links: target ? [{ [key]: target }] : [], note: null };
  }
  const recordOnNote = async (note, task) => {
    if (!note) return;
    try { await recordNoteTask(note, noteTaskEntry(task, new Date(now())), { rt }); } catch { /* 이어 붙이기 실패는 할 일을 되돌리지 않는다 */ }
  };

  async function one(row, claim, tasks, sent, room) {
    const held = `google_list_id=eq.${enc(claim)}`;
    const release = () => patch(row.id, held, { google_list_id: null });
    const finish = (status, list, task) => patch(row.id, held, { status, google_list_id: list, google_task_id: task, done_at: new Date(now()).toISOString() });
    let from;
    try { from = await origin(row); } catch { await release(); return 'left'; }
    if (from.gone) { await finish('cancelled', null, null); return 'cancelled'; }
    const plan = decide(row, tasks, sent);
    if (plan.act === 'mark') { await finish('linked', '@default', plan.taskId); return 'linked'; }
    if (plan.act === 'link') {
      if (from.links.length) { try { await api('/functions/v1/google-tasks?action=link', { method: 'POST', body: { action: 'link', task_id: plan.task.id, links: from.links } }); } catch { /* 이미 있는 할 일이라 잇기는 덤 */ } }
      await recordOnNote(from.note, { taskListId: '@default', ...plan.task });
      await finish('linked', '@default', plan.task.id);
      return 'linked';
    }
    if (room <= 0) { await release(); return 'left'; }
    let made;
    try {
      made = await createGoogleTask({ title: row.title, notes: taskNotes(row), due: day(row.due_on), links: from.links, expectedSessionEpoch: rt.session?.epoch?.() ?? null }, rt);
    } catch (error) {
      // 서버가 '안 됐다'고 답한 것만 바로 놓는다. 답을 못 받았으면 만들어졌을 수 있어 잡은 채로 두고 5분 뒤 목록부터 다시 본다.
      if (error?.status >= 400 && error.status < 500) await release();
      return 'left';
    }
    if (made?.ok !== true || !made.task?.id) return 'left';
    const task = { ...made.task, taskListId: made.task.taskListId || '@default' };
    tasks.push({ ...task, title: row.title, due: row.due_on, status: 'needsAction' });
    try { await finish('sent', task.taskListId, task.id); } catch { /* 할 일은 생겼다. 줄은 잡힌 채로 두면 5분 뒤 목록에서 찾아 잇는다 */ }
    await recordOnNote(from.note, task);
    return 'created';
  }

  async function run() {
    const out = { created: 0, linked: 0, cancelled: 0, left: 0 };
    let rows;
    try { rows = await api(`${TABLE}?status=eq.pending&select=id,source_kind,source_id,title,counterparty,due_on,quote,google_list_id&order=created_at.asc,id.asc&limit=20`); }
    catch (error) { if (error?.status === 404) { off = true; return { off: true }; } throw error; }
    const ready = (Array.isArray(rows) ? rows : []).filter(r => sendable(r, now()));
    if (!ready.length) return { skipped: true };
    const today = await api(`${TABLE}?status=eq.sent&done_at=gte.${enc(koreanDayStart(now()))}&select=id&limit=${DAILY_MAX}`);
    let room = DAILY_MAX - (Array.isArray(today) ? today.length : DAILY_MAX);
    const claims = [];
    try {
      for (const row of ready) {
        if (!alive()) return { skipped: true };
        const claim = `claim:${now()}:${nonce()}`;
        const was = row.google_list_id == null ? 'google_list_id=is.null' : `google_list_id=eq.${enc(row.google_list_id)}`;
        if (await patch(row.id, was, { google_list_id: claim })) claims.push([row, claim]);
      }
      if (!claims.length) return { skipped: true };
      // 잡은 뒤에 새로 읽는다: 다른 기기가 방금 만든 할 일·답을 못 받은 앞 시도가 여기 보인다.
      const list = await api('/functions/v1/google-tasks?action=overview&pending_scope=all&completed_days=8');
      if (list?.connected === false || list?.needs_reconnect || list?.authorized === false || !Array.isArray(list?.tasks)) throw Object.assign(new Error('google_not_ready'), { quiet: true });
      const sent = await api(`${TABLE}?status=in.(sent,linked)&select=title,due_on,google_task_id&order=done_at.desc&limit=300`);
      const tasks = [...list.tasks];
      while (claims.length && alive()) {
        const [row, claim] = claims[0];
        const result = await one(row, claim, tasks, Array.isArray(sent) ? sent : [], room);
        claims.shift();
        out[result]++;
        if (result === 'created') room--;
      }
    } finally {
      // 시작하지 못한 줄은 놓아 다음에 바로 이어서 보낸다(만들기를 시작한 줄은 위에서 이미 빠졌거나 잡힌 채로 남는다).
      if (alive()) for (const [row, claim] of claims) { try { await patch(row.id, `google_list_id=eq.${enc(claim)}`, { google_list_id: null }); } catch { /* 5분 뒤 다시 잡힌다 */ } }
    }
    return out;
  }

  // 한 번에 하나만. 도는 동안 또 부르면 끝난 뒤 한 번 더.
  function send() {
    if (off || !alive()) return Promise.resolve({ skipped: true });
    if (flight) { again = true; return flight; }
    flight = run().then(out => { if (out.created || out.linked) onSent(out); return out; })
      .catch(error => { if (!error?.quiet) log(`ledger_task_send_failed:${Number(error?.status) || 0}`); return { failed: true }; })
      .finally(() => { flight = null; if (again) { again = false; void send(); } });
    return flight;
  }
  return { send, reset() { off = false; again = false; } };
}
