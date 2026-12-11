// NOTE-파일로노트(요청 #4019) 바꾸기 부품 시험: 지어낸 PDF·HWPX → 노트 나무가 원문 차례(글·표·그림·각주)와 같은지,
// 머리말·쪽 번호가 빠지는지, 50쪽을 읽는지, 상한(100,000자)을 넘는 문서를 장 → 절 → (계속) 순서로 나누는지, 깨진 파일을 깔끔히 거절하는지.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {crc32} from 'node:zlib';
import {fileURLToPath} from 'node:url';
import {dirname, join} from 'node:path';
import {buildNoteTree, docOf, plainOf, flattenTree, countNotes, joinLines, NOTE_TEXT_MAX, blockTextLength} from '../app/doc-note-model.mjs';
import * as R from '../app/pdf-note-read.mjs';
const {readPdf, trailingSpaces, linesOf, pageImages, pageScale, PAGE_CANVAS_MAX} = R;
import {readHwpx, zipEntries, parseXml, DocReadError} from '../app/hwpx-note-read.mjs';
import {makePdf, sentence, longReportPages} from './fixtures/doc-to-note/long-pdf.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const FIX = join(ROOT, 'tests/fixtures/doc-to-note');
const PDF_LIB = join(ROOT, 'app/pdf-lib/pdfjs-dist-6.3.289');
const expected = JSON.parse(readFileSync(join(FIX, 'expected.json'), 'utf8'));

// pdf.js는 Node에서 캔버스 없이 글·그리기 명령만 읽는다(경고 줄은 무시).
let libP = null;
function pdfLib() {
  if (!libP) libP = import(join(PDF_LIB, 'pdf.min.mjs')).then(lib => { lib.GlobalWorkerOptions.workerSrc = join(PDF_LIB, 'pdf.worker.min.mjs'); return lib; });
  return libP;
}
async function readPdfBytes(bytes) {
  const lib = await pdfLib();
  const task = lib.getDocument({data:new Uint8Array(bytes), isEvalSupported:false, cMapUrl:PDF_LIB + '/cmaps/', cMapPacked:true, verbosity:0});
  try { return await readPdf(lib, await task.promise); } finally { await task.destroy(); }
}

// 노트 본문(ed1) → 비교용 모양(expected.json과 같은 꼴).
const textOf = n => n.type === 'text' ? n.text : (n.content || []).map(textOf).join('');
function shape(note) {
  // 빈 노트의 빈 문단 한 줄(편집기 자리)은 비교에서 뺀다.
  return docOf(note).doc.content.filter(n => !(n.type === 'paragraph' && !textOf(n))).map(n => {
    if (n.type === 'heading') return {type:'heading', level:n.attrs.level, text:textOf(n)};
    if (n.type === 'table') {
      const rows = n.content.length, cells = n.content.flatMap(r => r.content);
      const cols = n.content[0].content.reduce((s, c) => s + (c.attrs.colspan || 1), 0);
      return {type:'table', rows, cols, merged:cells.filter(c => c.attrs.colspan > 1 || c.attrs.rowspan > 1).length};
    }
    if (n.type === 'image') return {type:'image', alt:n.attrs.alt};
    return {type:n.type, text:textOf(n)};
  });
}
function checkAgainstExpected(ir, label) {
  const tree = buildNoteTree(ir);
  const list = flattenTree(tree).map(x => x.note);
  assert.deepEqual(list.map(n => n.title), expected.notes.map(n => n.title), `${label}: 노트 제목 차례`);
  list.forEach((n, i) => assert.deepEqual(shape(n), expected.notes[i].blocks, `${label}: '${n.title}' 블록 차례`));
  // 맨 위 노트 = 1단, 장 = 2단.
  assert.equal(tree.depth, 1); assert.ok(tree.children.every(c => c.depth === 2 && !c.children.length));
  // 버릴 줄(머리말·쪽 번호·표지 부제)은 어느 노트 글에도 없다(머리말 글은 문서 제목과 같아 '줄 전체'로 본다).
  const all = list.map(n => docOf(n).doc.content.map(textOf)).flat();
  for (const d of expected.dropLines) assert.ok(!all.includes(d), `${label}: 버릴 줄 '${d}'가 남음`);
  assert.ok(!all.some(t => /지어낸 보고서 — 실제/.test(t)), `${label}: 표지 부제가 남음`);
  // 그림·표·각주 수.
  const flat = list.flatMap(n => shape(n));
  assert.equal(flat.filter(b => b.type === 'image').length, expected.images);
  assert.equal(flat.filter(b => b.type === 'table').length, expected.tables);
  assert.equal(flat.filter(b => b.type === 'blockquote' && /^\[각주 \d+\]/.test(b.text)).length, expected.footnotes);
  // 그림 막대 숫자(그림 안 글자)가 본문 문단으로 새지 않는다.
  assert.ok(!flat.some(b => b.type === 'paragraph' && /^(\d+시)+$|^\d{3,4}$/.test(b.text.replace(/\s/g, ''))), `${label}: 그림 안 글자가 문단으로 샘`);
  // 그림 자리는 '올리는 중' 표(wait)를 갖고 src는 비어 있다(흐름이 올린 뒤 채움).
  for (const n of list) for (const b of docOf(n).doc.content) if (b.type === 'image') { assert.equal(b.attrs.src, null); assert.match(b.attrs.wait, /^docimg-/); }
  return tree;
}

