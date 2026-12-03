// LOCK-전용노트(선택지 B): 통화·텔레그램에서 온 줄만 모으는 전용 노트는 꼬리 글자와 무관하게 구조로 잠긴다. 값은 모두 합성.
// feature-lock.js noteHidden 한 곳의 판정과, 줄을 전용 노트로만 보내는 길(family-note-send.js addLine origin)을 지킨다.
import test from 'node:test';
import assert from 'node:assert/strict';

const listeners = [];
globalThis.window = globalThis.window || {};
window.addEventListener = (n, f) => listeners.push([n, f]);
window.removeEventListener = () => {};
window.dispatchEvent = () => true;
globalThis.document = globalThis.document || {addEventListener() {}, removeEventListener() {}, hidden: false, visibilityState: 'visible', activeElement: null};
globalThis.CustomEvent = globalThis.CustomEvent || class { constructor(type, init) { this.type = type; this.detail = init?.detail; } };
let features = ['telegram'];
window.KPTURuntime = {api: async path => {
  if (path.includes('app_lock_note_folders')) return {folders: [], covered: [], top_names: []};
  if (path.includes('app_lock_read')) return {has_pin: true, features, relock: '5m', left: 5, blocked_until: null};
  return null;
}};
const lock = await import('../app/feature-lock.js');
const origin = kind => ({id: 'o', metadata: {lock_origin_list: kind}});
const plain = {id: 'p', metadata: {family_list: true}};

test('전용 노트: 통화·텔레그램을 잠그고 안 풀었으면 가려지고, 풀면 보인다', async () => {
  features = ['telegram'];
  await lock.refresh();
  assert.equal(lock.noteHidden(origin('family')), true);
  assert.equal(lock.noteHidden(origin('work')), true);
  assert.equal(lock.noteHidden(plain), false, '보통 노트는 그대로');
  assert.equal(lock.noteHidden(null), false);
  assert.equal(lock.originNotesHidden(), true);
  lock.markOpen({thenGo: false});
  assert.equal(lock.noteHidden(origin('family')), false);
});

test('전용 노트: 통화만 잠가도 가려진다(둘 중 하나)', async () => {
  features = ['calls'];
  for (const [n, f] of listeners) if (n === 'kptu:session-changed') f(); // 앞 시험에서 푼 상태를 다시 잠금으로
  await lock.refresh();
  assert.equal(lock.noteHidden(origin('work')), true);
});

test('전용 노트: 잠금을 안 켠 사용자는 지금처럼 보인다 · 게시 메뉴는 늘 막는다', async () => {
  features = ['diary'];
  await lock.refresh();
  assert.equal(lock.noteHidden(origin('family')), false);
  assert.equal(lock.originNotesHidden(), false);
  assert.equal(lock.noteInLockedFolder(origin('family')), true);
  assert.equal(lock.noteInLockedFolder(plain), false);
});

// ── 줄을 보내는 길: 통화·텔레그램 줄은 [업무 노트에]·[가족 노트에]를 눌러도 전용 노트로만 ──
const calls = [];
const fakeRt = ({dedicated = [], ordinary = []} = {}) => ({
  context: {read: () => ({workspace: {id: 'w1'}})},
  api: async (path, opts = {}) => {
    calls.push({path, method: opts.method || 'GET', body: opts.body});
    if (opts.method === 'POST' && path.startsWith('/rest/v1/app_notes')) return [{id: 'new-note', ...opts.body}];
    if (opts.method === 'PATCH') return [{id: 'o1', updated_at: '2026-12-03T00:00:00Z', ...opts.body}];
    if (path.includes('app_notes?id=eq.')) return [{id: path.match(/id=eq\.([a-z0-9]+)/)[1], title: '전용', doc: null, raw_text: '', updated_at: '2026-12-02T00:00:00Z', ai_export_allowed: false}];
    if (path.includes('lock_origin_list')) return dedicated;
    if (path.includes('family_list') || path.includes('work_list')) return ordinary;
    return [];
  },
});
const sendMod = await import('../app/family-note-send.js').catch(error => ({error}));

test('통화·텔레그램 줄: 전용 노트가 없으면 처음 한 번 만든다(가족용은 AI 제외, 보통 잊지 말기 노트는 건드리지 않음)', async () => {
  assert.ok(!sendMod.error, String(sendMod.error));
  calls.length = 0;
  const sent = await sendMod.addLine(fakeRt(), {kind: 'family', line: '☐ 지어낸 약속 (텔레그램 12/1)', origin: 'telegram'});
  assert.equal(sent.noteId, 'new-note');
  const made = calls.find(c => c.method === 'POST');
  assert.equal(made.body.metadata.lock_origin_list, 'family');
  assert.equal(made.body.ai_export_allowed, false);
  assert.equal(made.body.metadata.family_list, undefined, '보통 잊지 말기 노트 표시가 붙지 않는다');
  assert.match(made.body.title, /통화·텔레그램/);
});

test('통화·텔레그램 줄: 전용 노트가 있으면 그 노트 끝에 더한다 · 꼬리가 없어도 같다', async () => {
  calls.length = 0;
  const sent = await sendMod.addLine(fakeRt({dedicated: [{id: 'o1', metadata: {lock_origin_list: 'work'}}], ordinary: [{id: 'p1', metadata: {work_list: true}}]}), {kind: 'work', line: '☐ 꼬리 없는 줄', origin: 'call'});
  assert.equal(sent.noteId, 'o1');
  const patch = calls.find(c => c.method === 'PATCH');
  assert.ok(patch.path.includes('id=eq.o1'));
  assert.ok(!calls.some(c => c.method === 'PATCH' && c.path.includes('id=eq.p1')), '보통 업무 노트는 쓰지 않는다');
});

test('통화·텔레그램이 아닌 줄은 지금처럼 보통 노트로', async () => {
  calls.length = 0;
  await sendMod.addLine(fakeRt({ordinary: [{id: 'p1', metadata: {family_list: true}, ai_export_allowed: false}]}), {kind: 'family', line: '☐ 지어낸 일 (업데이트 12/1)', origin: ''});
  assert.ok(!calls.some(c => c.path.includes('lock_origin_list')), '전용 노트를 읽지도 않는다');
});
