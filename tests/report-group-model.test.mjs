// NTK1(요청 #4081): 사업 보고 영역 폴더 안 종류 묶음 — 묶기 계산(app/report-group-model.mjs)과 기본 낱말 표가 DB 함수 기본 표와 같은지.
// 고치기 전에는 모델 파일이 없어 이 시험이 실패한다(가져오기 실패).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { groupReportRows, reportGroupCountText, reportAlsoText, REPORT_GROUP_IDS, DEFAULT_REPORT_WORDS, REPORT_WORD_KINDS, reportGroupWhy } from '../app/report-group-model.mjs';
import { treeRows } from '../app/note-tree.mjs';

const F = 'f-area';
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const note = (n, extra = {}) => ({id: id(n), title: 't' + n, metadata: {folder_id: F}, updated_at: '2026-12-01T00:00:00Z', ...extra});
const folderOf = n => n.metadata?.folder_id || null;
const folders = [{id: F, parent_id: null, name: '가상 사업', sort_order: 0}, {id: 'f-sub', parent_id: F, name: '하위', sort_order: 0}];
const meetings = new Map([
  [id(101), {id: id(101), meeting_at: '2026-11-03T01:00:00Z', report_group: 'regular', report_group_by: 'series', report_group_also: ['branch']}],
  [id(102), {id: id(102), meeting_at: '2026-12-09T01:00:00Z', report_group: 'regular', report_group_by: 'series', report_group_also: null}],
  [id(103), {id: id(103), meeting_at: '2026-12-07T01:00:00Z', report_group: 'branch', report_group_by: 'word', report_group_also: ['negotiation', 'policy']}],
  [id(104), {id: id(104), meeting_at: '2026-11-30T01:00:00Z', report_group: 'branch', report_group_by: 'user', report_group_also: null}],
  [id(105), {id: id(105), meeting_at: '2026-12-05T01:00:00Z', report_group: null, report_group_by: null, report_group_also: null}],
]);
const series = note(1, {record_kind: 'report_series', record_ref: null, title: '가상지부 운영위원회'});
const notes = [
  note(2, {title: '영역 메모'}),                                                       // 보통 노트
  series,
  note(3, {record_kind: 'report', record_ref: id(101), parent_note_id: id(1)}),
  note(4, {record_kind: 'report', record_ref: id(102), parent_note_id: id(1)}),
  note(5, {record_kind: 'report', record_ref: id(103)}),
  note(6, {record_kind: 'report', record_ref: id(104)}),
  note(7, {record_kind: 'report', record_ref: id(105)}),                               // 아직 못 정함 → 기타
  note(8, {metadata: {folder_id: 'f-sub'}}),
];
const kidsOf = nid => notes.filter(n => n.parent_note_id === nid);
const rowsOf = (open = new Set()) => treeRows({folders, notes: notes.filter(n => !n.parent_note_id), folderOf, root: F, isOpen: x => open.has(x), emptyRows: true,
  subs: {kidsOf, isOpen: x => open.has(x)}});
const shape = rows => rows.map(r => r.type === 'rgroup' ? `[${r.group} ${reportGroupCountText(r)}${r.open ? '' : ' 접힘'}]` : r.type === 'note' ? `${' '.repeat(r.depth)}${r.note.title}` : `${r.type}:${r.name || r.id}`);

test('an area folder groups report notes by kind; ordinary notes and sub-folders stay on top; newest first inside', () => {
  const out = groupReportRows(rowsOf(new Set([id(1)])), {root: F, notes, meetings});
  assert.deepEqual(shape(out), ['folder:하위', '영역 메모', '[regular 1묶음 · 2]', '가상지부 운영위원회', ' t3', ' t4', '[branch 2]', 't5', 't6', '[other 1]', 't7']);
  // 접은 묶음은 머리 줄만, 빈 묶음은 없다.
  assert.deepEqual(shape(groupReportRows(rowsOf(), {root: F, notes, meetings, closed: new Set(['branch'])})),
    ['folder:하위', '영역 메모', '[regular 1묶음 · 2]', '가상지부 운영위원회', '[branch 2 접힘]', '[other 1]', 't7']);
});

test('a folder with no report notes is returned as is; group order follows REPORT_GROUP_IDS', () => {
  const plain = treeRows({folders, notes: [note(2), note(9)], folderOf, root: F});
  assert.equal(groupReportRows(plain, {root: F, notes, meetings}), plain);
  assert.deepEqual(REPORT_GROUP_IDS, ['regular', 'branch', 'negotiation', 'action', 'policy', 'other']);
});

test('tags and why lines', () => {
  assert.equal(reportAlsoText(meetings.get(id(103))), '교섭·협의 · 국회·정책');
  assert.equal(reportAlsoText(meetings.get(id(104))), '');
  assert.equal(reportGroupWhy(meetings.get(id(101))), '자동: 같은 회의 이름 2회 이상');
  assert.equal(reportGroupWhy(meetings.get(id(104))), '');
  assert.equal(reportGroupWhy({report_group: 'policy', report_group_by: 'ai', report_group_why: '법안 의견 모임'}), 'AI: 법안 의견 모임');
});

test('the default word table equals the DB default (migration 20261211070000)', () => {
  const sql = readFileSync(new URL('../supabase/migrations/20261211070000_report_kind_group.sql', import.meta.url), 'utf8');
  const db = {};
  for (const m of sql.matchAll(/'(action|branch|negotiation|policy)', '(\[[^\]]*\])'::jsonb/g)) db[m[1]] = JSON.parse(m[2]);
  assert.deepEqual(Object.keys(db).sort(), [...REPORT_WORD_KINDS].sort());
  for (const k of REPORT_WORD_KINDS) assert.deepEqual(db[k], [...DEFAULT_REPORT_WORDS[k]], k);
  const check = sql.match(/app_meetings_report_group_check check \(([\s\S]*?)\n\);/)[1];
  assert.match(check, new RegExp(`report_group in \\(${REPORT_GROUP_IDS.map(x => `'${x}'`).join(', ')}\\)`));
});
