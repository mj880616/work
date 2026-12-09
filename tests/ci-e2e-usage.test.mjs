// CI-사용지도(2026-12-09 사용자 결정, 요청 #3852 2번): main 전체 화면 시험 때 시험마다 불러온 app/ 파일을 모으는 코드
// (scripts/ci/e2e-usage-preload.cjs 기록기, scripts/ci/e2e-usage.mjs 갈래 묶기·지도 합치기·쓸 수 있는지 판정)를 본다.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {readWorkerLines, packShard, mergeShards, usageState, changesBetween, loadUsage, USAGE_MAX_COMMITS} from '../scripts/ci/e2e-usage.mjs';

const require = createRequire(import.meta.url);
const {appPathOf, repoPathOf, specOfStack, install} = require('../scripts/ci/e2e-usage-preload.cjs');

test('주소 → 저장소 app 경로: 쿼리·#·?v= 떼고, app/ 밖·http 아님은 버림, 폴더는 index.html', () => {
  assert.equal(appPathOf('http://127.0.0.1:8123/app/basket.js?v=abc123#x'), 'app/basket.js');
  assert.equal(appPathOf('https://desk.example.test/app/'), 'app/index.html');
  assert.equal(appPathOf('http://127.0.0.1:8123/app/login/'), 'app/login/index.html');
  assert.equal(appPathOf('http://127.0.0.1:8123/app/%EC%9E%90%EB%A3%8C.css'), 'app/자료.css');
  assert.equal(appPathOf('http://127.0.0.1:8123/tests/app-e2e/x-fixture.html'), '');
  assert.equal(appPathOf('https://xyz.supabase.co/rest/v1/app_pages'), '');
  assert.equal(appPathOf('data:text/html,<p>'), '');
  assert.equal(appPathOf('http://127.0.0.1:8123/app/../secret'), '');
  assert.equal(appPathOf('not a url'), '');
});

test('파일 경로 → 저장소 상대 경로, 호출 흔적에서 가장 가까운 spec', () => {
  assert.equal(repoPathOf('/repo/app/x.js', '/repo'), 'app/x.js');
  assert.equal(repoPathOf('file:///repo/tests/app-e2e/a.spec.mjs', '/repo'), 'tests/app-e2e/a.spec.mjs');
  assert.equal(repoPathOf('/elsewhere/app/x.js', '/repo'), '');
  assert.equal(repoPathOf('app/x.js', '/repo'), '');
  const stack = 'Error\n    at noteRead (/repo/scripts/ci/e2e-usage-preload.cjs:1:1)\n    at helper (file:///repo/tests/app-e2e/helpers/h.mjs:3:4)\n    at file:///repo/tests/app-e2e/b.spec.mjs:9:2\n    at file:///repo/tests/app-e2e/c.spec.mjs:1:1';
  assert.equal(specOfStack(stack, '/repo'), 'tests/app-e2e/b.spec.mjs');
  assert.equal(specOfStack('Error\n    at x (/repo/app/a.js:1:1)', '/repo'), '');
});

test('기록기: node 쪽 app 파일 읽기를 그 spec 이름으로 한 번씩 적고, 기록이 실패해도 읽기는 그대로', () => {
  const root = mkdtempSync(join(tmpdir(), 'usage-root-'));
  const dir = join(root, 'out');
  mkdirSync(join(root, 'app'), {recursive: true});
  mkdirSync(join(root, 'tests/app-e2e'), {recursive: true});
  writeFileSync(join(root, 'app/a.css'), 'body{}');
  // spec 파일에서 읽는 것처럼: 그 경로 이름을 붙여 실행한 코드가 fs로 app 파일을 읽는다(호출 흔적에 spec 경로가 남는다).
  const specFile = join(root, 'tests/app-e2e/r.spec.mjs');
  const fs = require('node:fs');
  const orig = fs.readFileSync;
  try {
    assert.equal(install(dir, root), true);
    const vm = require('node:vm');
    const read = vm.runInThisContext(`(function (fs, file) { return fs.readFileSync(file, 'utf8'); })`, {filename: specFile});
    const mod = {exports: f => read(f, join(root, 'app/a.css'))};
    assert.equal(mod.exports(fs), 'body{}');
    assert.equal(mod.exports(fs), 'body{}'); // 두 번 읽어도 기록은 한 줄
    const files = readdirSync(dir);
    assert.equal(files.length, 1);
    const lines = readFileSync(join(dir, files[0]), 'utf8').trim().split('\n');
    assert.deepEqual(lines.map(l => JSON.parse(l)), [{s: 'tests/app-e2e/r.spec.mjs', f: 'app/a.css'}]);
    // 기록 폴더가 사라져도(쓰기 실패) 읽기는 그대로 된다.
    rmSync(dir, {recursive: true, force: true});
    writeFileSync(join(root, 'app/b.css'), 'p{}');
    assert.equal(fs.readFileSync(join(root, 'app/b.css'), 'utf8'), 'p{}');
  } finally {
    fs.readFileSync = orig;
    rmSync(root, {recursive: true, force: true});
  }
});

