// OPS-main깨짐감시(2026-11-27): main 전체 화면 시험이 깨지면 'main 시험 깨짐' 이슈로 바로 알린다(scripts/ops/main-e2e-watch.mjs).
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {decide, failedSpecsFromLog, failureBody, greenBody, TITLE} from '../scripts/ops/main-e2e-watch.mjs';

const run = (over = {}) => ({id: 10, run_number: 7, head_branch: 'main', event: 'push', conclusion: 'failure', head_sha: 'abcdef1234567890', html_url: 'https://github.com/o/r/actions/runs/10', ...over});

test('결정: 가장 최근에 끝난 main 실행만 상태를 바꾼다', () => {
  assert.equal(decide({run: run(), latest: run(), openIssue: 0}), 'open');
  assert.equal(decide({run: run(), latest: run(), openIssue: 5}), 'comment');
  assert.equal(decide({run: run({conclusion: 'success'}), latest: run(), openIssue: 5}), 'close');
  assert.equal(decide({run: run({conclusion: 'success'}), latest: run(), openIssue: 0}), 'skip');
  // 밤 정기 실행도 main 상태다.
  assert.equal(decide({run: run({event: 'schedule'}), latest: run(), openIssue: 0}), 'open');
  // 늦게 끝난 옛 실행은 더 새 실행의 판정을 뒤집지 않는다.
  assert.equal(decide({run: run(), latest: run({id: 11, conclusion: 'success'}), openIssue: 0}), 'skip');
  // PR·다른 가지·취소는 건드리지 않는다.
  assert.equal(decide({run: run({event: 'pull_request'}), latest: run(), openIssue: 0}), 'skip');
  assert.equal(decide({run: run({head_branch: 'feature'}), latest: run(), openIssue: 0}), 'skip');
  assert.equal(decide({run: run({conclusion: 'cancelled'}), latest: run(), openIssue: 5}), 'skip');
});

test('로그: 끝 요약의 failed 아래 시험 파일:줄만, flaky는 뺀다', () => {
  const log = [
    '2026-11-27T02:20:25.8Z \x1b[1A\x1b[2K[278/278] [chromium] › tests/app-e2e/a.spec.mjs:5:1 › 제목',
    '2026-11-27T02:20:26.9Z \x1b[1A\x1b[2K  2 failed',
    '2026-11-27T02:20:26.9Z     [chromium] › tests/app-e2e/report-photo-row.spec.mjs:183:3 › 사진 제목',
    '2026-11-27T02:20:26.9Z     [chromium] › tests/app-e2e/b.spec.mjs:9:1 › 다른 제목',
    '2026-11-27T02:20:26.9Z   1 flaky',
    '2026-11-27T02:20:26.9Z     [chromium] › tests/app-e2e/c.spec.mjs:1:1 › 흔들림',
    '##[notice]  1 failed',
    '    [chromium] › tests/app-e2e/b.spec.mjs:9:1 › 다른 제목',
  ].join('\n');
  assert.deepEqual(failedSpecsFromLog(log), ['b.spec.mjs:9', 'report-photo-row.spec.mjs:183']);
  assert.deepEqual(failedSpecsFromLog('all passed'), []);
});

test('이슈 글: 실행 번호·SHA·시험 파일:줄만(시험 제목 없음)', () => {
  const body = failureBody({run: run(), specs: ['report-photo-row.spec.mjs:183']});
  assert.match(body, /#7/);
  assert.match(body, /abcdef123456/);
  assert.match(body, /`report-photo-row\.spec\.mjs:183`/);
  assert.doesNotMatch(body, /사진 제목/);
  assert.match(failureBody({run: run(), specs: []}), /읽지 못함/);
  assert.match(greenBody({run: run({conclusion: 'success'})}), /다시 통과/);
  assert.equal(TITLE, 'main 시험 깨짐');
});

test('main-e2e-watch.yml: App browser E2E check 끝남(main)만, 권한은 읽기 + issues: write뿐, 비밀값 없음, 고정 SHA', () => {
  const src = readFileSync(new URL('../.github/workflows/main-e2e-watch.yml', import.meta.url), 'utf8');
  const on = src.slice(src.indexOf('\non:\n'), src.indexOf('\npermissions:'));
  assert.match(on, /workflow_run:\n    workflows: \['App browser E2E check'\]\n    types: \[completed\]\n    branches: \[main\]/);
  assert.doesNotMatch(on, /pull_request|push:|schedule:/);
  assert.doesNotMatch(src, /secrets\./);
  const perms = [...src.matchAll(/^\s+(contents|actions|issues|pull-requests|id-token|checks|statuses|deployments|packages|pages):\s*(\w+)\s*$/gm)].map(m => `${m[1]}:${m[2]}`);
  assert.deepEqual(perms, ['contents:read', 'actions:read', 'issues:write']);
  for (const use of src.matchAll(/uses:\s*(\S+)/g)) assert.match(use[1], /@[0-9a-f]{40}$/, use[1]);
  // main 코드만 받는다(실행한 PR의 코드를 받지 않음), 받은 값은 환경 변수로만.
  assert.match(src, /ref: main\n/);
  assert.doesNotMatch(src, /workflow_run\.head_sha|head_commit/);
  assert.equal([...src.matchAll(/\$\{\{\s*([^}]+?)\s*\}\}/g)].map(m => m[1]).join(','), 'github.token,github.event.workflow_run.id || inputs.run_id');
  assert.match(src, /node scripts\/ops\/main-e2e-watch\.mjs --run "\$RUN_ID"/);
  // 'App browser E2E check'의 이름이 바뀌면 이 감시가 멈춘다 — 이름을 같이 본다.
  assert.match(readFileSync(new URL('../.github/workflows/app-e2e-check.yml', import.meta.url), 'utf8'), /^name: App browser E2E check$/m);
});

