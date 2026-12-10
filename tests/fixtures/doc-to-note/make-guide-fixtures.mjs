// DOCIMP5 시험 문서 만들기: node tests/fixtures/doc-to-note/make-guide-fixtures.mjs
// 한국 공문서식 해설서 모양(지어낸 글 — 실제 단체·사람·자료와 관계없음): 표지(테두리 상자 안 제목)·목차 쪽(쪽 번호가 오른쪽 끝)·
// □/○/■/- 글머리·내어쓰기(둘째 줄이 글머리 뒤로 들여 쓰임)로 줄 넘기는 긴 문장·칸 사이가 떨어진 표(병합 칸)·배경 칠한 요약 상자·
// 글꼴 기호 대응이 그림 글자(◻)로 나온 글머리. 같은 글을 guide.pdf(Chromium 인쇄)와 guide.hwpx(rhwp 바탕 머리)로 만들고
// guide-expected.json(노트로 옮긴 뒤 기대 모양)을 쓴다. 전역 playwright·unzip 필요(make-fixtures.mjs와 같음).
import {createRequire} from 'node:module';
import {writeFileSync} from 'node:fs';
import {deflateRawSync, crc32} from 'node:zlib';
import {fileURLToPath} from 'node:url';
import {dirname, join} from 'node:path';

const {chromium} = createRequire(import.meta.url)('playwright');
const DIR = dirname(fileURLToPath(import.meta.url));
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export const TITLE = '가상 협약 해설서';
const HEADER = '가상 협약 해설서(시험)';
const CH = ['Ⅰ. 가상 임금 협약(잠정)', 'Ⅱ. 가상 부속 합의(잠정) 해설', 'Ⅲ. 가상 시행 일정'];
const TABLE = [
  [{text:'구분', head:1}, {text:'정액 인상', head:1}, {text:'차등 인상', head:1}, {text:'합계', head:1}],
  [{text:'인상액'}, {text:'70,000원/월'}, {text:'2,000원/월'}, {text:'72,000원/월'}],
  [{text:'적용 대상'}, {text:'지어낸 예시 금액(전 직원, 차등은 1~5호봉)', colspan:3}],
];
// 쪽마다 블록. b = 글머리 문단(내어쓰기), sub = 한 단 더 들여 쓴 글머리, box = 배경 칠한 요약 상자(테두리 하나), emoji = 원문 □가 그림 글자 ◻로 나온 줄.
const PAGES = [
  [{t:'cover'}],
  [{t:'toc'}],
  [
    {t:'h1', text:CH[0]},
    {t:'b', text:'□ 인상 내용'},
    {t:'b', text:'○ 기본급은 정액 인상과 차등 인상을 함께 적용하며, 전체 인상 재원은 가상 기준 연도의 총액 대비 일정 비율로 정하되 연간 소요액은 약 2조 2,079억원임'},
    {t:'b', text:'○ 차등 인상은 1~5호봉에 한하여 적용함'},
    {t:'b', text:'◻ 세부 금액', want:'□ 세부 금액'},
    {t:'table'},
    {t:'b', text:'- 위 표의 금액은 모두 지어낸 예시이며 실제 자료와 관계없음'},
  ],
  [
    {t:'h1', text:CH[1]},
    {t:'box', text:'○ 이 부속 합의는 시험 문서를 위해 지어낸 내용으로, 실제 단체·사람·자료와 아무 관계가 없으며 읽는 방법을 시험하는 데에만 씀'},
    {t:'b', text:'■ 적용 범위'},
    {t:'b', text:'○ 부속 합의는 본 협약과 같은 날부터 적용하며, 세부 기준은 가상의 운영 위원회가 따로 정하는 바에 따르되 필요한 경우 양측이 협의하여 다시 정할 수 있음'},
    {t:'sub', text:'- 협의 결과는 서면으로 남김'},
  ],
  [
    {t:'h1', text:CH[2]},
    {t:'b', text:'○ 이 협약은 서명한 날부터 시행함.'},
    {t:'b', text:'○ 다음 협의는 가상 기준 연도 말까지 시작함.'},
  ],
];

