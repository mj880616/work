// V93-BR6(이슈 #3881, 사용자 2026-12-09 "요약표는 자유롭게 내가 수기 수정하는 편이 나음"): 사업요약표 자동 줄 = 바탕 글.
// 그 주 사업 보고 줄·사업 기록 줄은 칸 글 끝에 한 번 덧붙고, 그 뒤로는 사람 글처럼 고치고 지운다. 지운 줄은 다시 안 들어오고 새 줄만 덧붙는다.
// 다음 주로 이어 보일 때는 손대지 않은 자동 줄만 빠진다. 규칙 한 곳 = app/business-now-model.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as M from '../app/business-now-model.mjs';

const read = p => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const S = 'aaaaaaaa-0000-4000-8000-0000000000a1';
const W = '2026-12-07', NEXT = '2026-12-14';
const M1 = '11111111-0000-4000-8000-000000000001', M2 = '11111111-0000-4000-8000-000000000002', R1 = '22222222-0000-4000-8000-000000000001';
const rep = (meeting, text, extra = {}) => ({meeting, text, label: '', issue: false, requests: [], ...extra});
const rec = (key, day, text) => ({kind: 'biz_record', key, space: S, day, end_day: null, text, full: text});
// 화면이 쓰는 길과 같게: seedChange → nextNow(쓰기 계획) → 행 목록에 반영.
function apply(rows, spaceId, week, change) {
  const p = M.nextNow(rows, {spaceId, week}, change);
  if (p.op === 'none') return rows;
  if (p.op === 'insert') return [...rows, {id: `r${rows.length + 1}`, auto_lines: null, ...p.row}];
  return rows.map(r => (r.id === p.id ? {...r, ...p.row} : r));
}

test('autoItems: 보고 줄(한 줄 업데이트 먼저, 사안 이름, 다음 할 일 줄) + 기록 줄, 열쇠 m:·r:', () => {
  const items = M.autoItems({
    reports: [rep(M1, '[투쟁] 가상 보고', {requests: ['다음 할 일']}), rep(M2, '한 줄 소식', {oneline: true}), rep(null, '열쇠 없는 줄'), rep('x', '사안 줄', {label: '세부 › 사안', issue: true})],
    records: [rec(R1, '2026-12-08', '가상 기록')],
  });
  assert.deepEqual(items, [
    {k: `m:${M2}`, lines: ['- 한 줄 소식']},
    {k: `m:${M1}`, lines: ['- [투쟁] 가상 보고', '→ 이후: 다음 할 일']},
    {k: 'm:x', lines: ['- 사안: 사안 줄']},
    {k: `r:${R1}`, lines: [M.recordLine(rec(R1, '2026-12-08', '가상 기록'))]},
  ]);
});

test('빈 칸: 자동 줄이 칸 글이 되고(보이던 줄 그대로), 지운 줄은 다시 안 들어오며, 새 보고만 끝에 덧붙는다', () => {
  const items = M.autoItems({reports: [rep(M1, '[투쟁] 가상 보고')]});
  let rows = [];
  const c1 = M.seedChange({rows, spaceId: S, week: W, items, first: true});
  assert.deepEqual(c1, {body: '- [투쟁] 가상 보고', auto_lines: [{k: `m:${M1}`, t: '- [투쟁] 가상 보고'}]});
  rows = apply(rows, S, W, c1);
  assert.equal(M.nowView(rows, S, W).body, '- [투쟁] 가상 보고');
  assert.deepEqual([...M.autoKeys(rows, S, W)], [`m:${M1}`]);
  // 같은 줄은 다시 덧붙이지 않는다.
  assert.equal(M.seedChange({rows, spaceId: S, week: W, items}), null);
  // 사람이 칸에서 그 줄을 지우고 저장(칸 고치기와 같은 길 — body만).
  rows = apply(rows, S, W, {body: ''});
  assert.equal(M.nowView(rows, S, W).body, '');
  assert.equal(M.seedChange({rows, spaceId: S, week: W, items}), null, '지운 줄은 다시 살아나지 않는다');
  // 새 보고가 생기면 그것만 끝에.
  rows = apply(rows, S, W, {body: '내가 쓴 요약'});
  const items2 = M.autoItems({reports: [rep(M1, '[투쟁] 가상 보고'), rep(M2, '[교섭] 새 보고')]});
  const c2 = M.seedChange({rows, spaceId: S, week: W, items: items2});
  assert.equal(c2.body, '내가 쓴 요약\n- [교섭] 새 보고');
  assert.deepEqual(c2.auto_lines.map(a => a.k), [`m:${M1}`, `m:${M2}`]);
});

