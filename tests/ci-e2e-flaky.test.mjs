// CI-흔들림막기 ②: 다시 돌려 통과한 시험 = 흔들림을 찾는 판단(scripts/ci/e2e-flaky.mjs)과 기록 규칙.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {findFlaky, parseFailedTests, planRecords, shardKey, safeTitle, parseLedger, TITLE_PREFIX} from '../scripts/ci/e2e-flaky.mjs';

// 실제 실행(앞 시도 갈래 9/24)의 로그 일부. 시험 이름만 들어 있다.
const realLog = readFileSync(new URL('./ci-fixtures/e2e-failed-shard-log.txt', import.meta.url), 'utf8');
const lineFor = (file, line, title) => `    [chromium] › tests/app-e2e/${file}:${line}:5 › ${title} \n`;
const logWith = (...fails) => `##[notice]  ${fails.length} failed\n${fails.join('')}  100 passed (5m)\n`;
const job = (name, conclusion, log = '') => ({name, conclusion, failed: parseFailedTests(log)});

test('실제 로그: 실패 요약에서 파일:줄과 시험 이름만 뽑는다', () => {
  const failed = parseFailedTests(realLog);
  assert.deepEqual(failed.map(t => `${t.file}:${t.line}`), ['biz-week-current.spec.mjs:66', 'ui-keyboard-cover.spec.mjs:107']);
  assert.match(failed[1].title, /^홈 412: 업무일지 칸을 누르면/);
});

test('앞 시도에서 실패한 갈래가 다시 돌려 통과하면 그 시험이 흔들림', () => {
  const prev = {attempt: 1, jobs: [job('browser-e2e-shard (9/24)', 'failure', realLog), job('browser-e2e-shard (1/24)', 'success')]};
  const curr = {attempt: 2, jobs: [job('browser-e2e-shard (9/24)', 'success'), job('browser-e2e-shard (1/24)', 'success')]};
  const flaky = findFlaky(prev, curr);
  assert.deepEqual(flaky.map(t => `${t.file}:${t.line}`), ['biz-week-current.spec.mjs:66', 'ui-keyboard-cover.spec.mjs:107']);
  assert.deepEqual([flaky[0].prevAttempt, flaky[0].currAttempt], [1, 2]);
});

// 지금 간헐 실패 3개(ui-keyboard-cover:107, journal:2441, note-board-mindmap:296)가 서로 다른 실행·갈래에서 걸리는 모양(가짜 실행 자료).
test('간헐 실패 3개가 각 실행의 다시 돌리기에서 흔들림으로 잡힌다', () => {
  const cases = [
    ['ui-keyboard-cover.spec.mjs', 107, '홈 412: 업무일지 칸을 누르면 아래 탭이 숨고'],
    ['journal.spec.mjs', 2441, '업무일지 줄 끌어 옮기기'],
    ['note-board-mindmap.spec.mjs', 296, '마인드맵 가지 접기'],
  ];
  for (const [file, line, title] of cases) {
    const prev = {attempt: 1, jobs: [job('browser-e2e-shard (7/24)', 'failure', logWith(lineFor(file, line, title)))]};
    const curr = {attempt: 2, jobs: [job('browser-e2e-shard (7/24)', 'success')]};
    assert.deepEqual(findFlaky(prev, curr).map(t => `${t.file}:${t.line}`), [`${file}:${line}`], file);
  }
});

test('다시 돌려도 같은 시험이 또 실패하면 흔들림이 아니라 진짜 실패, 다른 시험만 통과했으면 그것만 흔들림', () => {
  const a = lineFor('a.spec.mjs', 10, 'A 시험');
  const b = lineFor('b.spec.mjs', 20, 'B 시험');
  const prev = {attempt: 1, jobs: [job('browser-e2e-shard (2/24)', 'failure', logWith(a, b))]};
  const curr = {attempt: 2, jobs: [job('browser-e2e-shard (2/24)', 'failure', logWith(a))]};
  assert.deepEqual(findFlaky(prev, curr).map(t => `${t.file}:${t.line}`), ['b.spec.mjs:20']);
});

