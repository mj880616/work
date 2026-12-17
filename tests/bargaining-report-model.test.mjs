// BARGAIN ⑥(요청 4399번): 반기 교섭현황 보고 표 계산·표 복사 글자·.xlsx 묶음(설계 docs/design/bargaining-cases.md 6절). 가짜 자료(가상지부·가상공사).
import test from 'node:test';
import assert from 'node:assert/strict';
import {inflateRawSync} from 'node:zlib';
import {halfPeriod, currentHalf, halfYearRows, rowCells, tableHtml, tableTsv, xlsxEntries, reportFileName, REPORT_COLUMNS, reportDay} from '../app/bargaining-report-model.mjs';
import {writeZip, readZip} from '../app/weekly-hwpx/zip.mjs';

const orgs = [{id: 'o2', name: '가상 나 지부'}, {id: 'o1', name: '가상 가 지부'}];
const c = (id, f) => ({id, organization_id: 'o1', year: 2026, kind: 'wage', status: 'bargaining', counterpart: '가상공사', deleted_at: null, ...f});
const cases = [
  c('a', {first_session_on: '2026-03-02', signed_on: '2026-05-20', demand_summary: '정액\n인상', employer_summary: '동결', agreed_summary: '3%'}),     // 상반기 안 끝남
  c('b', {demand_sent_on: '2025-11-10', tentative_on: '2026-02-01', status: 'tentative'}),                                             // 작년 시작 → 올해 잠정
  c('c', {first_session_on: '2026-08-01', kind: 'collective'}),                                                                         // 하반기 시작(타결 없음)
  c('d', {first_session_on: '2025-03-01', signed_on: '2025-06-30'}),                                                                    // 작년에 끝남
  c('e', {organization_id: 'o2', first_session_on: '2026-04-01', kind: 'supplement'}),                                                 // 다른 조직(목록 첫째)
  c('f', {first_session_on: null, demand_sent_on: null}),                                                                               // 개시일 없음
  c('g', {first_session_on: '2026-01-05', deleted_at: '2026-02-01T00:00:00Z'}),                                                         // 휴지통
  c('h', {organization_id: 'zz', organization_name: '목록 밖 조직', first_session_on: '2026-02-01'}),
];

test('반기 기간·오늘이 든 반기·날짜 표기·파일 이름', () => {
  assert.deepEqual(halfPeriod(2026, 1), {from: '2026-01-01', to: '2026-06-30'});
  assert.deepEqual(halfPeriod(2026, 2), {from: '2026-07-01', to: '2026-12-31'});
  assert.equal(halfPeriod(1999, 1), null);
  assert.deepEqual(currentHalf('2026-12-16'), {year: 2026, half: 2});
  assert.deepEqual(currentHalf('2026-06-30'), {year: 2026, half: 1});
  assert.equal(reportDay('2026-03-02'), '2026.3.2');
  assert.equal(reportFileName({year: 2026, half: 1}), '교섭 현황 2026 상반기.xlsx');
  assert.equal(reportFileName({from: '2026-01-01', to: '2026-03-31'}), '교섭 현황 2026.1.1-2026.3.31.xlsx');
});

test('줄 고르기: 개시일~타결일(없으면 오늘)이 기간에 걸친 건만, 순서 = 조직 관리 순서 → 연도 → 구분', () => {
  const first = halfYearRows(cases, orgs, {...halfPeriod(2026, 1), today: '2026-12-16'});
  assert.deepEqual(first.map(r => r.id), ['e', 'b', 'a', 'h']);
  const second = halfYearRows(cases, orgs, {...halfPeriod(2026, 2), today: '2026-12-16'});
  assert.deepEqual(second.map(r => r.id), ['e', 'c', 'h']);
  // 오늘이 기간보다 앞이면 진행 중 건은 시작 날까지만 걸친다.
  assert.deepEqual(halfYearRows(cases, orgs, {...halfPeriod(2026, 2), today: '2026-05-01'}).map(r => r.id), ['c']);
  assert.deepEqual(halfYearRows(cases, orgs, {from: '2026-07-01', to: '2026-06-01', today: '2026-12-16'}), []);
});

test('칸 글자: 9칸, 잠정 표시, 표 복사 HTML·탭 글자(칸 안 줄바꿈 처리)', () => {
  const rows = halfYearRows(cases, orgs, {...halfPeriod(2026, 1), today: '2026-12-16'});
  const a = rows.find(r => r.id === 'a'), b = rows.find(r => r.id === 'b');
  assert.deepEqual(rowCells(a), ['가상 가 지부', '임협', '가상공사', '정액\n인상', '동결', '3%', '2026.3.2', '교섭진행중', '2026.5.20']);
  assert.equal(rowCells(b)[8], '2026.2.1(잠정)');
  assert.equal(rowCells(b)[6], '2025.11.10');
  assert.equal(rows.find(r => r.id === 'h').org, '목록 밖 조직');
  const tsv = tableTsv(rows).split('\n');
  assert.equal(tsv[0], REPORT_COLUMNS.join('\t'));
  assert.equal(tsv.length, rows.length + 1);
  assert.ok(tsv.every(line => line.split('\t').length === 9));
  assert.ok(tsv.some(line => line.includes('정액 인상')));
  const html = tableHtml(rows, '교섭 현황 <2026>');
  assert.match(html, /<caption>교섭 현황 &lt;2026&gt;<\/caption>/);
  assert.match(html, /정액<br>인상/);
  assert.equal((html.match(/<tr>/g) || []).length, rows.length + 1);
});

test('.xlsx: zip이 열리고 표 칸 값이 그대로, 위험 글자 없음', () => {
  const rows = halfYearRows(cases, orgs, {...halfPeriod(2026, 1), today: '2026-12-16'});
  rows[0].counterpart = '가상<&>"공사\u0001';
  const bytes = writeZip(xlsxEntries(rows, {sheet: '교섭 현황/2026'}));
  const files = new Map(readZip(bytes, {inflateRaw: b => inflateRawSync(b)}).map(f => [f.name, f.data]));
  const names = [...files.keys()].sort();
  assert.deepEqual(names, ['[Content_Types].xml', '_rels/.rels', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml', 'xl/workbook.xml', 'xl/worksheets/sheet1.xml']);
  const text = n => new TextDecoder().decode(files.get(n));
  const sheet = text('xl/worksheets/sheet1.xml');
  assert.equal((sheet.match(/<row /g) || []).length, rows.length + 1);
  assert.match(sheet, /<c r="A1" t="inlineStr" s="1"><is><t xml:space="preserve">조직명<\/t><\/is><\/c>/);
  assert.match(sheet, /가상&lt;&amp;&gt;&quot;공사</);
  assert.doesNotMatch(sheet, /\u0001/);
  assert.match(text('xl/workbook.xml'), /<sheet name="교섭 현황 2026" sheetId="1"/);
});