// ---------- PDF ----------
function blockHtml(b) {
  switch (b.t) {
    case 'cover': return `<div class="cover-box"><p class="cover-title">${esc(TITLE)}</p></div><p class="cover-date">2099. 1.</p><p class="cover-org">가상지부</p>`;
    case 'toc': return `<p class="toc-title">목 차</p>${CH.map((c, i) => `<div class="toc"><span>${esc(c)}</span><span>${3 + i}</span></div>`).join('')}`;
    case 'h1': return `<p class="h1">${esc(b.text)}</p>`;
    case 'b': return `<p class="b">${esc(b.text)}</p>`;
    case 'sub': return `<p class="b sub">${esc(b.text)}</p>`;
    case 'box': return `<div class="box"><p class="b">${esc(b.text)}</p></div>`;
    case 'table': return `<table>${TABLE.map(r => `<tr>${r.map(c => `<${c.head ? 'th' : 'td'}${c.colspan ? ` colspan="${c.colspan}"` : ''}>${esc(c.text)}</${c.head ? 'th' : 'td'}>`).join('')}</tr>`).join('')}</table>`;
    default: throw new Error('모르는 블록 ' + b.t);
  }
}
function pdfHtml() {
  const pages = PAGES.map((blocks, i) => {
    const n = i + 1;
    const head = n > 1 ? `<div class="head">${esc(HEADER)}</div><div class="foot">- ${n} -</div>` : '';
    return `<section class="page${n === 1 ? ' cover' : ''}">${head}<div class="body">${blocks.map(blockHtml).join('')}</div></section>`;
  }).join('');
  return `<!doctype html><html lang="ko"><meta charset="utf-8"><title>${esc(TITLE)}</title><style>
@page{size:A4;margin:0}body{margin:0;font-family:'Noto Serif CJK KR',serif;color:#111}
.page{width:210mm;height:297mm;box-sizing:border-box;padding:22mm 22mm 20mm;position:relative;page-break-after:always;overflow:hidden}
.head{position:absolute;top:10mm;right:22mm;font-size:8.5pt;color:#555}.foot{position:absolute;bottom:9mm;left:0;right:0;text-align:center;font-size:9pt}
.cover{display:flex;flex-direction:column;justify-content:center;text-align:center}
.cover-box{border:1pt solid #333;padding:8mm;margin:0 20mm}.cover-title{font-size:26pt;margin:0}.cover-date{font-size:12pt;margin-top:20mm}.cover-org{font-size:12pt}
.toc-title{font-family:'Noto Sans CJK KR',sans-serif;font-weight:700;font-size:16pt;text-align:center;margin:0 0 8mm}
.toc{display:flex;justify-content:space-between;font-family:'Noto Sans CJK KR',sans-serif;font-weight:700;font-size:12pt;margin:0 0 4mm}
.h1{font-family:'Noto Sans CJK KR',sans-serif;font-weight:700;font-size:16pt;margin:0 0 5mm}
.b{font-size:10.5pt;line-height:1.75;margin:0 0 2.5mm;padding-left:1.3em;text-indent:-1.3em;text-align:justify;word-break:keep-all;white-space:break-spaces}
.sub{margin-left:2.6em}
.box{border:0.8pt solid #333;background:#e9edf2;padding:3mm 4mm;margin:0 0 4mm}.box .b{margin:0}
table{border-collapse:separate;border-spacing:3px;margin:2mm auto 4mm;font-size:10pt}th,td{border:0.8pt solid #333;padding:1.6mm 4mm;text-align:center}th{background:#e6e9ee}
</style><body>${pages}</body></html>`;
}

