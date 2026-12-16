// DAY-합치기 ②(요청 #4273): 홈 '오늘 한 일' 줄 = 그날 하루 기록 글의 줄. 한 줄 더하기·고치기·지우기·되살리기가 하루 기록 글에
// 정확히 그 줄만 바꾸는지(옛 글의 빈 줄·다른 줄, 새 편집기 글의 다른 문단·서식은 그대로), 서식 있는 줄은 고치지 않는지,
// 저장 길(journal-data.js changeWorkDay)이 하루 기록 행(kind=diary)에 doc까지 함께 쓰는지 본다. 모든 글은 가짜다.
import test from 'node:test';
import assert from 'node:assert/strict';
import {dayLines, applyDayLines, lineDiff} from '../app/day-lines-model.mjs';
import {toPlain} from '../app/ed-text.mjs';

const mod = import('../app/journal-data.js');
const P = text => ({type:'paragraph', attrs:{style:'body2'}, content:[{type:'text', text}]});
const docRow = (...blocks) => { const doc = {v:'ed1', doc:{type:'doc', content:blocks}}; return {id:'d1', raw_text:toPlain(doc), doc, updated_at:'u1', attachments:[]}; };

test('dayLines: non-empty trimmed lines; a photo-only day (one space) has none', () => {
  assert.deepEqual(dayLines({raw_text:'가짜 하나\n\n  가짜 둘  \n'}), ['가짜 하나', '가짜 둘']);
  assert.deepEqual(dayLines({raw_text:' '}), []);
  assert.deepEqual(dayLines(null), []);
});

test('lineDiff: one insert, remove or replace; more than one change is refused', () => {
  assert.deepEqual(lineDiff(['a', 'b'], ['a', 'b', 'c']), {kind:'insert', at:2, text:'c'});
  assert.deepEqual(lineDiff(['a', 'b', 'c'], ['a', 'c']), {kind:'remove', at:1});
  assert.deepEqual(lineDiff(['a', 'b'], ['a', 'x']), {kind:'replace', at:1, text:'x'});
  assert.deepEqual(lineDiff(['a'], ['a']), {kind:'none', at:1});
  assert.throws(() => lineDiff(['a', 'b'], ['x', 'y']), e => e.code === 'line_missing');
});

test('old text (no doc): only that line changes, blank lines between paragraphs stay', () => {
  const row = {raw_text:'가짜 일기 첫 문단\n\n가짜 둘째 문단\n가짜 한 줄'};
  const before = dayLines(row);
  assert.equal(applyDayLines(row, before, [...before, '새 가짜 줄']).raw_text, '가짜 일기 첫 문단\n\n가짜 둘째 문단\n가짜 한 줄\n새 가짜 줄');
  assert.equal(applyDayLines(row, before, ['가짜 일기 첫 문단', '고친 가짜', '가짜 한 줄']).raw_text, '가짜 일기 첫 문단\n\n고친 가짜\n가짜 한 줄');
  assert.equal(applyDayLines(row, before, ['가짜 일기 첫 문단', '가짜 한 줄']).raw_text, '가짜 일기 첫 문단\n\n가짜 한 줄');
  assert.equal(applyDayLines(row, before, ['되살린 줄', ...before]).raw_text, '되살린 줄\n가짜 일기 첫 문단\n\n가짜 둘째 문단\n가짜 한 줄');
  assert.equal(applyDayLines({raw_text:'하나'}, ['하나'], []).raw_text, '');
  // A photo-only day: the first line becomes its text.
  assert.equal(applyDayLines({raw_text:' '}, [], ['첫 가짜 줄']).raw_text, '첫 가짜 줄');
});