test('PDF 시험 문서: 글·표·그림·각주 차례가 원문과 같고 머리말·쪽 번호는 빠진다', async () => {
  const ir = await readPdfBytes(readFileSync(join(FIX, 'report.pdf')));
  assert.equal(ir.pages, expected.pages);
  assert.equal(ir.title, expected.notes[0].title);
  assert.equal(ir.figures.length, 2);
  // 그림 자리는 쪽 안의 실제 상자(잘라 그릴 곳).
  for (const f of ir.figures) { assert.ok(f.box[2] - f.box[0] > 100 && f.box[3] - f.box[1] > 80, '그림 상자 크기'); }
  checkAgainstExpected(ir, 'PDF');
});

test('HWPX 시험 문서: PDF와 같은 노트 나무(개요 스타일·병합 칸·그림·각주)', async () => {
  const ir = await readHwpx(readFileSync(join(FIX, 'report.hwpx')));
  assert.equal(ir.pages, expected.pages);
  assert.deepEqual(ir.images.map(i => i.name), ['BinData/image1.png', 'BinData/image2.png']);
  checkAgainstExpected(ir, 'HWPX');
});

test('줄 잇기: 줄 끝 글자가 띄어쓰기면 한 칸, 아니면 붙인다', () => {
  assert.equal(joinLines('그대로 노트', '에 옮겨져야', false), '그대로 노트에 옮겨져야');
  assert.equal(joinLines('시험 숫자로', '확인해 본다.', true), '시험 숫자로 확인해 본다.');
  assert.equal(joinLines('', '첫 줄', false), '첫 줄');
});

