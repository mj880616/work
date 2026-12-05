import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {zlib, SAMPLE} from '../scripts/weekly-hwpx/cli.mjs';
import {walk, kids, textOf} from '../app/weekly-hwpx/xml.mjs';
import {openHwpx, packHwpx, validateHwpx, readXml, setXml, headerStyles} from '../app/weekly-hwpx/hwpx.mjs';
import {extractBlankTemplate, buildReport, readReport, reportTexts} from './fixtures/weekly-engine.mjs';
import {makeFakeReport, DEMO_DATA} from '../scripts/weekly-hwpx/fixture.mjs';
import {DETAIL_HEADING_COLOR, CELL_TEXT_COLOR} from '../app/weekly-hwpx/colors.mjs';

// 한글 파일 글자 색(요청함 12/5): ① 세부 내용 (n) 소제목은 앱 화면과 같은 초록, ② 표 칸 글자는 모두 검정.
// 사용자 양식은 '작은 제목'을 남색, 표 칸 글자를 파랑으로 쓰는 일이 있다 → 시험 양식에도 그렇게 칠해 둔다(가짜 양식, 실제 문서 아님).
const NAVY = '#1F2A5C', BLUE = '#0000FF';
function coloredBlank() {
  const blank = extractBlankTemplate(makeFakeReport(openHwpx(new Uint8Array(readFileSync(SAMPLE)), zlib)));
  const header = readXml(blank, 'Contents/header.xml');
  const styles = headerStyles(header);
  const paint = (name, color) => {
    const id = styles.find(s => s.name === name).charPr;
    [...walk(header.root)].find(n => n.name === 'hh:charPr' && n.attrs.id === id).attrs.textColor = color;
  };
  paint('작은 제목', NAVY);
  paint('표내부', BLUE);
  setXml(blank, 'Contents/header.xml', header);
  return blank;
}
const colorOf = (header, id) => [...walk(header.root)].find(n => n.name === 'hh:charPr' && n.attrs.id === id).attrs.textColor.toUpperCase();
const inCells = root => { const out = []; const visit = (n, cell) => { if (n.name === 'hp:run' && cell) out.push(n); for (const c of n.children ?? []) if (c && c.name) visit(c, cell || n.name === 'hp:tc'); }; visit(root, false); return out; };

test('한글 파일: (n) 세부 내용 소제목은 앱 화면과 같은 초록이다', () => {
  const {pkg} = buildReport(coloredBlank(), DEMO_DATA);
  const header = readXml(pkg, 'Contents/header.xml'), sec = readXml(pkg, 'Contents/section0.xml');
  const heads = kids(sec.root, 'hp:p').filter(p => /^\(\d+\)/.test(textOf(p).trim()));
  assert.ok(heads.length >= 1);
  for (const p of heads) for (const r of kids(p, 'hp:run')) assert.equal(colorOf(header, r.attrs.charPrIDRef), DETAIL_HEADING_COLOR.toUpperCase());
  // 다른 제목 단계(1) 2) …)는 양식 색 그대로
  const other = kids(sec.root, 'hp:p').find(p => textOf(p).trim() === '2) 세부 내용');
  assert.equal(colorOf(header, kids(other, 'hp:run')[0].attrs.charPrIDRef), NAVY);
});

test('한글 파일: 표 칸 글자는 모두 검정(바뀐 줄 파랑·양식 파랑 포함), 표 밖 글자 색은 그대로', () => {
  const {pkg} = buildReport(coloredBlank(), DEMO_DATA);
  const header = readXml(pkg, 'Contents/header.xml'), sec = readXml(pkg, 'Contents/section0.xml');
  const runs = inCells(sec.root);
  assert.ok(runs.length > 20);
  for (const r of runs) assert.equal(colorOf(header, r.attrs.charPrIDRef), CELL_TEXT_COLOR.toUpperCase());
  // 표 밖의 '바뀐 글' 파랑(※ 줄 등)은 표 칸이 아니므로 건드리지 않는다
  const cellRuns = new Set(runs);
  const outside = [...walk(sec.root)].filter(n => n.name === 'hp:run' && !cellRuns.has(n) && n.attrs.charPrIDRef != null);
  assert.ok(outside.some(r => colorOf(header, r.attrs.charPrIDRef) === NAVY));
});

test('한글 파일: 색을 고쳐도 열림 구조·글·표 내용·쪽 모양은 그대로', () => {
  const blank = coloredBlank();
  const {pkg} = buildReport(blank, DEMO_DATA);
  const bytes = packHwpx(pkg, zlib);
  assert.deepEqual(validateHwpx(bytes, zlib).errors, []);
  const sec = readXml(pkg, 'Contents/section0.xml'), all = textOf(sec.root);
  for (const t of reportTexts(DEMO_DATA)) assert.ok(all.includes(t), t);
  const back = readReport(openHwpx(bytes, zlib));
  assert.equal(back.details[0].heading, '(1) 가짜 회의 정');
  // 쪽 모양(secPr)·글자 크기는 양식 그대로: 새 글자 모양은 색만 다르다
  const before = readXml(blank, 'Contents/header.xml'), after = readXml(pkg, 'Contents/header.xml');
  const strip = n => JSON.stringify([n.name, Object.entries(n.attrs).filter(([k]) => k !== 'id' && k !== 'textColor'), (n.children ?? []).map(c => (c.name ? strip(c) : c.text))]);
  const chars = h => [...walk(h.root)].filter(n => n.name === 'hh:charPr');
  const known = new Set(chars(before).map(strip));
  for (const c of chars(after)) assert.ok(known.has(strip(c)), '새 글자 모양은 기존 모양에서 색만 달라야 한다');
  assert.equal(JSON.stringify([...walk(sec.root)].filter(n => n.name === 'hp:secPr').map(n => n.attrs)), JSON.stringify([...walk(readXml(blank, 'Contents/section0.xml').root)].filter(n => n.name === 'hp:secPr').map(n => n.attrs)));
});

test('색 기준: 앱 화면 (n) 머리 초록(--ds-weekly-h3-ink)과 한글 파일 초록이 같은 값이다', () => {
  const css = readFileSync(new URL('../app/theme-tokens.css', import.meta.url), 'utf8');
  const m = /--ds-weekly-h3-ink:(#[0-9a-fA-F]{6})/.exec(css);
  assert.equal(m[1].toUpperCase(), DETAIL_HEADING_COLOR.toUpperCase());
});