// ---------- HWPX ----------
const NS = 'xmlns:ha="http://www.hancom.co.kr/hwpml/2011/app" xmlns:hp="http://www.hancom.co.kr/hwpml/2011/paragraph" xmlns:hp10="http://www.hancom.co.kr/hwpml/2016/paragraph" xmlns:hs="http://www.hancom.co.kr/hwpml/2011/section" xmlns:hc="http://www.hancom.co.kr/hwpml/2011/core" xmlns:hh="http://www.hancom.co.kr/hwpml/2011/head" xmlns:hhs="http://www.hancom.co.kr/hwpml/2011/history" xmlns:hm="http://www.hancom.co.kr/hwpml/2011/master-page" xmlns:hpf="http://www.hancom.co.kr/schema/2011/hpf" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:opf="http://www.idpf.org/2007/opf/" xmlns:ooxmlchart="http://www.hancom.co.kr/hwpml/2016/ooxmlchart" xmlns:hwpunitchar="http://www.hancom.co.kr/hwpml/2016/HwpUnitChar" xmlns:epub="http://www.idpf.org/2007/ops" xmlns:config="urn:oasis:names:tc:opendocument:xmlns:config:1.0"';
let pid = 0;
const sub = inner => `<hp:subList id="" textDirection="HORIZONTAL" lineWrap="BREAK" vertAlign="TOP" linkListIDRef="0" linkListNextIDRef="0" textWidth="0" textHeight="0" hasTextRef="0" hasNumRef="0">${inner}</hp:subList>`;
const para = (style, runs, pageBreak = 0) => `<hp:p id="${pid++}" paraPrIDRef="${style}" styleIDRef="${style}" pageBreak="${pageBreak}" columnBreak="0" merged="0">${runs}</hp:p>`;
// 글자 모양: 0 = 10pt(본문), 5 = 16pt, 6 = 11pt(sample.hwpx 머리).
const run = (inner, cp = 0) => `<hp:run charPrIDRef="${cp}">${inner}</hp:run>`;
const t = s => `<hp:t>${esc(s)}</hp:t>`;
function tableXml(rows, cols) {
  const taken = new Set(), trs = rows.map((r, ri) => {
    let col = 0;
    return `<hp:tr>${r.map(c => {
      while (taken.has(ri + ':' + col)) col++;
      for (let dc = 0; dc < (c.colspan || 1); dc++) taken.add(ri + ':' + (col + dc));
      const inner = Array.isArray(c.paras) ? c.paras.join('') : para(0, run(t(c.text)));
      const x = `<hp:tc name="" header="${c.head ? 1 : 0}" hasMargin="0" protect="0" editable="0" dirty="0" borderFillIDRef="2">${sub(inner)}<hp:cellAddr colAddr="${col}" rowAddr="${ri}"/><hp:cellSpan colSpan="${c.colspan || 1}" rowSpan="1"/><hp:cellSz width="${10630 * (c.colspan || 1)}" height="1500"/><hp:cellMargin left="510" right="510" top="141" bottom="141"/></hp:tc>`;
      col += c.colspan || 1; return x;
    }).join('')}</hp:tr>`;
  }).join('');
  return `<hp:tbl id="${1000 + pid}" zOrder="0" numberingType="TABLE" textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" pageBreak="CELL" repeatHeader="1" rowCnt="${rows.length}" colCnt="${cols}" cellSpacing="0" borderFillIDRef="2" noAdjust="0"><hp:sz width="42520" widthRelTo="ABSOLUTE" height="${1500 * rows.length}" heightRelTo="ABSOLUTE" protect="0"/><hp:pos treatAsChar="1" affectLSpacing="0" flowWithText="1" allowOverlap="0" holdAnchorAndSO="0" vertRelTo="PARA" horzRelTo="COLUMN" vertAlign="TOP" horzAlign="LEFT" vertOffset="0" horzOffset="0"/><hp:outMargin left="0" right="0" top="0" bottom="0"/><hp:inMargin left="510" right="510" top="141" bottom="141"/>${trs}</hp:tbl>`;
}
// 테두리 상자(1×1 표) 안 문단들.
const frame = paras => tableXml([[{paras}]], 1);
function sectionXml(secPr) {
  const out = [];
  const headCtrl = `<hp:ctrl><hp:header id="1" applyPageType="BOTH">${sub(para(0, run(t(HEADER))))}</hp:header></hp:ctrl><hp:ctrl><hp:pageNum pos="BOTTOM_CENTER" formatType="DIGIT" sideChar="-"/></hp:ctrl>`;
  PAGES.forEach((blocks, pi) => blocks.forEach((b, bi) => {
    const brk = pi > 0 && bi === 0 ? 1 : 0;
    if (b.t === 'cover') {
      out.push(para(0, run(secPr + headCtrl) + run(frame([para(0, run(t(TITLE), 5))]))));
      out.push(para(0, run(t('2099. 1.'), 6)));
      out.push(para(0, run(t('가상지부'), 6)));
      return;
    }
    if (b.t === 'toc') {
      out.push(para(0, run(t('목 차'), 5), brk));
      // 차례 줄: 제목 + 점선 탭 + 쪽 번호(한글 '차례 만들기' 모양).
      CH.forEach((c, i) => out.push(para(0, run(t(c) + `<hp:t><hp:tab width="4000" leader="3" type="2"/>${3 + i}</hp:t>`, 6))));
      return;
    }
    if (b.t === 'h1') { out.push(para(2, run(t(b.text), 5), brk)); return; }
    if (b.t === 'table') { out.push(para(0, run(tableXml(TABLE, 4)))); return; }
    if (b.t === 'box') { out.push(para(0, run(frame([para(0, run(t(b.text)))])))); return; }
    out.push(para(0, run(t(b.text)), brk));
  }));
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes" ?><hs:sec ${NS}>${out.join('')}</hs:sec>`;
}
function zip(entries) {
  const parts = [], central = [];
  let off = 0;
  for (const [name, data, store] of entries) {
    const buf = Buffer.isBuffer(data) ? data : Buffer.from(data, 'utf8'), body = store ? buf : deflateRawSync(buf), nm = Buffer.from(name, 'utf8'), crc = crc32(buf);
    const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x0800, 6); h.writeUInt16LE(store ? 0 : 8, 8);
    h.writeUInt32LE(0, 10); h.writeUInt32LE(crc, 14); h.writeUInt32LE(body.length, 18); h.writeUInt32LE(buf.length, 22); h.writeUInt16LE(nm.length, 26); h.writeUInt16LE(0, 28);
    parts.push(h, nm, body);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8); c.writeUInt16LE(store ? 0 : 8, 10);
    c.writeUInt32LE(0, 12); c.writeUInt32LE(crc, 16); c.writeUInt32LE(body.length, 20); c.writeUInt32LE(buf.length, 24); c.writeUInt16LE(nm.length, 28); c.writeUInt32LE(off, 42);
    central.push(c, nm); off += 30 + nm.length + body.length;
  }
  const cd = Buffer.concat(central), e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(entries.length, 8); e.writeUInt16LE(entries.length, 10); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(off, 16);
  return Buffer.concat([...parts, cd, e]);
}