// CI-main연속merge(2026-12-09 사용자 결정, 요청 #3852 4번): 연달아 merge하면 사이 커밋 실행은 '취소됨'이 된다.
test('취소된 사이 커밋 실행은 깨짐이 아니고, 가장 최근을 고를 때도 빠진다', async () => {
  const {latestDecided} = await import('../scripts/ops/main-e2e-watch.mjs');
  const a = run({id: 1, conclusion: 'failure', run_started_at: '2026-12-09T01:00:00Z'});
  const b = run({id: 2, conclusion: 'cancelled', run_started_at: '2026-12-09T01:05:00Z'});
  const pr = run({id: 3, event: 'pull_request', conclusion: 'success', run_started_at: '2026-12-09T01:06:00Z'});
  const latest = latestDecided([b, a, pr]);
  assert.equal(latest.id, 1);
  // 취소 실행이 더 늦게 끝나도 진짜 실패(a)는 이슈를 연다.
  assert.equal(decide({run: a, latest, openIssue: 0}), 'open');
  assert.equal(decide({run: b, latest, openIssue: 0}), 'skip');
  // 더 새 실행이 결과를 내면 옛 실패는 그대로 묻힌다(최신이 상태를 정함).
  const c = run({id: 4, conclusion: 'success', run_started_at: '2026-12-09T01:10:00Z'});
  assert.equal(decide({run: a, latest: latestDecided([a, b, c]), openIssue: 0}), 'skip');
});

test('실패 글: 마지막 통과 이후 커밋 SHA·PR 번호만(커밋 글 없음), 30개 넘으면 앞을 생략', async () => {
  const {lastGreenBefore, commitList, sinceLines, MAX_LISTED_COMMITS} = await import('../scripts/ops/main-e2e-watch.mjs');
  const now = run({id: 9, run_started_at: '2026-12-09T03:00:00Z'});
  const runs = [
    run({id: 5, conclusion: 'success', run_number: 50, head_sha: '1111111111111111', run_started_at: '2026-12-09T01:00:00Z'}),
    run({id: 6, conclusion: 'success', event: 'schedule', run_number: 51, head_sha: '2222222222222222', run_started_at: '2026-12-09T02:00:00Z'}),
    run({id: 7, conclusion: 'cancelled', run_started_at: '2026-12-09T02:30:00Z'}),
    run({id: 8, conclusion: 'success', run_started_at: '2026-12-09T04:00:00Z'}),
    now,
  ];
  assert.equal(lastGreenBefore(runs, now).id, 6);
  const commits = commitList([
    {sha: 'aaaaaaaaaaaaaaaa00', commit: {message: '[V1] 비밀 업무 내용 (#3801)\n\n본문'}},
    {sha: 'bbbbbbbbbbbbbbbb00', commit: {message: 'Merge pull request #3802 from x/y'}},
    {sha: 'cccccccccccccccc00', commit: {message: '번호 없는 커밋'}},
  ]);
  assert.deepEqual(commits, [{sha: 'aaaaaaaaaaaa', pr: 3801}, {sha: 'bbbbbbbbbbbb', pr: 3802}, {sha: 'cccccccccccc', pr: 0}]);
  const body = failureBody({run: now, specs: [], since: sinceLines({green: runs[1], commits})});
  assert.match(body, /마지막 통과 #51 \(`222222222222`\) 이후 들어간 커밋 3개/);
  assert.match(body, /`aaaaaaaaaaaa` #3801/);
  assert.match(body, /`cccccccccccc`\n/);
  assert.doesNotMatch(body, /비밀 업무|번호 없는|본문/);
  assert.match(sinceLines({green: null}).join('\n'), /찾지 못함/);
  assert.match(sinceLines({green: runs[1], commits: null}).join('\n'), /읽지 못함/);
  const many = Array.from({length: MAX_LISTED_COMMITS + 5}, (_, i) => ({sha: String(i).padStart(12, '0'), pr: i}));
  const lines = sinceLines({green: runs[1], commits: many});
  assert.equal(lines.length, 1 + 1 + MAX_LISTED_COMMITS);
  assert.match(lines[1], /앞 5개 생략/);
});