// ---------- 지어낸 50쪽 문서 ----------
test('50쪽 PDF: 머리말·쪽 번호를 버리고, 장마다 하위 노트, 쪽을 넘는 문단은 한 문단으로 잇는다', async () => {
  const pages = longReportPages(50);
  const t0 = Date.now();
  const ir = await readPdfBytes(makePdf(pages));
  const ms = Date.now() - t0;
  console.log(`50쪽 PDF 읽기 ${ms}ms`);
  assert.equal(ir.pages, 50);
  const all = ir.blocks.map(b => b.text || '').join('\n');
  assert.ok(!/Fictional Annual Report/.test(all), '머리말이 남음');
  assert.ok(!/^- \d+ -$/m.test(all), '쪽 번호가 남음');
  assert.equal(ir.blocks.filter(b => b.t === 'h' && b.level === 1).length, 5);
  // 쪽을 넘는 문단: '… and' + 다음 쪽 'carry over n.' 이 한 문단.
  assert.ok(ir.blocks.some(b => b.t === 'p' && / and carry over 2\.$/.test(b.text)), '쪽을 넘는 문단이 이어지지 않음');
  // 줄 끝 띄어쓰기를 지켜 단어가 붙지 않는다.
  const p1 = ir.blocks.find(b => b.t === 'p');
  assert.equal(p1.text, sentence(10, 24));
  const tree = buildNoteTree(ir);
  assert.equal(tree.children.length, 5);
  assert.deepEqual(tree.children.map(c => c.pages), [[1, 10], [11, 20], [21, 30], [31, 40], [41, 50]]);
  assert.ok(ms < 60000, '50쪽이 1분 안에 끝나야 함');
});

// 50쪽 HWPX: 시험 HWPX의 머리 부분을 쓰고 본문만 쪽 나눔 49번으로 새로 만든다(무압축 zip).
function zipStore(files) {
  const parts = [], central = []; let off = 0;
  for (const [name, data] of files) {
    const nb = Buffer.from(name), d = Buffer.from(data), crc = crc32(d);
    const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt32LE(crc, 14); h.writeUInt32LE(d.length, 18); h.writeUInt32LE(d.length, 22); h.writeUInt16LE(nb.length, 26);
    parts.push(h, nb, d);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt32LE(crc, 16); c.writeUInt32LE(d.length, 20); c.writeUInt32LE(d.length, 24); c.writeUInt16LE(nb.length, 28); c.writeUInt32LE(off, 42);
    central.push(c, nb);
    off += 30 + nb.length + d.length;
  }
  const cd = Buffer.concat(central), e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(files.length, 8); e.writeUInt16LE(files.length, 10); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(off, 16);
  return Buffer.concat([...parts, cd, e]);
}
async function fixtureEntries() {
  const {unzipEntry} = await import('../app/hwpx-note-read.mjs');
  const zip = zipEntries(readFileSync(join(FIX, 'report.hwpx')));
  const out = new Map();
  for (const [name, e] of zip) out.set(name, Buffer.from(await unzipEntry(e)));
  return out;
}
const xmlEsc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const hp = (style, text, pageBreak = 0) => `<hp:p paraPrIDRef="${style}" styleIDRef="${style}" pageBreak="${pageBreak}"><hp:run charPrIDRef="0"><hp:t>${xmlEsc(text)}</hp:t></hp:run></hp:p>`;
function sectionXml(body) {
  return `<?xml version="1.0" encoding="UTF-8"?><hs:sec xmlns:hs="http://www.hancom.co.kr/hwpml/2011/section" xmlns:hp="http://www.hancom.co.kr/hwpml/2011/paragraph" xmlns:hc="http://www.hancom.co.kr/hwpml/2011/core">${body}</hs:sec>`;
}

test('50쪽 HWPX: 쪽 나눔을 세고 장마다 하위 노트, 글상자·머리말은 섞이지 않는다', async () => {
  const files = await fixtureEntries();
  let body = '';
  for (let p = 1; p <= 50; p++) {
    if (p % 10 === 1) body += hp(2, `제${(p - 1) / 10 + 1}장 가상 장`, p > 1 ? 1 : 0);
    for (let k = 0; k < 5; k++) body += hp(0, `가상 문단 ${p}-${k}: 지어낸 글을 원문 그대로 옮긴다.`, k === 0 && p % 10 !== 1 ? 1 : 0);
  }
  body = `<hp:p paraPrIDRef="0" styleIDRef="0" pageBreak="0"><hp:run charPrIDRef="0"><hp:ctrl><hp:header><hp:subList><hp:p paraPrIDRef="0" styleIDRef="0"><hp:run charPrIDRef="0"><hp:t>머리말 글</hp:t></hp:run></hp:p></hp:subList></hp:header></hp:ctrl></hp:run></hp:p>` + body;
  files.set('Contents/section0.xml', sectionXml(body));
  const bytes = zipStore([...files.entries()].filter(([n]) => !n.endsWith('/')));
  const t0 = Date.now();
  const ir = await readHwpx(bytes);
  console.log(`50쪽 HWPX 읽기 ${Date.now() - t0}ms`);
  assert.equal(ir.pages, 50);
  assert.ok(!ir.blocks.some(b => /머리말 글/.test(b.text || '')));
  const tree = buildNoteTree(ir);
  assert.equal(tree.children.length, 5);
  assert.equal(tree.children[0].blocks.length, 50);
  assert.deepEqual(tree.children[4].pages, [41, 50]);
});