// ---------- 기대값 ----------
// 표지·목차 쪽은 노트에 없다(장이 목차에서 한 번 더 생기지 않음). 글머리 줄마다 문단 하나(줄 넘긴 문장은 한 문단으로 이어짐),
// 요약 상자 글은 표가 아니라 문단, 그림 글자 ◻는 원문 기호 □로, 표는 4열 3줄(병합 칸 1개).
function expected() {
  const notes = [{title:TITLE, blocks:[]}];
  let cur = null;
  for (const blocks of PAGES) for (const b of blocks) {
    if (b.t === 'h1') { cur = {title:b.text, blocks:[]}; notes.push(cur); continue; }
    if (b.t === 'b' || b.t === 'sub' || b.t === 'box') cur.blocks.push({type:'paragraph', text:b.want || b.text});
    else if (b.t === 'table') cur.blocks.push({type:'table', rows:TABLE.length, cols:4, merged:1, cells:TABLE.map(r => r.map(c => c.text))});
  }
  return {
    note:'지어낸 해설서 모양 시험 문서(DOCIMP5). guide.pdf·guide.hwpx 모두 이 모양이 나와야 한다.',
    pages:PAGES.length, dropLines:[HEADER, '목 차', '2099. 1.', '가상지부', '- 2 -', '- 3 -'], notes,
  };
}

const browser = await chromium.launch();
const page = await browser.newPage({deviceScaleFactor:1});
await page.setContent(pdfHtml(), {waitUntil:'load'});
await page.pdf({path:join(DIR, 'guide.pdf'), format:'A4', printBackground:true, preferCSSPageSize:true});
await browser.close();

const {execFileSync} = await import('node:child_process');
const sample = join(DIR, '..', 'hwp-lab', 'sample.hwpx');
const pick = name => execFileSync('unzip', ['-p', sample, name], {maxBuffer:1 << 24});
const header = pick('Contents/header.xml').toString('utf8');
const sec0 = pick('Contents/section0.xml').toString('utf8');
const secPr = sec0.slice(sec0.indexOf('<hp:secPr'), sec0.indexOf('</hp:secPr>') + '</hp:secPr>'.length) + '<hp:ctrl><hp:colPr id="" type="NEWSPAPER" layout="LEFT" colCount="1" sameSz="1" sameGap="0"/></hp:ctrl>';
const hpf = pick('Contents/content.hpf').toString('utf8').replace('<opf:title/>', `<opf:title>${esc(TITLE)}</opf:title>`);
writeFileSync(join(DIR, 'guide.hwpx'), zip([
  ['mimetype', 'application/hwp+zip', true],
  ['version.xml', pick('version.xml')],
  ['META-INF/container.xml', pick('META-INF/container.xml')],
  ['META-INF/manifest.xml', pick('META-INF/manifest.xml')],
  ['Contents/content.hpf', hpf],
  ['Contents/header.xml', header],
  ['Contents/section0.xml', sectionXml(secPr)],
  ['settings.xml', pick('settings.xml')],
]));
writeFileSync(join(DIR, 'guide-expected.json'), JSON.stringify(expected(), null, 1) + '\n');
console.log('만듦: guide.pdf, guide.hwpx, guide-expected.json');
