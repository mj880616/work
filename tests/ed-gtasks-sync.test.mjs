// NOTE-노트편집기PC ③ 곁 고침: 구글 할 일을 읽는 도중 또 "구글에서 바뀜" 알림이 오면, 끝난 뒤 한 번 더 읽는다
// (알림 앞에 물은 낡은 읽기 결과가 지운 할 일을 놓치던 드문 어긋남. 시험 note-evernote.spec.mjs ①이 CI 반복 검사에서 120번에 한 번씩 실패했다).
import test from 'node:test';
import assert from 'node:assert/strict';
import {mountGtasks} from '../app/ed-gtasks.js';

// 부품이 알림을 듣는 자리(window·document)만 흉내 낸다.
globalThis.window = {addEventListener() {}, removeEventListener() {}};
globalThis.document = {addEventListener() {}, removeEventListener() {}, visibilityState: 'visible'};
const N = {list_item: 'li'};
function makeView() {
  const item = {type: 'li', attrs: {gtask: 'g1', checked: false}};
  const nodes = [[item, 5]];
  const state = {
    doc: {descendants(cb) { for (const [n, p] of nodes) if (cb(n, p) === false) break; }, nodeAt: p => (nodes.find(([, q]) => q === p) || [])[0] || null},
    get tr() {
      const tr = {doc: state.doc, meta: {}, setNodeMarkup(pos, _t, attrs) { const e = nodes.find(([, q]) => q === pos); if (e) e[0] = {type: 'li', attrs}; return tr; }, setMeta(k, v) { tr.meta[k] = v; return tr; }};
      return tr;
    },
  };
  return {view: {state, dispatch() {}}, item: () => nodes[0][0]};
}

test('읽는 도중 알림이 또 오면 끝난 뒤 한 번 더 읽고, 지운 할 일의 연결을 푼다', async () => {
  const {view, item} = makeView();
  const releases = [], asked = [];
  const provider = {
    // 첫 읽기는 구글 답이 늦게 온다(그 답은 아직 할 일이 있던 때의 것). 두 번째는 바로 답한다(이미 지워짐).
    pick: ids => { asked.push(ids); return asked.length === 1 ? new Promise(res => releases.push(() => res({tasks: [{id: 'g1', status: 'needsAction'}], gone: []}))) : Promise.resolve({tasks: [], gone: ['g1']}); },
  };
  const said = [];
  const part = mountGtasks({view, N, provider, say: t => said.push(t), makeCheckList() {}});
  const first = part.sync();
  const second = part.sync(); // 알림: 읽는 중
  assert.equal(second, first, '읽는 중에는 같은 읽기를 돌려준다');
  releases[0]();
  await first;
  await new Promise(r => setTimeout(r, 0));
  assert.equal(asked.length, 2, '끝난 뒤 한 번 더 읽는다');
  assert.equal(item().attrs.gtask, null, '지운 할 일은 연결이 풀린다');
  assert.ok(said.some(t => /삭제한 할 일 1개/.test(t)));
});

test('읽는 중 알림이 없으면 한 번만 읽는다', async () => {
  const {view} = makeView();
  let n = 0;
  const part = mountGtasks({view, N, provider: {pick: async () => { n++; return {tasks: [{id: 'g1', status: 'needsAction'}], gone: []}; }}, say() {}, makeCheckList() {}});
  await part.sync();
  await new Promise(r => setTimeout(r, 0));
  assert.equal(n, 1);
});