// ---------- 나누기(상한 100,000자) ----------
const P = (text, page = 1) => ({t:'p', text, page});
const H = (level, text, page = 1) => ({t:'h', level, text, page});
const big = (n, seed = 'ㄱ') => (seed + '가나다라마바사아자차카타파하 ').repeat(Math.ceil(n / 16)).slice(0, n).trim() + '.';

test('작은 문서(상한 아래, 장 둘 이하)는 나누지 않고 노트 하나', () => {
  const tree = buildNoteTree({title:'작은 문서', blocks:[H(1, '제1장 처음'), P('첫 글.'), H(1, '제2장 다음'), P('둘째 글.')]});
  assert.equal(tree.count, 1);
  assert.equal(shape(tree)[0].type, 'heading');
  assert.equal(shape(tree)[0].level, 1);
});

test('상한을 넘는 장은 절마다 3단 노트로, 절도 넘으면 같은 단에 (계속 n)', () => {
  const blocks = [P('머리 글.'), H(1, '제1장 큰 장', 1)];
  // 절 2.1: 60,000자, 절 2.2: 130,000자(→ 2개로 나뉨), 절 앞 글 1,000자.
  blocks.push(P(big(1000), 2));
  blocks.push(H(2, '1.1 앞 절', 3));
  for (let i = 0; i < 6; i++) blocks.push(P(big(10000), 3 + i));
  blocks.push(H(2, '1.2 큰 절', 10));
  for (let i = 0; i < 13; i++) blocks.push(P(big(10000), 10 + i));
  blocks.push(H(1, '제2장 작은 장', 30), P('작은 장 글.', 30), H(1, '제3장 끝', 31), P('끝 글.', 31));
  const tree = buildNoteTree({title:'큰 문서', blocks});
  assert.deepEqual(tree.children.map(c => c.title), ['제1장 큰 장', '제2장 작은 장', '제3장 끝']);
  const ch1 = tree.children[0];
  assert.deepEqual(ch1.children.map(c => c.title), ['1.1 앞 절', '1.2 큰 절', '1.2 큰 절 (계속 2)']);
  assert.ok(ch1.children.every(c => c.depth === 3));
  // 노트마다 글자 상한 아래, 나무는 3단을 넘지 않는다.
  for (const {note} of flattenTree(tree)) {
    assert.ok(note.blocks.reduce((s, b) => s + blockTextLength(b), 0) <= NOTE_TEXT_MAX, note.title);
    assert.ok(plainOf(note).length <= NOTE_TEXT_MAX);
    assert.ok(note.depth <= 3);
  }
  // 글을 하나도 잃지 않는다(나눈 노트들의 문단 수 = 원문 문단 수).
  const paras = flattenTree(tree).reduce((s, {note}) => s + note.blocks.filter(b => b.t === 'p').length, 0);
  assert.equal(paras, blocks.filter(b => b.t === 'p').length);
  assert.equal(countNotes(tree), tree.count);
});

