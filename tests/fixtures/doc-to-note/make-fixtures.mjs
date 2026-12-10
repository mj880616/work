// NOTE-파일로노트 시험 문서 만들기: node tests/fixtures/doc-to-note/make-fixtures.mjs
// content.mjs(지어낸 글) 하나로 report.pdf(5쪽, Chromium 인쇄)·report.hwpx(같은 글, 쪽 나눔 4번)·그림 두 장·expected.json을 만든다.
// 만든 파일은 저장소에 함께 둔다(다음 구현 세션의 단위·화면 시험이 읽는다). 다시 만들면 PDF 안 만든 날짜만 바뀔 수 있다.
import {createRequire} from 'node:module';
import {writeFileSync} from 'node:fs';
import {deflateRawSync, crc32} from 'node:zlib';
import {fileURLToPath} from 'node:url';
import {dirname, join} from 'node:path';
import {TITLE, SUBTITLE, ORG, HEADER, PAGES, FOOTNOTES, CHART} from './content.mjs';

// playwright는 저장소 CI처럼 전역 설치(NODE_PATH)를 쓴다.
const {chromium} = createRequire(import.meta.url)('playwright');
const DIR = dirname(fileURLToPath(import.meta.url));
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// ---------- 그림 ----------
function chartSvg() {
  const W = 520, H = 220, max = Math.max(...CHART.map(c => c[1])), bw = 44, gap = (W - 40 - CHART.length * bw) / (CHART.length - 1);
  const bars = CHART.map(([label, v], i) => {
    const x = 30 + i * (bw + gap), h = Math.round(v / max * 160), y = 190 - h;
    return `<rect x="${x}" y="${y}" width="${bw}" height="${h}" fill="#5b7a99"/><text x="${x + bw / 2}" y="208" font-size="11" text-anchor="middle">${label}</text><text x="${x + bw / 2}" y="${y - 4}" font-size="10" text-anchor="middle">${v}</text>`;
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Noto Sans CJK KR, sans-serif"><line x1="24" y1="190" x2="${W - 6}" y2="190" stroke="#333"/>${bars}</svg>`;
}
// 사진 그림(지어낸 대여소 모습: 하늘·땅·기둥·바퀴 둘). 캔버스로 그려 PNG로 뽑는다.
const photoHtml = `<canvas id="c" width="480" height="300"></canvas><script>
const g=document.getElementById('c').getContext('2d');
const sky=g.createLinearGradient(0,0,0,200);sky.addColorStop(0,'#9cc3e6');sky.addColorStop(1,'#e8f1f8');g.fillStyle=sky;g.fillRect(0,0,480,200);
g.fillStyle='#8a8f86';g.fillRect(0,200,480,100);g.fillStyle='#c9c2b0';g.fillRect(0,230,480,30);
g.fillStyle='#3d5a73';g.fillRect(60,90,24,150);g.fillRect(380,90,24,150);g.fillRect(50,80,364,16);
g.strokeStyle='#222';g.lineWidth=6;for(const x of [170,290]){g.beginPath();g.arc(x,235,34,0,7);g.stroke();}
g.beginPath();g.moveTo(170,235);g.lineTo(230,190);g.lineTo(290,235);g.moveTo(230,190);g.lineTo(215,170);g.stroke();
</script>`;

// ---------- PDF ----------
function blockHtml(b) {
  const fn = b.fn ? `<sup>${b.fn})</sup>` : '';
  switch (b.t) {
    case 'title': return `<h1 class="cover-title">${esc(b.text)}</h1>`;
    case 'subtitle': return `<p class="cover-sub">${esc(b.text)}</p>`;
    case 'org': return `<p class="cover-org">${esc(b.text)}</p>`;
    case 'h1': return `<h2 class="h1">${esc(b.text)}</h2>`;
    case 'h2': return `<h3 class="h2">${esc(b.text)}</h3>`;
    case 'h3': return `<h4 class="h3">${esc(b.text)}</h4>`;
    case 'p': return `<p class="p">${esc(b.text)}${fn}</p>`;
    case 'table': return `<p class="cap">${esc(b.caption)}</p><table>${b.rows.map(r => `<tr>${r.map(c => `<${c.head ? 'th' : 'td'}${c.colspan ? ` colspan="${c.colspan}"` : ''}${c.rowspan ? ` rowspan="${c.rowspan}"` : ''}>${esc(c.text)}</${c.head ? 'th' : 'td'}>`).join('')}</tr>`).join('')}</table>`;
    case 'fig': return `<figure>${b.kind === 'vector' ? chartSvg() : '<img src="figure-photo.png" width="320">'}<figcaption>${esc(b.caption)}</figcaption></figure>`;
    default: throw new Error('모르는 블록 ' + b.t);
  }
}
function pdfHtml(photoDataUrl) {
  const pages = PAGES.map((blocks, i) => {
    const n = i + 1, notes = blocks.filter(b => b.fn).map(b => `<p>${b.fn}) ${esc(FOOTNOTES[b.fn])}</p>`).join('');
    const head = n > 1 ? `<div class="head">${esc(HEADER)}</div>` : '';
    const foot = n > 1 ? `<div class="foot">- ${n} -</div>` : '';
    return `<section class="page${n === 1 ? ' cover' : ''}">${head}<div class="body">${blocks.map(blockHtml).join('')}</div>${notes ? `<div class="notes">${notes}</div>` : ''}${foot}</section>`;
  }).join('');
  return `<!doctype html><html lang="ko"><meta charset="utf-8"><title>${esc(TITLE)}</title><style>
@page{size:A4;margin:0}body{margin:0;font-family:'Noto Serif CJK KR',serif;color:#111}
.page{width:210mm;height:297mm;box-sizing:border-box;padding:22mm 22mm 20mm;position:relative;page-break-after:always;overflow:hidden}
.head{position:absolute;top:10mm;right:22mm;font-size:8.5pt;color:#555}.foot{position:absolute;bottom:9mm;left:0;right:0;text-align:center;font-size:9pt}
.cover{display:flex;flex-direction:column;justify-content:center;text-align:center}.cover-title{font-size:26pt;margin:0 0 8mm}.cover-sub{font-size:12pt}.cover-org{font-size:12pt;margin-top:30mm}
.h1{font-family:'Noto Sans CJK KR',sans-serif;font-weight:700;font-size:17pt;margin:6mm 0 3mm}.h2{font-family:'Noto Sans CJK KR',sans-serif;font-weight:700;font-size:13.5pt;margin:5mm 0 2mm}.h3{font-family:'Noto Sans CJK KR',sans-serif;font-weight:700;font-size:11.5pt;margin:4mm 0 1.5mm}
.p{font-size:10.5pt;line-height:1.75;margin:0 0 3mm;text-align:justify;white-space:break-spaces}sup{font-size:7pt}
table{border-collapse:collapse;margin:0 auto 4mm;font-size:10pt}th,td{border:0.8pt solid #333;padding:1.6mm 5mm;text-align:center}th{background:#e6e9ee}
.cap{text-align:center;font-size:9.5pt;font-weight:700;margin:2mm 0}figure{margin:3mm 0;text-align:center}figcaption{font-size:9.5pt;margin-top:1.5mm}
.notes{position:absolute;left:22mm;right:22mm;bottom:17mm;border-top:0.6pt solid #333;padding-top:1.5mm;font-size:8pt;line-height:1.5}.notes p{margin:0}
</style><body>${pages.replace('figure-photo.png', photoDataUrl)}</body></html>`;
}

// ---------- HWPX ----------
// 바탕은 rhwp가 만든 tests/fixtures/hwp-lab/sample.hwpx의 머리 부분(header.xml 등)과 같은 모양. 스타일 번호: 0 바탕글, 2·3·4 개요 1·2·3.
const NS = 'xmlns:ha="http://www.hancom.co.kr/hwpml/2011/app" xmlns:hp="http://www.hancom.co.kr/hwpml/2011/paragraph" xmlns:hp10="http://www.hancom.co.kr/hwpml/2016/paragraph" xmlns:hs="http://www.hancom.co.kr/hwpml/2011/section" xmlns:hc="http://www.hancom.co.kr/hwpml/2011/core" xmlns:hh="http://www.hancom.co.kr/hwpml/2011/head" xmlns:hhs="http://www.hancom.co.kr/hwpml/2011/history" xmlns:hm="http://www.hancom.co.kr/hwpml/2011/master-page" xmlns:hpf="http://www.hancom.co.kr/schema/2011/hpf" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:opf="http://www.idpf.org/2007/opf/" xmlns:ooxmlchart="http://www.hancom.co.kr/hwpml/2016/ooxmlchart" xmlns:hwpunitchar="http://www.hancom.co.kr/hwpml/2016/HwpUnitChar" xmlns:epub="http://www.idpf.org/2007/ops" xmlns:config="urn:oasis:names:tc:opendocument:xmlns:config:1.0"';
const STYLE = {p: 0, title: 0, subtitle: 0, org: 0, cap: 0, h1: 2, h2: 3, h3: 4};
let pid = 0;
const sub = inner => `<hp:subList id="" textDirection="HORIZONTAL" lineWrap="BREAK" vertAlign="TOP" linkListIDRef="0" linkListNextIDRef="0" textWidth="0" textHeight="0" hasTextRef="0" hasNumRef="0">${inner}</hp:subList>`;
const para = (style, runs, pageBreak = 0) => `<hp:p id="${pid++}" paraPrIDRef="${style}" styleIDRef="${style}" pageBreak="${pageBreak}" columnBreak="0" merged="0">${runs}</hp:p>`;
const run = inner => `<hp:run charPrIDRef="0">${inner}</hp:run>`;
const t = s => `<hp:t>${esc(s)}</hp:t>`;
function cell(c, row, col) {
  return `<hp:tc name="" header="${c.head ? 1 : 0}" hasMargin="0" protect="0" editable="0" dirty="0" borderFillIDRef="2">${sub(para(0, run(t(c.text))))}<hp:cellAddr colAddr="${col}" rowAddr="${row}"/><hp:cellSpan colSpan="${c.colspan || 1}" rowSpan="${c.rowspan || 1}"/><hp:cellSz width="${10630 * (c.colspan || 1)}" height="${1500 * (c.rowspan || 1)}"/><hp:cellMargin left="510" right="510" top="141" bottom="141"/></hp:tc>`;
}
function tableXml(rows) {
  // 칸 자리(colAddr)는 위 줄 병합 칸을 건너뛰어 센다.
  const taken = new Set(), trs = rows.map((r, ri) => {
    let col = 0;
    return `<hp:tr>${r.map(c => {
      while (taken.has(ri + ':' + col)) col++;
      for (let dr = 0; dr < (c.rowspan || 1); dr++) for (let dc = 0; dc < (c.colspan || 1); dc++) taken.add((ri + dr) + ':' + (col + dc));
      const x = cell(c, ri, col); col += c.colspan || 1; return x;
    }).join('')}</hp:tr>`;
  }).join('');
  return `<hp:tbl id="${1000 + pid}" zOrder="0" numberingType="TABLE" textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" pageBreak="CELL" repeatHeader="1" rowCnt="${rows.length}" colCnt="4" cellSpacing="0" borderFillIDRef="2" noAdjust="0"><hp:sz width="42520" widthRelTo="ABSOLUTE" height="${1500 * rows.length}" heightRelTo="ABSOLUTE" protect="0"/><hp:pos treatAsChar="1" affectLSpacing="0" flowWithText="1" allowOverlap="0" holdAnchorAndSO="0" vertRelTo="PARA" horzRelTo="COLUMN" vertAlign="TOP" horzAlign="LEFT" vertOffset="0" horzOffset="0"/><hp:outMargin left="0" right="0" top="0" bottom="0"/><hp:inMargin left="510" right="510" top="141" bottom="141"/>${trs}</hp:tbl>`;
}
function picXml(ref, w, h) {
  const W = w * 75, H = h * 75; // 픽셀 → HWPUNIT(1px ≈ 75)
  return `<hp:pic id="${2000 + pid}" zOrder="1" numberingType="PICTURE" textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" href="" groupLevel="0" instid="${3000 + pid}" reverse="0"><hp:offset x="0" y="0"/><hp:orgSz width="${W}" height="${H}"/><hp:curSz width="${W}" height="${H}"/><hp:flip horizontal="0" vertical="0"/><hp:rotationInfo angle="0" centerX="${W / 2}" centerY="${H / 2}" rotateimage="1"/><hp:renderingInfo><hc:transMatrix e1="1" e2="0" e3="0" e4="0" e5="1" e6="0"/><hc:scaMatrix e1="1" e2="0" e3="0" e4="0" e5="1" e6="0"/><hc:rotMatrix e1="1" e2="0" e3="0" e4="0" e5="1" e6="0"/></hp:renderingInfo><hc:img binaryItemIDRef="${ref}" bright="0" contrast="0" effect="REAL_PIC" alpha="0"/><hp:imgRect><hc:pt0 x="0" y="0"/><hc:pt1 x="${W}" y="0"/><hc:pt2 x="${W}" y="${H}"/><hc:pt3 x="0" y="${H}"/></hp:imgRect><hp:imgClip left="0" right="${W}" top="0" bottom="${H}"/><hp:inMargin left="0" right="0" top="0" bottom="0"/><hp:imgDim dimwidth="${W}" dimheight="${H}"/><hp:effects/><hp:sz width="${W}" widthRelTo="ABSOLUTE" height="${H}" heightRelTo="ABSOLUTE" protect="0"/><hp:pos treatAsChar="1" affectLSpacing="0" flowWithText="1" allowOverlap="0" holdAnchorAndSO="0" vertRelTo="PARA" horzRelTo="COLUMN" vertAlign="TOP" horzAlign="LEFT" vertOffset="0" horzOffset="0"/><hp:outMargin left="0" right="0" top="0" bottom="0"/></hp:pic>`;
}
function sectionXml(secPr) {
  const out = [];
  // 첫 문단: 쪽 설정(secPr, sample.hwpx 그대로) + 머리말 + 쪽 번호(꼬리 가운데) + 표지 제목.
  const headCtrl = `<hp:ctrl><hp:header id="1" applyPageType="BOTH">${sub(para(0, run(t(HEADER))))}</hp:header></hp:ctrl><hp:ctrl><hp:pageNum pos="BOTTOM_CENTER" formatType="DIGIT" sideChar="-"/></hp:ctrl>`;
  PAGES.forEach((blocks, pi) => blocks.forEach((b, bi) => {
    const brk = pi > 0 && bi === 0 ? 1 : 0;
    const first = pi === 0 && bi === 0 ? run(secPr + headCtrl) : '';
    if (b.t === 'table') { out.push(para(0, run(t(b.caption)), brk)); out.push(para(0, run(tableXml(b.rows)))); return; }
    if (b.t === 'fig') { out.push(para(0, first + run(b.kind === 'vector' ? picXml('image1', 520, 220) : picXml('image2', 480, 300)), brk)); out.push(para(0, run(t(b.caption)))); return; }
    const fn = b.fn ? run(`<hp:ctrl><hp:footNote number="${b.fn}" suffixChar="41" instId="${4000 + b.fn}">${sub(para(0, run(t(FOOTNOTES[b.fn]))))}</hp:footNote></hp:ctrl>`) : '';
    out.push(para(STYLE[b.t], first + run(t(b.text)) + fn, brk));
  }));
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes" ?><hs:sec ${NS}>${out.join('')}</hs:sec>`;
}

// 최소 zip 쓰기(mimetype은 압축하지 않고 맨 앞).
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
// 노트로 옮긴 뒤 나와야 하는 블록 차례(머리말·쪽 번호·표지 부제는 없음, 각주는 그 문단 바로 아래, 장마다 하위 노트).
function expected() {
  const notes = [{title: TITLE, blocks: []}];
  let cur = notes[0];
  for (const blocks of PAGES) for (const b of blocks) {
    if (b.t === 'h1') { cur = {title: b.text, blocks: []}; notes.push(cur); continue; }
    if (b.t === 'title' || b.t === 'subtitle' || b.t === 'org') continue;
    if (b.t === 'h2' || b.t === 'h3') cur.blocks.push({type: 'heading', level: b.t === 'h2' ? 2 : 3, text: b.text});
    else if (b.t === 'p') { cur.blocks.push({type: 'paragraph', text: b.text + (b.fn ? `[${b.fn}]` : '')}); if (b.fn) cur.blocks.push({type: 'blockquote', text: `[각주 ${b.fn}] ${FOOTNOTES[b.fn]}`}); }
    else if (b.t === 'table') { cur.blocks.push({type: 'paragraph', text: b.caption}); cur.blocks.push({type: 'table', rows: b.rows.length, cols: 4, merged: b.rows.flat().filter(c => c.colspan || c.rowspan).length}); }
    else if (b.t === 'fig') cur.blocks.push({type: 'image', alt: b.caption});
  }
  return {
    note: '지어낸 시험 문서. 노트로 옮긴 뒤 기대하는 모양(docs/design/doc-to-note.md 4·7절). 맨 위 노트 + 장마다 하위 노트. 머리말·쪽 번호·표지 부제는 버린다.',
    pages: PAGES.length, header: HEADER, dropLines: [HEADER, '- 2 -', '- 3 -', '- 4 -', '- 5 -'],
    images: 2, tables: 1, footnotes: Object.keys(FOOTNOTES).length, notes,
  };
}

const browser = await chromium.launch();
const page = await browser.newPage({deviceScaleFactor: 1});
await page.setContent(photoHtml);
const photo = await page.locator('#c').screenshot({type: 'png'});
writeFileSync(join(DIR, 'figure-photo.png'), photo);
await page.setContent(`<body style="margin:0;background:#fff">${chartSvg()}</body>`);
const chart = await page.locator('svg').screenshot({type: 'png'});
writeFileSync(join(DIR, 'figure-chart.png'), chart);
await page.setContent(pdfHtml('data:image/png;base64,' + photo.toString('base64')), {waitUntil: 'load'});
await page.pdf({path: join(DIR, 'report.pdf'), format: 'A4', printBackground: true, preferCSSPageSize: true});
await browser.close();

// sample.hwpx(rhwp가 만든 것)의 머리 부분을 바탕으로 같은 글의 HWPX를 만든다.
const {execFileSync} = await import('node:child_process');
const sample = join(DIR, '..', 'hwp-lab', 'sample.hwpx');
const pick = name => execFileSync('unzip', ['-p', sample, name], {maxBuffer: 1 << 24});
const header = pick('Contents/header.xml').toString('utf8');
const sec0 = pick('Contents/section0.xml').toString('utf8');
const secPr = sec0.slice(sec0.indexOf('<hp:secPr'), sec0.indexOf('</hp:secPr>') + '</hp:secPr>'.length) + '<hp:ctrl><hp:colPr id="" type="NEWSPAPER" layout="LEFT" colCount="1" sameSz="1" sameGap="0"/></hp:ctrl>';
const hpf = pick('Contents/content.hpf').toString('utf8')
  .replace('<opf:title/>', `<opf:title>${esc(TITLE)}</opf:title>`)
  .replace('</opf:manifest>', '<opf:item id="image1" href="BinData/image1.png" media-type="image/png" isEmbeded="1"/><opf:item id="image2" href="BinData/image2.png" media-type="image/png" isEmbeded="1"/></opf:manifest>');
const hwpx = zip([
  ['mimetype', 'application/hwp+zip', true],
  ['version.xml', pick('version.xml')],
  ['META-INF/container.xml', pick('META-INF/container.xml')],
  ['META-INF/manifest.xml', pick('META-INF/manifest.xml')],
  ['Contents/content.hpf', hpf],
  ['Contents/header.xml', header],
  ['Contents/section0.xml', sectionXml(secPr)],
  ['BinData/image1.png', chart],
  ['BinData/image2.png', photo],
  ['settings.xml', pick('settings.xml')],
]);
writeFileSync(join(DIR, 'report.hwpx'), hwpx);
writeFileSync(join(DIR, 'expected.json'), JSON.stringify(expected(), null, 1) + '\n');
console.log('만듦: report.pdf, report.hwpx, figure-photo.png, figure-chart.png, expected.json');
