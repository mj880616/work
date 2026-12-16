// CI-초안관련만·CI-main연속merge(2026-12-09 사용자 결정, 요청 #3852 1·4번).
// 1번: 초안(draft) PR은 관련 시험만, 전체는 준비됨 때 한 번(초안 동안 미룬 결과 칸은 통과로 보이지 않게 '대기' 실패).
// 4번: main에 연달아 merge하면 돌던 시험은 끝까지, 기다리는 것은 가장 새 커밋 하나만(밤 정기·수동은 밀리지 않음).
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {CONCURRENCY_CANCEL, CONCURRENCY_GROUP, MAX_SHARDS, concurrencyFor, planOutputLines, prPlan, simulateConcurrency} from '../scripts/ci/e2e-select.mjs';

const wf = readFileSync(new URL('../.github/workflows/app-e2e-check.yml', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const full = (over = {}) => ({mode: 'full', specs: [], visual: true, shards: MAX_SHARDS, ...over});
const some = {mode: 'some', specs: ['tests/app-e2e/a.spec.mjs', 'tests/app-e2e/b.spec.mjs'], shards: 2};

test('초안 + 전체 → 미룸(시험 칸 없음, deferred)', () => {
  const p = prPlan(full(), {draft: true});
  assert.equal(p.e2e, 'false');
  assert.equal(p.full, 'false');
  assert.equal(p.deferred, 'true');
  assert.match(p.note, /준비됨/);
  // 사진 시험을 뺀 전체여도 초안이면 미룸.
  assert.equal(prPlan(full({visual: false, fullSpecs: ['tests/app-e2e/a.spec.mjs']}), {draft: true}).deferred, 'true');
});

test('준비됨 + 전체 → 전체(MAX_SHARDS갈래), 화면 파일이 없으면 사진 시험 뺀 목록', () => {
  const p = prPlan(full(), {draft: false});
  assert.deepEqual([p.e2e, p.full, p.deferred, p.specs], ['true', 'true', 'false', 'tests/app-e2e']);
  assert.deepEqual(JSON.parse(p.shards), Array.from({length: MAX_SHARDS}, (_, i) => i + 1));
  const narrow = prPlan(full({visual: false, fullSpecs: ['tests/app-e2e/a.spec.mjs', 'tests/app-e2e/b.spec.mjs']}), {draft: false});
  assert.equal(narrow.specs, 'tests/app-e2e/a.spec.mjs tests/app-e2e/b.spec.mjs');
  assert.equal(narrow.full, 'true');
  assert.throws(() => prPlan(full({visual: false, fullSpecs: []}), {draft: false}), /비었음/);
});

test('초안 + 관련 → 관련 시험 그대로(준비됨과 같은 판정)', () => {
  const d = prPlan(some, {draft: true});
  const r = prPlan(some, {draft: false});
  assert.deepEqual([d.e2e, d.full, d.deferred, d.specs, d.shards], ['true', 'false', 'false', 'tests/app-e2e/a.spec.mjs tests/app-e2e/b.spec.mjs', '[1,2]']);
  for (const k of ['e2e', 'full', 'deferred', 'specs', 'shards']) assert.equal(d[k], r[k], k);
});

test('시험 없음은 초안이든 아니든 없음, 모르는 모드는 실패', () => {
  for (const draft of [true, false]) assert.deepEqual(['e2e', 'deferred'].map(k => prPlan({mode: 'none', specs: []}, {draft})[k]), ['false', 'false']);
  assert.throws(() => prPlan({mode: 'odd'}, {draft: false}), /unknown/);
  assert.equal(planOutputLines(prPlan(full(), {draft: true})), 'e2e=false\nfull=false\ndeferred=true\nshards=[1]\nspecs=\n');
});

test('workflow: 초안 판단은 prPlan 한 곳, 시험 칸은 초안이어도 돌 수 있고 결과 칸은 미룸을 실패로 본다', () => {
  assert.match(wf, /node scripts\/ci\/e2e-select\.mjs --plan \/tmp\/e2e-select\.json "\$PR_DRAFT" "\$GITHUB_OUTPUT"/);
  assert.match(wf, /PR_DRAFT: \$\{\{ github\.event\.pull_request\.draft \}\}/);
  assert.match(wf, /types: \[opened, synchronize, reopened, ready_for_review\]/);
  assert.match(wf, /deferred: \$\{\{ steps\.decide\.outputs\.deferred \}\}/);
  // 결과 칸 이름은 그대로(필수 검사), 늘 돌고(always), 미룸이면 exit 1.
  const agg = wf.slice(wf.indexOf('\n  browser-e2e:\n'));
  assert.match(agg, /^    if: always\(\)\n/m);
  assert.match(agg, /if \[ "\$E2E_DEFERRED" = "true" \]; then\n.*대기.*\n\s+exit 1/);
  assert.ok(agg.indexOf('"$E2E_DEFERRED" = "true"') < agg.indexOf('"$E2E_NEEDED" = "false"'), '미룸 확인이 불필요(성공)보다 먼저');
  assert.doesNotMatch(wf, /pull_request\.draft == false/);
});

test('concurrency: workflow 글과 계산 사본이 같다', () => {
  assert.ok(wf.includes(`concurrency:\n  group: ${CONCURRENCY_GROUP}\n  cancel-in-progress: ${CONCURRENCY_CANCEL}\n`));
  assert.deepEqual(concurrencyFor({event: 'push', ref: 'refs/heads/main', runId: 1}), {group: 'App browser E2E check-refs/heads/main', cancelInProgress: false});
  assert.deepEqual(concurrencyFor({event: 'pull_request', prNumber: 7, ref: 'refs/pull/7/merge', runId: 2}), {group: 'App browser E2E check-7', cancelInProgress: true});
  assert.equal(concurrencyFor({event: 'schedule', ref: 'refs/heads/main', runId: 3}).group, 'App browser E2E check-3');
  assert.equal(concurrencyFor({event: 'workflow_dispatch', ref: 'refs/heads/main', runId: 4}).group, 'App browser E2E check-4');
});

test('main push 연속: 돌던 것은 끝까지, 사이 것은 빠지고 가장 새 것만, 밤 정기는 밀리지 않음', () => {
  const push = (id) => ({start: {id, event: 'push', ref: 'refs/heads/main', runId: id}});
  const r = simulateConcurrency([
    push('p1'), push('p2'), push('p3'),
    {start: {id: 's1', event: 'schedule', ref: 'refs/heads/main', runId: 's1'}},
    push('p4'),
    {finish: 'p1'},
  ]);
  assert.deepEqual(r.ran, ['p1', 's1', 'p4']);
  assert.deepEqual(r.cancelled, ['p2', 'p3']);
  // PR은 새 push가 옛 실행을 바로 취소한다(그대로).
  const pr = id => ({start: {id, event: 'pull_request', prNumber: 9, runId: id}});
  assert.deepEqual(simulateConcurrency([pr('a'), pr('b')]), {ran: ['a', 'b'], cancelled: ['a']});
});