test('제목이 하나도 없고 상한을 넘으면 1부·2부(쪽 범위)로 나눈다', () => {
  const blocks = []; for (let i = 0; i < 25; i++) blocks.push(P(big(10000), i + 1));
  const tree = buildNoteTree({title:'제목 없는 문서', blocks});
  assert.deepEqual(tree.children.map(c => c.title), ['1부 (1~10쪽)', '2부 (11~20쪽)', '3부 (21~25쪽)']);
  assert.equal(tree.blocks.length, 0);
});

test('표·각주·그림: 노트 블록으로 바뀌고 표 가운데서 자르지 않는다', () => {
  const rows = [[{text:'가', head:true, colspan:2}], [{text:'1'}, {text:'2'}]];
  const blocks = [P(big(99990)), {t:'table', rows, page:2}, P('각주 달린 글.', 2), {t:'img', ref:'x1', alt:'그림 1. 지어낸 그림', page:2}];
  blocks[2].fns = [{n:7, text:'지어낸 각주.'}];
  const tree = buildNoteTree({title:'표 문서', blocks}, {max:NOTE_TEXT_MAX});
  // 첫 문단 + 표가 상한을 넘으므로 표는 다음 노트로(표가 둘로 갈리지 않음).
  const notes = flattenTree(tree).map(x => x.note);
  const tables = notes.flatMap(n => shape(n)).filter(b => b.type === 'table');
  assert.equal(tables.length, 1); assert.equal(tables[0].merged, 1);
  const s = notes.flatMap(n => shape(n));
  const i = s.findIndex(b => b.text === '각주 달린 글.[7]');
  assert.ok(i >= 0); assert.deepEqual(s[i + 1], {type:'blockquote', text:'[각주 7] 지어낸 각주.'});
  assert.deepEqual(s[i + 2], {type:'image', alt:'그림 1. 지어낸 그림'});
});

test('열이 20개를 넘는 표는 줄마다 문단(노트 표 상한)', () => {
  const row = Array.from({length:22}, (_, i) => ({text:String(i)}));
  const tree = buildNoteTree({title:'넓은 표', blocks:[{t:'table', rows:[row, row]}]});
  const s = shape(tree);
  assert.equal(s.length, 2); assert.equal(s[0].type, 'paragraph'); assert.match(s[0].text, /^0 \| 1 \| 2/);
});

test('글은 글자로만 들어간다(태그 모양 글이 노드가 되지 않음)', async () => {
  const files = await fixtureEntries();
  files.set('Contents/section0.xml', sectionXml(hp(0, '<script>alert(1)</script> &amp; 글') + hp(0, '둘째')));
  const ir = await readHwpx(zipStore([...files.entries()]));
  const doc = docOf(buildNoteTree(ir));
  const json = JSON.stringify(doc);
  assert.ok(json.includes('<script>alert(1)</script> &amp; 글'));
  assert.ok(doc.doc.content.every(n => n.type === 'paragraph' && n.content.every(t => t.type === 'text')));
});

test('깨진 파일·압축 폭탄은 읽기 전에 오류 코드로 멈춘다(만들다 만 노트 없음 — 나무는 다 읽은 뒤에만 만든다)', async () => {
  await assert.rejects(readHwpx(Buffer.from('not a zip at all')), e => e instanceof DocReadError && e.code === 'not-zip');
  const ok = readFileSync(join(FIX, 'report.hwpx'));
  await assert.rejects(readHwpx(ok.subarray(0, ok.length - 200)), e => e instanceof DocReadError);
  const many = zipStore(Array.from({length:2001}, (_, i) => [`f${i}.txt`, 'x']));
  await assert.rejects(readHwpx(many), e => e.code === 'too-many-entries');
  await assert.rejects(readHwpx(zipStore([['mimetype', 'application/hwp+zip']])), e => e.code === 'no-section');
  // XML 파서: 속성·글자만, 엔티티는 글자로.
  const x = parseXml('<a:r x="1 &lt; 2"><b>가&#44032;</b><c/></a:r>');
  assert.equal(x.kids[0].name, 'r'); assert.equal(x.kids[0].attrs.x, '1 < 2'); assert.equal(x.kids[0].kids[0].kids[0], '가가');
});