test('이번 시도에 다시 돌지 않았거나 취소된 갈래, 이름이 풀리지 않은 취소 job은 판단하지 않는다', () => {
  const fail = job('browser-e2e-shard (3/24)', 'failure', logWith(lineFor('a.spec.mjs', 1, 'A')));
  assert.equal(shardKey('browser-e2e-shard (${{ matrix.shardIndex }}/${{ strategy.job-total }})'), null);
  assert.deepEqual(findFlaky({attempt: 1, jobs: [fail]}, {attempt: 2, jobs: []}), []);
  assert.deepEqual(findFlaky({attempt: 1, jobs: [fail]}, {attempt: 2, jobs: [job('browser-e2e-shard (3/24)', 'cancelled')]}), []);
  assert.deepEqual(findFlaky({attempt: 1, jobs: [{...fail, name: 'browser-e2e-shard (${{ matrix.shardIndex }}/24)'}]}, {attempt: 2, jobs: [job('browser-e2e-shard (3/24)', 'success')]}), []);
  // 앞 시도에서 실패하지 않은(성공·취소) 갈래는 대상이 아니다.
  assert.deepEqual(findFlaky({attempt: 1, jobs: [job('browser-e2e-shard (3/24)', 'cancelled')]}, {attempt: 2, jobs: [job('browser-e2e-shard (3/24)', 'success')]}), []);
});

const t1 = {file: 'a.spec.mjs', line: 10, title: 'A 시험'};
const url = id => `https://github.com/x/y/actions/runs/${id}`;

test('기록: 첫 관찰은 관찰 기록 이슈에 줄만, 다른 실행에서 두 번째면 시험 이슈를 연다', () => {
  const first = planRecords({flaky: [t1], runId: 1, runUrl: url(1), ledger: [], openIssues: {}});
  assert.deepEqual(first.map(a => a.type), ['ledger']);
  assert.match(first[0].body, /^흔들림 관찰: `a\.spec\.mjs:10` · A 시험 · 실행 1 https:\/\/github\.com\/x\/y\/actions\/runs\/1/);
  const ledger = first.map(a => a.body);
  const second = planRecords({flaky: [t1], runId: 2, runUrl: url(2), ledger, openIssues: {}});
  assert.deepEqual(second.map(a => a.type), ['ledger', 'issue-open']);
  assert.equal(second[1].title, `${TITLE_PREFIX}a.spec.mjs:10 A 시험`);
  assert.match(second[1].body, /두 번 걸렸습니다/);
});

test('기록: 같은 실행을 다시 처리해도 중복 없음, 이슈가 이미 열려 있으면 댓글로 횟수만', () => {
  const ledger = ['흔들림 관찰: `a.spec.mjs:10` · A 시험 · 실행 1 u', '흔들림 관찰: `a.spec.mjs:10` · A 시험 · 실행 2 u'];
  assert.deepEqual(planRecords({flaky: [t1], runId: 2, runUrl: url(2), ledger, openIssues: {}}), []);
  const third = planRecords({flaky: [t1], runId: 3, runUrl: url(3), ledger, openIssues: {[`${TITLE_PREFIX}a.spec.mjs:10 A 시험`]: 77}});
  assert.deepEqual(third.map(a => a.type), ['ledger', 'issue-comment']);
  assert.equal(third[1].number, 77);
  assert.match(third[1].body, /^흔들림 3번째 관찰\./);
  // 시험 이름이 다르면(다른 줄·다른 시험) 센 횟수를 합치지 않는다.
  const other = planRecords({flaky: [{...t1, line: 99}], runId: 3, runUrl: url(3), ledger, openIssues: {}});
  assert.deepEqual(other.map(a => a.type), ['ledger']);
  assert.equal(parseLedger(ledger).length, 2);
});

test('공개 글 안전: 멘션·역따옴표·제어 글자 제거, 길이 제한, 글 안에 시험 출력 없음', () => {
  assert.equal(safeTitle('a`b @user\n\tc'), 'a b @​user c');
  assert.equal(safeTitle('x'.repeat(400)).length, 150);
  const [a] = planRecords({flaky: [t1], runId: 1, runUrl: url(1), ledger: [], openIssues: {}});
  assert.doesNotMatch(a.body, /expect|Error|at \//);
});
