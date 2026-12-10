// NOTE-파일로노트 시험용 긴 PDF(지어낸 영문 글): 표준 글꼴(Helvetica)로 쪽마다 머리말·쪽 번호·장 제목·문단을 찍는다.
// 단위 시험(tests/doc-note.test.mjs)과 화면 시험(tests/app-e2e/doc-note-import.spec.mjs)이 같이 쓴다. 줄 끝 띄어쓰기는 글자 끝 ' '로 남긴다.
export function makePdf(pages) {
  const objs = [];
  const add = s => { objs.push(s); return objs.length; };
  const font = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  const pageIds = []; const pagesId = objs.length + 1 + pages.length * 2;
  for (const lines of pages) {
    const ops = lines.map(l => `BT /F1 ${l.size} Tf ${l.x} ${l.y} Td (${l.text.replace(/[\\()]/g, m => '\\' + m)}) Tj ET`).join('\n');
    const content = add(`<< /Length ${Buffer.byteLength(ops)} >>\nstream\n${ops}\nendstream`);
    pageIds.push(add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 ${font} 0 R >> >> /Contents ${content} 0 R >>`));
  }
  add(`<< /Type /Pages /Kids [${pageIds.map(i => i + ' 0 R').join(' ')}] /Count ${pageIds.length} >>`);
  const cat = add(`<< /Type /Catalog /Pages ${pagesId} 0 R >>`);
  let out = '%PDF-1.4\n'; const offs = [];
  objs.forEach((o, i) => { offs.push(Buffer.byteLength(out)); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = Buffer.byteLength(out);
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offs.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('');
  out += `trailer\n<< /Size ${objs.length + 1} /Root ${cat} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}
const WORDS = 'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda omicron sigma tau upsilon'.split(' ');
export function sentence(seed, n) { const w = []; for (let i = 0; i < n; i++) w.push(WORDS[(seed * 7 + i * 3) % WORDS.length]); return w.join(' ') + '.'; }
// n쪽 보고서: 10쪽마다 장 제목, 쪽마다 문단 6개(세 줄), 쪽 마지막 문단은 다음 쪽 첫 줄로 이어진다(장 끝 쪽 빼고).
export function longReportPages(n) {
  const pages = [];
  for (let p = 1; p <= n; p++) {
    const lines = [{size:9, x:400, y:810, text:'Fictional Annual Report'}, {size:9, x:290, y:30, text:`- ${p} -`}];
    let y = 760;
    if (p % 10 === 1) { lines.push({size:18, x:60, y, text:`Chapter ${(p - 1) / 10 + 1}`}); y -= 40; }
    else { lines.push({size:10.5, x:60, y, text:`carry over ${p}.`}); y -= 30; }
    for (let k = 0; k < 6; k++) {
      const words = sentence(p * 10 + k, 24).split(' ');
      const third = Math.ceil(words.length / 3);
      const rows = [words.slice(0, third).join(' ') + ' ', words.slice(third, third * 2).join(' ') + ' ', words.slice(third * 2).join(' ')];
      if (k === 5 && p % 10 !== 0) rows[2] = rows[2].replace(/\.$/, '') + ' and ';
      for (const r of rows) { lines.push({size:10.5, x:60, y, text:r}); y -= 18; }
      y -= 12;
    }
    pages.push(lines);
  }
  return pages;
}