// ---------- DOCIMP3: 사진 많은 디자인 PDF ----------
test('디자인 PDF: 큰 사진 쪽·스캔 쪽·깨진 글꼴 쪽은 쪽 그림 한 장 + 읽힌 글은 그 아래, 보통 쪽 사진은 그림마다', async () => {
  const {makeDesignPdf} = await import('./fixtures/doc-to-note/design-pdf.mjs');
  const ir = await readPdfBytes(makeDesignPdf());
  assert.equal(ir.title, 'Fictional Design Booklet');
  assert.deepEqual(ir.whole, [{page:2, why:'design'}, {page:4, why:'scan'}, {page:5, why:'font'}]);
  assert.deepEqual(ir.scanned, [4]);
  // 쪽 그림은 쪽 상자 전체, 보통 쪽(3쪽) 사진 세 장(RGB·CMYK·투명 가리개)은 따로.
  assert.deepEqual(ir.figures.map(f => [f.page, !!f.whole]), [[2, true], [3, false], [3, false], [3, false], [4, true], [5, true]]);
  for (const f of ir.figures.filter(f => f.whole)) assert.deepEqual(f.box, [0, 0, 595, 842]);
  // 2쪽: 쪽 그림이 맨 위, 그 아래 제목(자간 넓은 글이 붙어서)·사진 위에 얹힌 본문 문단.
  const p2 = ir.blocks.filter(b => b.page === 2);
  assert.deepEqual(p2.map(b => b.t), ['img', 'h', 'p']);
  assert.equal(p2[0].alt, '2쪽 전체');
  assert.equal(p2[1].text, 'BIGGER STRONGER');
  assert.match(p2[2].text, /^This fictional newsletter page/);
  // 5쪽: 깨진 글(사용자 정의 영역 글자)은 본문으로 넣지 않는다.
  assert.ok(!ir.blocks.some(b => /[-]/u.test(b.text || '')), '깨진 글자가 본문에 남음');
  assert.deepEqual(ir.blocks.filter(b => b.page === 5).map(b => b.alt), ['5쪽 전체']);
});

test('자간 넓은 글: 글자 사이 끼운 빈칸은 붙이고, 실제 빈칸 글자 자리와 보통 띄어쓰기는 그대로', async () => {
  const lib = await pdfLib();
  const S = lib.OPS.showText;
  const glyphs = s => [...s].map(ch => ({unicode:ch}));
  // '더 크 고 더 강 한'(pdf.js가 자간 틈에 빈칸을 끼운 글) + 실제 빈칸 글자는 낱말 뒤에만.
  const ops = {fnArray:[S, S, S], argsArray:[[glyphs('더 ')], [glyphs('크고 ')], [glyphs('더 강한')]]};
  const item = (str, x, w) => ({str, transform:[30, 0, 0, 30, x, 700], width:w, fontName:'f'});
  const items = [item('더', 40, 28), item('크 고', 112, 73), item('더', 230, 28), item('강 한', 300, 73)];
  const spaces = trailingSpaces(lib, ops, items);
  assert.equal(linesOf(items, spaces)[0].text, '더 크고 더 강한');
  // 글자마다 따로 놓인 자간 글(묶음 하나에 한 글자).
  const ops2 = {fnArray:[S], argsArray:[[glyphs('BIG BOX')]]};
  const one = [...'BIGBOX'].map((ch, k) => item(ch, 40 + k * 40 + (k >= 3 ? 30 : 0), 20));
  assert.equal(linesOf(one, trailingSpaces(lib, ops2, one))[0].text, 'BIG BOX');
  // 보통 글: 낱말 묶음 사이 위치 틈은 그대로 띄어쓰기(빈칸 글자가 없는 문서 포함).
  const ops3 = {fnArray:[S], argsArray:[[glyphs('가상의소식지본문')]]};
  const words = [item('가상의', 40, 80), item('소식지', 130, 80), item('본문', 220, 55)];
  assert.equal(linesOf(words, trailingSpaces(lib, ops3, words))[0].text, '가상의 소식지 본문');
});

