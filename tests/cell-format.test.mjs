// V91-BR2(이슈 3763): 주간 보고 표 칸 서식 — 빈 줄·굵게가 칸 글자(app/cell-format.mjs) → 편집기 → 다시 글자 → 묶음 칸 나누기 → 한글 파일까지 그대로.
// 이름·글은 모두 합성 값(실제 업무 글 아님).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {lineRuns, plainLine, cellLines, cellDoc, cellLetters, cellLineHtml, CELL_TOOLS} from '../app/cell-format.mjs';
import {areaCellParts, cellLines as areaLines, cellText, splitCellText} from '../app/weekly-area-cell.mjs';

const TEXT = '**가상 묶음 가**\n- 하나\n- 둘\n\n**가상 묶음 나**\n- 셋';

test('한 줄 굵게: 짝이 맞는 ** 만 굵게, 짝이 없는 ** 는 글자 그대로', () => {
  assert.deepEqual(lineRuns('앞 **굵은 글** 뒤'), [{text: '앞 ', bold: false}, {text: '굵은 글', bold: true}, {text: ' 뒤', bold: false}]);
  assert.deepEqual(lineRuns('별표 ** 하나'), [{text: '별표 ** 하나', bold: false}]);
  assert.equal(plainLine('**가** 나 **다**'), '가 나 다');
  assert.equal(cellLineHtml('a **<b>**'), '<p class="biz-hand-line">a <strong>&lt;b&gt;</strong></p>');
  assert.match(cellLineHtml(''), /cell-gap/);
});

test('칸 글 줄: 맨 앞·맨 뒤 빈 줄은 빼고 사이 빈 줄은 그대로', () => {
  assert.deepEqual(cellLines('\n\n가\n\n\n나  \n\n'), ['가', '', '', '나']);
});

test('칸 글 → 편집기 서식 문서 → 칸 글: 빈 줄·굵게가 그대로', () => {
  const doc = cellDoc(TEXT);
  const paras = doc.doc.content;
  assert.equal(paras.length, 6);
  assert.equal(paras[3].content, undefined, '빈 줄 = 빈 문단');
  assert.deepEqual(paras[0].content[0].marks, [{type: 'strong'}]);
  assert.equal(cellLetters(doc), TEXT);
  // 편집기가 끝에 두는 빈 문단·줄바꿈(Shift+Enter)·굵게 앞뒤 빈칸·이어진 굵게 조각
  const typed = {v: 'ed1', doc: {type: 'doc', content: [
    {type: 'paragraph', content: [{type: 'text', text: '가상 ', marks: [{type: 'strong'}]}, {type: 'text', text: '제목', marks: [{type: 'strong'}, {type: 'em'}]}, {type: 'text', text: ' 끝'}]},
    {type: 'paragraph', content: [{type: 'text', text: '- 첫'}, {type: 'hard_break'}, {type: 'text', text: '- 둘'}]},
    {type: 'paragraph'}, {type: 'paragraph', content: [{type: 'text', text: '다음'}]}, {type: 'paragraph'}, {type: 'paragraph'},
  ]}};
  assert.equal(cellLetters(typed), '**가상 제목** 끝\n- 첫\n- 둘\n\n다음');
  // 칸 편집기 단추 = 글자로 남는 것만
  assert.deepEqual([...CELL_TOOLS].sort(), ['redo', 'strong', 'symArrow', 'symBracket', 'symCircled', 'symDot', 'symNote', 'undo'].sort());
});

