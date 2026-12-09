// PF2-요약표빠르게: 요약표 첫 칸(양식 묶음) 계산 한 곳(app/weekly-area-group-rows.mjs).
// 바탕을 열어 계산한 묶음(weekly-hwpx/draft.mjs areaGroups)과, 서버에 있는 첫 초안 칸 열쇠로 계산한 묶음이 같아야 한다. 이름·글은 합성 값.
import test from 'node:test';
import assert from 'node:assert/strict';
import {groupsOfRows, savedRows, confirmedRows, proposedRows, placeOf} from '../app/weekly-area-group-rows.mjs';
import {areaGroups, editableRows, startDraft} from '../app/weekly-hwpx/draft.mjs';
import {listCells} from '../app/weekly-base.js';

const ME = '가상 담당';
const team = {title: '', summary: [
  {area: ['가상 묶음'], rows: [
    {task: ['사업영역 가'], progress: ['- 글'], owner: [ME]},
    {task: ['가상 빈 자리'], progress: [], owner: [ME]},
    {task: ['남의 칸'], progress: ['- 남의 글'], owner: ['다른 담당']},
  ]},
  {area: ['사업영역 다'], rows: [{task: ['세부 다-1'], progress: [], owner: [ME]}]},
  {area: ['다른 묶음'], rows: [{task: ['사업영역 라'], progress: [], owner: ['다른 담당']}]},
]};
const base = startDraft(team, {me: ME, date: '2026.11.16.'});
// 주간 보고 상자가 그 주 처음 저장하는 첫 초안 칸(열쇠 = 첫 칸›세부 과제)과 같은 모양.
const cellsOf = b => listCells({summary: editableRows(b, ME), orgs: [], sites: []});
const proposed = (docId, b = base) => ({at: '2026-11-16T00:00:00.000Z', base: {from: 'confirmed', document_id: docId}, cells: [...cellsOf(b)].map(([id, lines]) => { const [section, key, n] = id.split('\u0000'); return {section, key, n: Number(n), lines}; })});

const cases = [
  [['사업영역 가', '사업영역 나'], null],
  [['사업영역 가', '사업영역 다', '사업영역 라', '사업영역 나'], null],
  [['사업영역 나'], {'사업영역 나': {area: '가상 묶음', task: '가상 빈 자리'}}],
  [['가상 빈 자리', '사업영역 가'], null],
  [['사업영역 다'], null],
  [[], null],
];

test('서버 첫 초안 칸으로 계산한 묶음 = 바탕을 열어 계산한 묶음(같은 계산 한 곳)', () => {
  const rows = savedRows(proposed('doc-1'), 'doc-1');
  assert.ok(rows.length > 0);
  for (const [names, places] of cases) {
    const want = areaGroups(base, ME, names, {places});
    const got = groupsOfRows(rows, names, {places});
    assert.deepEqual(got && [...got], want && [...want], JSON.stringify(names));
  }
  assert.deepEqual([...groupsOfRows(rows, ['사업영역 가', '사업영역 나'])], [['사업영역 가', '가상 묶음']]);
});

test('다른 바탕 파일에서 만든 첫 초안 칸은 쓰지 않는다(부르는 쪽이 바탕을 연다)', () => {
  assert.equal(savedRows(proposed('doc-old'), 'doc-1'), null);
  assert.equal(savedRows(null, 'doc-1'), null);
  assert.equal(savedRows(proposed('doc-1'), null), null);
  assert.equal(savedRows({...proposed('doc-1'), base: {from: 'personal'}}, 'doc-1'), null);
});

test('지난주 확정 파일 = 이번 주 바탕이면 지난주 칸 열쇠가 내 줄', () => {
  const prev = {confirmed: {document_id: 'doc-1', at: 'x'}};
  assert.deepEqual(confirmedRows(prev, proposed('doc-0'), 'doc-1'), proposedRows(proposed('doc-0')));
  assert.equal(confirmedRows(prev, proposed('doc-0'), 'doc-2'), null); // 다른 파일(손으로 고친 수정본 등)이 바탕이면 쓰지 않음
  assert.equal(confirmedRows({}, proposed('doc-0'), 'doc-1'), null);
  assert.equal(confirmedRows(null, proposed('doc-0'), 'doc-1'), null);
});

test('앱이 더한 빈 줄(세부 과제 칸 없음)은 양식 줄이 아니다 — 묶음에 영향 없음', () => {
  const p = proposed('doc-1');
  p.cells.push({section: 'summary', key: '사업영역 나›', n: 0, lines: []}, {section: 'orgs', key: '가상조직', n: 0, lines: []});
  const rows = savedRows(p, 'doc-1');
  assert.equal(rows.some(r => !r.task), false);
  assert.deepEqual([...groupsOfRows(rows, ['사업영역 가', '사업영역 나'])], [['사업영역 가', '가상 묶음']]);
});

test('placeOf: 고른 자리(객체·Map) 찾기는 이름 모양을 무시', () => {
  assert.deepEqual(placeOf({'사업영역  나': {area: '가상 묶음', task: '가상 빈 자리'}}, '사업영역 나'), {area: '가상 묶음', task: '가상 빈 자리'});
  assert.equal(placeOf(new Map([['사업영역 나', {area: '', task: ''}]]), '사업영역 나'), null);
  assert.equal(placeOf(null, '사업영역 나'), null);
});