test('그림 사진: 쪽마다 한 번 그리고, 큰 배율 실패는 작게 다시, 자르지 못한 그림은 쪽 그림 한 장으로', async () => {
  const page = {view:[0, 0, 595, 842]};
  const figs = [{ref:'p3f1', box:[50, 470, 270, 620]}, {ref:'p3f2', box:[320, 470, 540, 620]}, {ref:'p3f3', box:[50, 260, 270, 410]}];
  const blob = n => ({size:n});
  // 1) 큰 배율 그리기 실패 → 쪽 긴 변 1600px로 다시 → 세 장 모두.
  let draws = [];
  let out = await pageImages(page, figs, {draw:async (pg, s) => { draws.push(s); if (draws.length === 1) throw Object.assign(new Error('x'), {name:'RangeError'}); return {canvas:{}}; }, crop:async () => blob(10)});
  assert.equal(draws.length, 2);
  assert.ok(draws[0] > draws[1] && Math.abs(draws[1] * 842 - 1600) < 1, `배율 ${draws}`);
  assert.deepEqual([...out.images.keys()], ['p3f1', 'p3f2', 'p3f3']);
  assert.equal(out.page, null); assert.deepEqual(out.lost, []); assert.deepEqual(out.errors, ['RangeError']);
  // 2) 그림 둘을 못 자르면 → 쪽 그림 한 장이 첫 실패 자리를 대신하고, 나머지 실패 자리는 뺀다.
  out = await pageImages(page, figs, {draw:async () => ({canvas:{}}), crop:async (d, box) => { if (box === figs[0].box || box === figs[2].box) throw Object.assign(new Error('x'), {name:'EncodeError'}); return blob(box === page.view ? 99 : 10); }});
  assert.deepEqual([...out.images.keys()], ['p3f2']);
  assert.deepEqual(out.page, {ref:'p3f1w', blob:blob(99), replaces:['p3f1', 'p3f3']});
  assert.deepEqual(out.lost, []);
  // 3) 쪽을 아예 못 그리면 → 못 넣은 그림으로 센다(오류 이름만).
  out = await pageImages(page, figs, {draw:async () => { throw new TypeError('secret text'); }, crop:async () => blob(1)});
  assert.deepEqual(out.lost, ['p3f1', 'p3f2', 'p3f3']);
  assert.ok(out.errors.every(e => e === 'TypeError'));
  // 배율 상한: 작은 그림이어도 쪽 캔버스는 긴 변 4096px 안.
  assert.ok(pageScale([0, 0, 1190, 842], [{box:[0, 0, 40, 30]}]) * 1190 <= PAGE_CANVAS_MAX);
});