test('묶음 칸: 묶음 사이 빈 줄은 앞 칸 맨 뒤 빈 줄로 저장되고 다시 열어도 그 자리, 굵게는 글자 그대로', () => {
  const parts = areaCellParts({own: {space: 'a', body: '**가상 자기 묶음**\n- 자기 줄'}, subs: [{space: 's1', name: '가상 세부 1', body: ''}, {space: 's2', name: '가상 세부 2', body: ''}]});
  const typed = '**가상 자기 묶음**\n- 자기 줄\n\n◦ 가상 세부 1\n- **중요** 줄\n\n**◦ 가상 세부 2**\n- 둘째 칸\n\n';
  const {bodies, unknown} = splitCellText(typed, parts);
  assert.deepEqual(unknown, []);
  assert.deepEqual(Object.fromEntries(bodies), {a: '**가상 자기 묶음**\n- 자기 줄\n', s1: '- **중요** 줄\n', s2: '- 둘째 칸'});
  const again = areaCellParts({own: {space: 'a', body: bodies.get('a')}, subs: [{space: 's1', name: '가상 세부 1', body: bodies.get('s1')}, {space: 's2', name: '가상 세부 2', body: bodies.get('s2')}]});
  assert.deepEqual(areaLines(again), ['**가상 자기 묶음**', '- 자기 줄', '', '◦ 가상 세부 1', '- **중요** 줄', '', '◦ 가상 세부 2', '- 둘째 칸']);
  assert.equal(cellText(again), '**가상 자기 묶음**\n- 자기 줄\n\n◦ 가상 세부 1\n- **중요** 줄\n\n◦ 가상 세부 2\n- 둘째 칸');
  // 뒤에 묶음이 없으면 칸 끝 빈 줄은 보이지 않는다
  const alone = areaCellParts({own: {space: 'a', body: '- 자기 줄\n'}, subs: [{space: 's1', name: '가상 세부 1', body: ''}]});
  assert.deepEqual(areaLines(alone), ['- 자기 줄']);
});

test('한글 파일: 2. 1) 칸의 빈 줄은 빈 문단, **글** 은 굵은 글자 모양(같은 크기·글꼴, <hh:bold/>만 더함)', async () => {
  const {applyBizWindow, assembleDraft, editableRows, buildHwpx, prepareConfirmed, openConfirmed, startDraft} = await import('./fixtures/weekly-engine.mjs');
  const {openHwpx, packHwpx, readXml, validateHwpx} = await import('../app/weekly-hwpx/hwpx.mjs');
  const {walk, kids, kid, textOf} = await import('../app/weekly-hwpx/xml.mjs');
  const {zlib, SAMPLE} = await import('../scripts/weekly-hwpx/cli.mjs');
  const {makeFakeReport} = await import('../scripts/weekly-hwpx/fixture.mjs');
  const ME = '가짜담당 갑';
  const fake = packHwpx(makeFakeReport(openHwpx(new Uint8Array(readFileSync(SAMPLE)), zlib)), zlib);
  const {team, template} = prepareConfirmed(await openConfirmed(fake));
  const real = startDraft(team, {me: ME, date: ''});
  const mine = editableRows(real, ME);
  assert.ok(mine.length >= 1);
  const rows = mine.map((r, i) => ({area: r.area, task: r.task, lines: i === 0 ? ['**가상 묶음 가**', '- 하나', '', '**가상 묶음 나**', '- 둘', ''] : [`창 글 ${i}`], owner: ''}));
  const w = applyBizWindow(real, ME, rows);
  const bytes = await buildHwpx(template, assembleDraft(w.base, {summary: w.summary, owners: w.owners}));
  const pkg = openHwpx(bytes, zlib);
  const header = readXml(pkg, 'Contents/header.xml'), sec = readXml(pkg, 'Contents/section0.xml');
  const cell = [...walk(sec.root)].filter(n => n.name === 'hp:tc').find(tc => textOf(tc).includes('가상 묶음 가'));
  assert.ok(cell, '그 칸이 파일에 있다');
  const paras = [...walk(cell)].filter(n => n.name === 'hp:p').map(p => ({text: textOf(p), runs: kids(p, 'hp:run')}));
  assert.deepEqual(paras.map(p => p.text), ['가상 묶음 가', '- 하나', '', '가상 묶음 나', '- 둘'], '빈 줄 = 빈 문단, 칸 끝 빈 줄은 없음, ** 표기는 글자로 남지 않음');
  const charPr = id => [...walk(header.root)].find(n => n.name === 'hh:charPr' && n.attrs.id === id);
  const boldRun = paras[0].runs[0], plainRun = paras[1].runs[0];
  assert.ok(kid(charPr(boldRun.attrs.charPrIDRef), 'hh:bold'), '굵은 글자 모양');
  assert.ok(!kid(charPr(plainRun.attrs.charPrIDRef), 'hh:bold'), '보통 줄은 그대로');
  assert.equal(charPr(boldRun.attrs.charPrIDRef).attrs.height, charPr(plainRun.attrs.charPrIDRef).attrs.height, '크기는 같다');
  assert.deepEqual(validateHwpx(bytes, zlib).errors ?? [], []);
});