test('글을 고친 자동 줄은 사람 글: 다음 주로 이어지고, 손대지 않은 자동 줄만 다음 주에서 빠진다', () => {
  let rows = [{id: 'r0', space_id: S, week_start: '2026-11-30', body: '지난 글', owner_text: '가 담당', auto_lines: null}];
  const items = M.autoItems({reports: [rep(M1, '보고 하나'), rep(M2, '보고 둘')], records: [rec(R1, '2026-12-09', '기록 하나')]});
  const c = M.seedChange({rows, spaceId: S, week: W, items});
  assert.equal(c.body, `지난 글\n- 보고 하나\n- 보고 둘\n${M.recordLine(rec(R1, '2026-12-09', '기록 하나'))}`);
  rows = apply(rows, S, W, c);
  assert.equal(rows.find(r => r.week_start === '2026-11-30').body, '지난 글', '지난 주 행은 그대로');
  assert.equal(rows.find(r => r.week_start === W).owner_text, '가 담당', '담당은 이어 받음');
  // 사람이 '보고 둘' 줄을 고침.
  rows = apply(rows, S, W, {body: c.body.replace('- 보고 둘', '- 보고 둘(고침)')});
  // 다음 주: 사람 글('지난 글', 고친 줄)만 이어 보이고 손대지 않은 자동 줄은 빠진다.
  assert.deepEqual(M.nowView(rows, S, NEXT), {body: '지난 글\n- 보고 둘(고침)', owner: '가 담당', from: W, carried: true});
  assert.equal(M.nowView(rows, S, W).body.split('\n').length, 4, '그 주 표는 그때 글 그대로');
  // 다음 주에 고치면(담당만 바꿔도) 보이던 글로 새 행.
  const p = M.nextNow(rows, {spaceId: S, week: NEXT}, {owner_text: '나 담당'});
  assert.deepEqual(p, {op: 'insert', row: {space_id: S, week_start: NEXT, body: '지난 글\n- 보고 둘(고침)', owner_text: '나 담당'}});
  assert.equal(M.autoKeys(rows, S, NEXT).size, 0, '다음 주는 다음 주 줄만 센다');
});

test('전환(처음 덧붙임): 이미 글이 있는 칸은 덧붙이지 않고 본 것으로만, 빈 칸은 덧붙임', () => {
  const rows = [{id: 'r0', space_id: S, week_start: W, body: '사람이 미리 쓴 글', owner_text: '', auto_lines: null}];
  const items = M.autoItems({reports: [rep(M1, '보고 하나')]});
  assert.deepEqual(M.seedChange({rows, spaceId: S, week: W, items, first: true}), {auto_lines: [{k: `m:${M1}`, t: ''}]});
  assert.equal(M.seedChange({rows, spaceId: S, week: W, items, first: false}).body, '사람이 미리 쓴 글\n- 보고 하나');
  assert.equal(M.seedChange({rows: [], spaceId: S, week: W, items, first: true}).body, '- 보고 하나');
});

test('1000자를 넘으면 들어가는 줄까지만, 못 넣은 줄은 본 것으로 남기지 않음 · 묶음 사이 빈 줄(칸 끝 빈 줄) 유지', () => {
  const long = 'ㄱ'.repeat(990);
  const rows = [{id: 'r0', space_id: S, week_start: W, body: long, owner_text: '', auto_lines: []}];
  const c = M.seedChange({rows, spaceId: S, week: W, items: M.autoItems({reports: [rep(M1, '짧'), rep(M2, '이 줄은 들어가지 못하는 긴 보고 제목')]})});
  assert.deepEqual(c.auto_lines.map(a => a.k), [`m:${M1}`]);
  assert.ok([...c.body].length <= M.NOW_BODY_MAX);
  const gap = [{id: 'r0', space_id: S, week_start: W, body: '자기 칸 글\n', owner_text: '', auto_lines: []}];
  assert.equal(M.seedChange({rows: gap, spaceId: S, week: W, items: M.autoItems({reports: [rep(M1, '보고')]})}).body, '자기 칸 글\n- 보고\n');
  assert.equal(M.checkNowBody('자기 칸 글\n- 보고\n', {gapEnd: true}).value, '자기 칸 글\n- 보고\n');
});

test('이번 주 기록 보이는 방식: 칸 글로 들어간 줄(지운 줄 포함)은 칸에 다시 펼치지 않음 — 아직 안 들어간 줄만', () => {
  assert.equal(M.recsMode('', 2, 0), 'fold'); // 다 들어갔다가 사람이 모두 지움 → '—' + 접힘(원본 보기)
  assert.equal(M.recsMode('', 2, 1), 'inline');
  assert.equal(M.recsMode('글', 2, 2), 'fold');
  assert.equal(M.recsMode('', 2), 'inline'); // pending을 안 주면 전과 같음(옛 주)
  assert.equal(M.recsMode('', 0, 0), 'none');
});

test('표 부품: 덧붙이기는 seedChange 한 곳으로, 그리기 전에(loadNow 안), 이번 주부터만, 칸이 없는 서버면 건너뜀 · 지운 줄은 펼치지 않음', () => {
  const src = read('app/weekly-summary-table.js'), data = read('app/business-now-data.js');
  assert.match(src, /rows=await seedNow\(\{kit,rows,from,areas,recMap\}\);/);
  assert.match(src, /NM\.seedChange\(\{rows,spaceId:space,week:from,items:NM\.autoItems\(/);
  assert.match(src, /if\(!ND\.autoReady\(\)\|\|from<weekOf\(seoulDateKey\(Date\.now\(\)\)\)\.from\)return rows;/);
  assert.match(src, /function pendingOf\(ref,items\)/);
  assert.match(src, /NM\.recsMode\(body,recCount\(ref,items\),p\.items\.length\+p\.recs\.length\)/);
  // 칸이 아직 없는 서버(400 42703)는 칸 없이 다시 읽는다 — 표 없음(missing)으로 잘못 보지 않게 먼저 본다.
  assert.match(data, /if \(!withAuto \|\| !autoMissing\(e\)\) throw e; withAuto = false; rows = await get\(\);/);
  // 사업 보고 줄에는 보고 id가 함께 간다(열쇠).
  assert.match(read('app/journal-weekly.js'), /record\.meeting \? \{meeting:String\(record\.meeting\)\}/);
});
