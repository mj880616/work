// NTR2 기록 노트(요청 #3984, docs/design/note-records-stage2.md): 서버가 조직 기록·사업 보고와 맞추는 블록(record_line 날짜 줄·
// record_detail 상세·record_body 결과)을 편집기가 지우지 않고 읽기 전용으로 두며, 저장할 때 읽은 그대로 돌려준다
// (서버 지킴이 private.app_record_note_guard가 글자 그대로 비교). 브라우저 없이: 정리·되돌려 넣기·글·마크다운·Edge 사본·편집기 연결. 합성 자료만.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {cleanDoc, recordNodesOf, keepRecordNodes, isRecordNode, RECORD_NODES} from '../app/ed-schema.mjs';
import {toPlain} from '../app/ed-text.mjs';
import {docToMarkdown} from '../app/ed-markdown-out.mjs';

const RID = 'dddddddd-0000-4000-8000-000000000002', RID2 = 'eeeeeeee-0000-4000-8000-000000000003';
const p = text => ({type: 'paragraph', attrs: {style: 'body2'}, content: [{type: 'text', text}]});
const ed1 = (...content) => ({v: 'ed1', doc: {type: 'doc', content}});
// 서버(20261210100000_record_notes_mirror)가 만드는 모양 그대로.
const line = {type: 'record_line', attrs: {rid: RID, date: '2026-12-05', at: '2026-12-05T01:00:00.000000Z'},
  content: [{type: 'text', text: '둘째 기록'}, {type: 'hard_break'}, {type: 'text', text: '둘째 줄'}]};
const detail = {type: 'record_detail', attrs: {rid: RID}, content: [p('상세 글')]};
const body = {type: 'record_body', attrs: {rid: RID2}};

test('정리: 맨 위 단의 기록 블록은 서버 모양 그대로 남고, 빈 결과 블록은 content 칸 없이 남는다', () => {
  const out = cleanDoc(ed1(line, detail, p('사람 글'), body));
  assert.deepEqual(out.doc.content, [line, detail, p('사람 글'), body]);
});

test('정리: 안쪽(접기 안)이나 rid 모양이 틀린 기록 블록은 글만 문단으로 남는다(서버만 맨 위 단에 둔다)', () => {
  const nested = cleanDoc(ed1({type: 'toggle', content: [p('접기'), line]}));
  assert.deepEqual(nested.doc.content[0].content.map(n => n.type), ['paragraph', 'paragraph']);
  const bad = cleanDoc(ed1({...line, attrs: {rid: 'x'}}));
  assert.equal(bad.doc.content[0].type, 'paragraph');
  assert.equal(isRecordNode(line), true);assert.equal(isRecordNode({...line, attrs: {rid: 'x'}}), false);
  assert.deepEqual(RECORD_NODES, ['record_line', 'record_detail', 'record_body']);
});

test('저장: 편집기가 다시 만든 기록 블록은 읽은 그대로로 되돌려 넣는다(사람 글은 편집 결과 그대로)', () => {
  // 서버가 이전에 만든 상세 안 문서에 편집기가 지금은 다르게 정리하는 값이 있어도(예: 모르는 속성) 저장은 읽은 그대로.
  const odd = {...detail, content: [{type: 'paragraph', attrs: {style: 'body2', old: 1}, content: [{type: 'text', text: '상세 글'}]}]};
  const raw = ed1(line, odd, p('사람 글'));
  const kept = recordNodesOf(raw);
  const edited = cleanDoc(ed1(line, odd, p('사람 글 고침'), p('새 글')));
  assert.notDeepEqual(edited.doc.content[1], odd);
  const saved = keepRecordNodes(edited, kept);
  assert.deepEqual(saved.doc.content, [line, odd, p('사람 글 고침'), p('새 글')]);
  // 기록 블록이 없는 보통 노트는 그대로.
  const plain = cleanDoc(ed1(p('보통')));
  assert.equal(keepRecordNodes(plain, recordNodesOf(ed1(p('보통')))), plain);
});

test('Edge 사본(_shared/ed-schema.mjs)도 같은 정리를 한다', () => {
  const app = readFileSync('app/ed-schema.mjs', 'utf8'), edge = readFileSync('supabase/functions/_shared/ed-schema.mjs', 'utf8');
  assert.ok(edge.endsWith(app), 'Edge 사본이 앱 파일과 다르다');
});

test('글로 바꾸기·마크다운: 날짜 줄은 날짜 + 한 줄, 상세·결과는 안의 글', () => {
  assert.equal(toPlain(ed1(line, detail, p('사람 글'))), '2026-12-05 둘째 기록\n둘째 줄\n\n상세 글\n\n사람 글');
  const md = docToMarkdown(ed1(line, detail));
  assert.match(md, /\*\*2026-12-05\*\* 둘째 기록/);
  assert.match(md, /상세 글/);
});

test('편집기 연결: 결과 블록은 읽기 전용 덩이·바꾸기 거절·저장 때 되돌려 넣기, 날짜 줄·상세는 고침(NTR3)', () => {
  const src = readFileSync('app/ed-editor.js', 'utf8');
  // 결과(record_body): 통째 한 덩이·읽기 전용·저장 때 읽은 그대로.
  assert.match(src, /record_body: \{group: 'block', content: 'block\*', atom: true/);
  assert.match(src, /record_body: node => recordView\(node\)/);
  assert.match(src, /return keepRecordNodes\(cleanDoc\(/);
  assert.match(src, /keptRecords = bodiesOnly\(recordNodesOf\(next\)\);/);
  // 날짜 줄·상세: 고치는 블록(atom 아님). 날짜 줄은 칩(달력 칸) + 고치는 한 줄, 상세는 안 블록을 고친다.
  assert.match(src, /record_line: \{group: 'block', content: 'inline\*', defining: true, draggable: false,/);
  assert.match(src, /record_detail: \{group: 'block', content: 'block\*', isolating: true, draggable: false,/);
  assert.match(src, /record_line: \(node, v, getPos\) => recordLineView\(node, v, getPos\)/);
  assert.match(src, /input\.type = 'date'/);
  // 결과 블록 차례·내용 거절, 기록 블록은 맨 위 단에만(목록·접기 안으로 들어가는 변경 거절).
  assert.match(src, /const recordGuard = new pm\.Plugin\(\{filterTransaction:/);
  assert.match(src, /&& !nestedRecord\(tr\.doc\);/);
  assert.match(src, /const plugins = \[focusSettle, recordGuard, subnoteGuard, recordKeys,/); // focusSettle(초점 직후 되돌리기, 흔들림 이슈 3905·4127·4255)은 키 세기를 놓치지 않게 맨 앞
  // 기록 블록은 붙여넣기로 만들어지지 않는다(parseDOM 없음).
  const specs = src.slice(src.indexOf('record_line: {group'), src.indexOf('horizontal_rule: {group')) + src.slice(src.indexOf('subnote: {group'), src.indexOf('...tables,'));
  // NRI2 A-2: 붙여 넣은 날짜 줄은 모양만 같은 줄(date_line, 기록 id 없음)로만 읽힌다 — 그 한 칸만 빼고 본다.
  const loose = specs.slice(specs.indexOf('date_line: {group'), specs.indexOf('record_detail: {group'));
  assert.match(loose, /parseDOM: \[\{tag: 'div\.ed-rec-line\[data-date\]'/);
  assert.doesNotMatch(loose, /rid/);
  assert.doesNotMatch(specs.replace(loose, ''), /parseDOM/);
});