test('사업 보고 글자를 읽는 곳(주간 보고 2. 2)·주요 사업 창·한글 파일): &nbsp;·\\[·| 기호 없이, 서식 문서가 맞으면 그 줄대로 (PR #3768 남은 문제 2)', async () => {
  const {markdownLines} = await import('../app/cell-format.mjs');
  const {readLines, lettersOf} = await import('../app/meeting-doc.mjs');
  const {resultLines} = await import('../app/biz-detail-model.mjs');
  const {tableOf} = await import('../app/weekly-detail-tables.mjs');
  // 마크다운 사본(큰 창 결과를 글자로 바꾼 모양 — 칸 안 줄은 한 줄로 이어짐)
  const md = '위 문단\n\n&nbsp;\n\n| **합성 안건** 1\\. 첫째 2\\. 둘째 | \\[합성\\] 둘 |\n| --- | --- |\n\n## 합성 제목\n\n- 줄 &amp; 끝';
  assert.deepEqual(markdownLines(md), ['위 문단', '', '**합성 안건** 1. 첫째 2. 둘째', '[합성] 둘', '**합성 제목**', '- 줄 & 끝']);
  // 손으로 쓴 줄(마크다운 표시 없음)은 쓴 그대로
  assert.deepEqual(markdownLines('1) 하나\n- 둘\n\n셋'), ['1) 하나', '- 둘', '', '셋']);
  // 서식 문서가 맞으면(글자 = 그 문서의 사본) 표 칸 안 줄도 줄대로 읽는다
  const doc = {v: 'ed1', doc: {type: 'doc', content: [
    {type: 'paragraph', attrs: {style: 'body2'}, content: [{type: 'text', text: '위 문단'}]},
    {type: 'table', content: [{type: 'table_row', content: [{type: 'table_cell', content: [
      {type: 'paragraph', attrs: {style: 'body2'}, content: [{type: 'text', text: '합성 안건', marks: [{type: 'strong'}]}]},
      {type: 'paragraph', attrs: {style: 'body2'}, content: [{type: 'text', text: '1) 첫째'}]},
      {type: 'paragraph', attrs: {style: 'body2'}, content: [{type: 'text', text: '2) 둘째'}]}]}]}]},
  ]}};
  const row = {transcript_text: lettersOf(doc), transcript_doc: doc};
  assert.deepEqual(readLines(row, 'transcript_text'), ['위 문단', '**합성 안건**', '1) 첫째', '2) 둘째']);
  assert.deepEqual(resultLines(row), ['위 문단', '**합성 안건**', '1) 첫째', '2) 둘째']);
  // 글자만 바뀐 기록(서식 문서가 옛 것)은 글자를 읽는다
  assert.deepEqual(readLines({...row, transcript_text: '바뀐 글'}, 'transcript_text'), ['바뀐 글']);
  assert.equal(tableOf({id: 'm1', title: '합성', transcript_text: md}, {full: true}).body, '위 문단\n**합성 안건** 1. 첫째 2. 둘째\n[합성] 둘\n**합성 제목**\n- 줄 & 끝');
});