test('일꾼 기록 → 갈래 파일: 끊긴 줄·모양 틀린 줄·app 밖은 버리고 중복은 합친다', () => {
  const uses = readWorkerLines([
    '{"s":"tests/app-e2e/a.spec.mjs","f":"app/x.js"}\n{"s":"tests/app-e2e/a.spec.mjs","f":"app/x.js"}\n{"s":"tests/app-e2e/a.spec',
    '{"s":"tests/app-e2e/b.spec.mjs","f":"app/y.css"}\n{"s":"tests/app-e2e/helpers/h.mjs","f":"app/z.js"}\n{"s":"tests/app-e2e/b.spec.mjs","f":"docs/q.md"}\n',
  ]);
  assert.deepEqual([...uses].map(([s, f]) => [s, [...f]]), [['tests/app-e2e/a.spec.mjs', ['app/x.js']], ['tests/app-e2e/b.spec.mjs', ['app/y.css']]]);
  const dir = mkdtempSync(join(tmpdir(), 'usage-pack-'));
  try {
    writeFileSync(join(dir, 'usage-1.jsonl'), '{"s":"tests/app-e2e/a.spec.mjs","f":"app/x.js"}\n');
    writeFileSync(join(dir, 'usage-2.jsonl'), '{"s":"tests/app-e2e/a.spec.mjs","f":"app/w.js"}\n');
    writeFileSync(join(dir, 'other.txt'), 'x');
    assert.deepEqual(packShard(dir, '3', '16'), {version: 1, shard: 3, total: 16, uses: {'tests/app-e2e/a.spec.mjs': ['app/w.js', 'app/x.js']}});
    assert.deepEqual(packShard(join(dir, 'none'), 1, 16).uses, {});
  } finally { rmSync(dir, {recursive: true, force: true}); }
});

test('갈래 합치기: 모든 갈래가 있어야 complete, 지도는 app 파일 → 시험 번호', () => {
  const parts = [
    {version: 1, shard: 1, total: 2, uses: {'tests/app-e2e/a.spec.mjs': ['app/x.js', 'app/y.js']}},
    {version: 1, shard: 2, total: 2, uses: {'tests/app-e2e/b.spec.mjs': ['app/x.js']}},
    {version: 9, shard: 3, total: 2, uses: {'tests/app-e2e/c.spec.mjs': ['app/x.js']}}, // 다른 판은 버림
  ];
  const map = mergeShards(parts, {total: 2, sha: 'f'.repeat(40), knownApp: ['app/y.js', 'app/x.js', 'app/z.js'], knownSpecs: ['tests/app-e2e/a.spec.mjs'], createdAt: 't'});
  assert.equal(map.complete, true);
  assert.deepEqual(map.specs, ['tests/app-e2e/a.spec.mjs', 'tests/app-e2e/b.spec.mjs']);
  assert.deepEqual(map.files, {'app/x.js': [0, 1], 'app/y.js': [0]});
  const st = usageState(map, 0);
  assert.equal(st.ok, true);
  assert.deepEqual(st.specsOf('app/x.js'), ['tests/app-e2e/a.spec.mjs', 'tests/app-e2e/b.spec.mjs']);
  assert.deepEqual(st.specsOf('app/z.js'), []);
  assert.equal(st.knows('app/z.js'), true);
  assert.equal(st.knows('app/new.js'), false);
  assert.equal(st.knowsSpec('tests/app-e2e/b.spec.mjs'), false);
  assert.equal(mergeShards(parts.slice(0, 1), {total: 2, sha: 'f', knownApp: [], knownSpecs: []}).complete, false);
});

test('쓸 수 있는지: 없음·모양 틀림·덜 모임·이력 없음·오래됨은 안 씀', () => {
  const map = mergeShards([{version: 1, shard: 1, total: 1, uses: {}}], {total: 1, sha: 'e'.repeat(40), knownApp: [], knownSpecs: []});
  assert.equal(usageState(null).ok, false);
  assert.equal(usageState({version: 1}, 0).ok, false);
  assert.equal(usageState({...map, complete: false}, 0).ok, false);
  assert.equal(usageState(map, null).ok, false);
  assert.equal(usageState(map, USAGE_MAX_COMMITS + 1).ok, false);
  assert.equal(usageState(map, USAGE_MAX_COMMITS).ok, true);
});

test('지도 커밋 ↔ 기준 커밋 사이 app·시험 커밋 수: 양쪽(...)으로 세고, 이상한 값·git 실패는 null', () => {
  const calls = [];
  const git = args => { calls.push(args); return {status: 0, stdout: '7\n'}; };
  assert.equal(changesBetween('a'.repeat(40), 'b'.repeat(40), git), 7);
  assert.deepEqual(calls[0], ['rev-list', '--count', `${'b'.repeat(40)}...${'a'.repeat(40)}`, '--', 'app', 'tests/app-e2e']);
  assert.equal(changesBetween('a'.repeat(40), 'b'.repeat(40), () => ({status: 128, stdout: ''})), null);
  assert.equal(changesBetween('a; rm -rf /', 'b'.repeat(40), git), null);
  assert.equal(changesBetween(undefined, 'b'.repeat(40), git), null);
  assert.equal(loadUsage('', 'b'.repeat(40)).ok, false);
  assert.equal(loadUsage('/no/such/file.json', 'b'.repeat(40)).ok, false);
});
