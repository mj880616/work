// CI-PR관련만(2026-12-18 사용자 결정): PR은 초안이든 준비됨이든 관련 시험만, 전체는 merge 줄(merge_group)에서 한 번.
// CI-main연속merge(2026-12-09 사용자 결정, 요청 #3852 4번): main에 연달아 merge하면 돌던 시험은 끝까지, 기다리는 것은 가장 새 커밋 하나만(밤 정기·수동은 밀리지 않음).
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {CONCURRENCY_CANCEL, CONCURRENCY_GROUP, MAX_SHARDS, concurrencyFor, planOutputLines, prPlan, simulateConcurrency} from '../scripts/ci/e2e-select.mjs';

const wf = readFileSync(new URL('../.github/workflows/app-e2e-check.yml', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const full = (over = {}) => ({mode: 'full', specs: [], visual: true, shards: MAX_SHARDS, ...over});
const some = {mode: 'some', specs: ['tests/app-e2e/a.spec.mjs', 'tests/app-e2e/b.spec.mjs'], shards: 2};

test('영향이 넓은 변경(full)도 PR에서는 관련 시험만 — 전체(tests/app-e2e 통째)로 가는 길이 없다', () => {
  const p = prPlan(full({related: ['tests/app-e2e/a.spec.mjs', 'tests/app-e2e/b.spec.mjs'], shards: 2}));
  assert.deepEqual([p.e2e, p.full, p.specs, p.shards], ['true', 'false', 'tests/app-e2e/a.spec.mjs tests/app-e2e/b.spec.mjs', '[1,2]']);
  assert.match(p.note, /merge 줄/);
  // 고른 시험이 비면 통과로 넘기지 않고 실패.
  assert.throws(() => prPlan(full({related: []})), /고른 시험이 없음/);
  assert.throws(() => prPlan({mode: 'some', specs: []}), /고른 시험이 없음/);
});

test('관련 → 고른 시험 그대로, 시험 없음 → 없음, 모르는 모드 → 실패', () => {
  const p = prPlan(some);
  assert.equal(planOutputLines(p), 'e2e=true\nfull=false\nshards=[1,2]\nspecs=tests/app-e2e/a.spec.mjs tests/app-e2e/b.spec.mjs\n');
  assert.equal(planOutputLines(prPlan({mode: 'none', specs: []})), 'e2e=false\nfull=false\nshards=[1]\nspecs=\n');
  assert.throws(() => prPlan({mode: 'odd'}), /unknown/);
});

test('workflow: PR 판단은 prPlan 한 곳, 초안인지 보지 않고 미룸(대기)도 없다', () => {
  assert.match(wf, /node scripts\/ci\/e2e-select\.mjs --plan \/tmp\/e2e-select\.json "\$GITHUB_OUTPUT"/);
  assert.match(wf, /types: \[opened, synchronize, reopened, ready_for_review\]/);
  assert.doesNotMatch(wf, /pull_request\.draft|PR_DRAFT|deferred|DEFERRED/);
  // 결과 칸 이름은 그대로(필수 검사), 늘 돈다(always).
  assert.match(wf.slice(wf.indexOf('\n  browser-e2e:\n')), /^    if: always\(\)\n/m);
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