test('new editor text (doc): a line is a plain paragraph; other paragraphs and formats stay; raw text follows the doc', () => {
  const bold = {type:'paragraph', attrs:{style:'body2'}, content:[{type:'text', text:'굵은 가짜', marks:[{type:'strong'}]}]};
  const row = docRow(P('가짜 문단'), bold, P('가짜 끝'));
  const before = dayLines(row);
  assert.deepEqual(before, ['가짜 문단', '굵은 가짜', '가짜 끝']);
  const added = applyDayLines(row, before, [...before, '더한 가짜']);
  assert.deepEqual(added.doc.doc.content.map(b => b.content[0].text), ['가짜 문단', '굵은 가짜', '가짜 끝', '더한 가짜']);
  assert.deepEqual(added.doc.doc.content[1].content[0].marks, [{type:'strong'}]);
  assert.equal(added.raw_text, toPlain(added.doc));
  const edited = applyDayLines(row, before, ['고친 가짜 문단', '굵은 가짜', '가짜 끝']);
  assert.equal(edited.doc.doc.content[0].content[0].text, '고친 가짜 문단');
  const removed = applyDayLines(row, before, ['가짜 문단', '굵은 가짜']);
  assert.equal(removed.doc.doc.content.length, 2);
  // A line with a format is not edited here (the screen tells to edit it in the diary).
  assert.throws(() => applyDayLines(row, before, ['가짜 문단', '고친 굵은', '가짜 끝']), e => e.code === 'line_formatted');
  // A paragraph with line breaks: each piece is a line.
  const br = docRow({type:'paragraph', attrs:{style:'body2'}, content:[{type:'text', text:'윗 가짜'}, {type:'hard_break'}, {type:'text', text:'아랫 가짜'}]});
  const two = applyDayLines(br, ['윗 가짜', '아랫 가짜'], ['윗 가짜']);
  assert.deepEqual(dayLines(two), ['윗 가짜']);
  // The last line gone: no letters, no doc.
  const last = applyDayLines(docRow(P('하나')), ['하나'], []);
  assert.deepEqual([last.raw_text, last.doc], ['', null]);
});

const runtime = handler => {
  const calls = [];
  return {calls, context:{read:() => ({workspace:{id:'w'}, user:{id:'u'}})}, api:async (path, o = {}) => { calls.push({path, ...o}); return handler(path, o); }};
};

test('save path: the day\'s diary row gets the new line (with its doc); a photo day keeps its row when its last line goes', async () => {
  const m = await mod;
  const row = docRow(P('가짜 문단'));
  let rt = runtime((path, o) => [{...row, ...o.body}]);
  const saved = await m.changeWorkDay({day:'2026-10-06', row, change:m.addLine('홈에서 쓴 가짜')}, rt);
  assert.equal(rt.calls[0].method, 'PATCH'); assert.match(rt.calls[0].path, /kind=eq\.diary/); assert.match(rt.calls[0].path, /updated_at=eq\.u1/);
  assert.deepEqual(dayLines(saved.row), ['가짜 문단', '홈에서 쓴 가짜']);
  assert.deepEqual(rt.calls[0].body.doc.doc.content.map(b => b.content[0].text), ['가짜 문단', '홈에서 쓴 가짜']);
  // Last line removed on a day that still has photos: PATCH (letters empty), not DELETE.
  const photoDay = {id:'d2', raw_text:'하나', doc:null, updated_at:'u2', attachments:[{drive_file_id:'f', mime_type:'image/jpeg'}]};
  rt = runtime((path, o) => [{...photoDay, ...o.body}]);
  const kept = await m.changeWorkDay({day:'2026-10-06', row:photoDay, change:m.removeLine(0, '하나')}, rt);
  assert.equal(rt.calls[0].method, 'PATCH'); assert.equal(rt.calls[0].body.raw_text, ''); assert.ok(kept.row);
  // A formatted line is refused before any write.
  const bold = docRow({type:'paragraph', attrs:{style:'body2'}, content:[{type:'text', text:'굵게', marks:[{type:'strong'}]}]});
  rt = runtime(() => []);
  await assert.rejects(m.changeWorkDay({day:'2026-10-06', row:bold, change:m.editLine(0, '굵게', '고침')}, rt), e => e.code === 'line_formatted');
  assert.equal(rt.calls.length, 0);
});