// ---------- DOCIMP5: 해설서 모양 문서(표지 상자·목차 쪽·글머리 내어쓰기·칸 사이 떨어진 표·요약 상자·그림 글자 글머리) ----------
const guide = JSON.parse(readFileSync(join(FIX, 'guide-expected.json'), 'utf8'));
function checkGuide(ir, label) {
  const list = flattenTree(buildNoteTree(ir)).map(x => x.note);
  // 목차 쪽 차례 줄이 장으로 한 번 더 생기지 않는다(장 셋, 같은 제목 없음).
  assert.deepEqual(list.map(n => n.title), guide.notes.map(n => n.title), `${label}: 노트 제목 차례`);
  list.forEach((n, i) => {
    const got = shape(n).map(b => b.type === 'table' ? {...b, cells:docOf(n).doc.content.find(x => x.type === 'table').content.map(r => r.content.map(textOf))} : b);
    assert.deepEqual(got, guide.notes[i].blocks, `${label}: '${n.title}' 블록 차례`);
  });
  const all = list.flatMap(n => docOf(n).doc.content.map(textOf));
  for (const d of guide.dropLines) assert.ok(!all.includes(d), `${label}: 버릴 줄 '${d}'가 남음`);
  assert.ok(!all.some(t => /[◻◼️]/u.test(t)), `${label}: 그림 글자 글머리가 남음`);
}
test('해설서 PDF: 표 격자(칸 사이 떨어진 테두리·병합)·줄 넘긴 문장 잇기·글머리 새 문단·목차 쪽·표지 상자·기호 글자', async () => {
  const ir = await readPdfBytes(readFileSync(join(FIX, 'guide.pdf')));
  assert.equal(ir.title, guide.notes[0].title);
  assert.equal(ir.figures.length, 0, '표·상자가 그림으로 잡힘');
  checkGuide(ir, '해설서 PDF');
});
test('해설서 HWPX: 칸 하나 상자는 문단으로, 목차(점선 탭 차례 줄)는 버림, 기호 글자는 원문 기호로', async () => {
  const ir = await readHwpx(readFileSync(join(FIX, 'guide.hwpx')));
  assert.equal(ir.title, guide.notes[0].title);
  checkGuide(ir, '해설서 HWPX');
});
test('같은 장 두 번 막기: 본문 없는 장 제목이 뒤에 다시 나오면 앞의 것을, 바로 이어진 같은 제목은 하나로', async () => {
  const {dedupeChapters} = await import('../app/doc-note-model.mjs');
  const h = text => ({t:'h', level:1, text}), p = text => ({t:'p', text});
  const blocks = [h('가상 약정'), h('가상 세부 약정 해설'), p('및'), h('가상 약정'), p('본문 하나입니다. 충분히 긴 글입니다.'), h('가상 세부 약정  해설'), p('본문 둘도 충분히 길게 쓴 문단입니다.'), h('가상 세부 약정 해설'), p('본문 셋')];
  assert.deepEqual(dedupeChapters(blocks).map(b => b.text), ['가상 약정', '본문 하나입니다. 충분히 긴 글입니다.', '가상 세부 약정  해설', '본문 둘도 충분히 길게 쓴 문단입니다.', '본문 셋']);
});
test('기호 글자: 그림 글자·기호 글꼴 번호를 원문 기호로, 모르는 사용자 정의 영역 글자는 그대로', async () => {
  const {cleanText, LIST_MARK} = await import('../app/doc-note-model.mjs');
  assert.equal(cleanText('◻ 세부'), '□ 세부');
  assert.equal(cleanText('◼️ 범위'), '■ 범위');
  assert.equal(cleanText(' 가  나'), '■ 가 ▪ 나');
  assert.equal(cleanText(''), '');
  for (const s of ['□ 가', '○ 나', '- 다', '① 라', '가. 마', '(1) 바', '1) 사', '※ 아']) assert.ok(LIST_MARK.test(s), s);
  for (const s of ['-3도', '1.5배', '가나다', '2조 2,079억원']) assert.ok(!LIST_MARK.test(s), s);
});
test('표 선: 한 경로의 부분 경로마다, 긋기 네모는 네 변으로', () => {
  const sp = R.subPaths([0, 0, 0, 1, 10, 0, 1, 10, 5, 1, 0, 5, 4, 0, 20, 0, 1, 20, 30, 0, 40, 0, 2, 41, 1, 42, 2, 43, 3], [0, 0, 43, 30]);
  assert.equal(sp.length, 3);
  assert.deepEqual(sp[0], {box:[0, 0, 10, 5], rect:true});
  assert.deepEqual(sp[1], {box:[20, 0, 20, 30], rect:false});
  assert.equal(sp[2].rect, false);
});
