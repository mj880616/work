// DOCIMP3 시험용 '사진 많은 디자인 PDF'(지어낸 것, 실제 문서·단체와 관계없음): 손으로 짠 PDF라 저장소에 파일을 두지 않고 시험마다 만든다.
// 단위 시험(tests/doc-note.test.mjs)과 화면 시험(tests/app-e2e/doc-note-import.spec.mjs)이 같이 쓴다.
//   1쪽 표지(제목 한 줄)
//   2쪽 디자인 쪽: 큰 사진(쪽의 약 60%, 본문 문단이 사진 위에 얹힘) + 자간 넓은 제목(Tc 9, 실제 빈칸 글자 있음) + 본문 한 문단
//   3쪽 보통 쪽: 본문 문단 + 작은 사진 세 장(RGB, CMYK, 투명 가리개 SMask) — 그림마다 잘라 넣는다
//   4쪽 스캔 쪽: 쪽 전체 사진 한 장, 글 없음
//   5쪽 글꼴이 깨진 쪽: 글자가 모두 사용자 정의 영역(PUA)으로 읽히는 글 + 작은 사진
import {deflateSync} from 'node:zlib';

// 사진 바이트(지어낸 무늬): 가로·세로 색 띠 + 동그라미. comps 3 = RGB, 4 = CMYK, 1 = 회색(가리개).
function pixels(w, h, comps, seed) {
  const out = Buffer.alloc(w * h * comps);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * comps, cx = x - w / 2, cy = y - h / 2, ring = ((Math.hypot(cx, cy) / 9 + seed) | 0) % 2;
    const a = (x * 255 / w + seed * 40) & 255, b = (y * 255 / h + seed * 70) & 255, c = ring ? 220 : 60;
    if (comps === 1) out[i] = Math.hypot(cx / w, cy / h) < 0.45 ? 255 : 0;
    else if (comps === 3) { out[i] = a; out[i + 1] = b; out[i + 2] = c; }
    else { out[i] = 255 - a; out[i + 1] = 255 - b; out[i + 2] = 255 - c; out[i + 3] = 20; }
  }
  return deflateSync(out);
}

export function makeDesignPdf() {
  const objs = [];
  const add = s => { objs.push(s); return objs.length; };
  const stream = (dict, data) => add(Buffer.concat([Buffer.from(`<< ${dict} /Length ${data.length} >>\nstream\n`, 'latin1'), data, Buffer.from('\nendstream', 'latin1')]));
  const font = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  // 깨진 글꼴: A~Z가 사용자 정의 영역 글자 이름(uniE041…)으로 대응된다 → 읽으면 알 수 없는 글자.
  const diffs = Array.from({length:26}, (_, k) => `/uniE0${(0x41 + k).toString(16).toUpperCase()}`).join(' ');
  const broken = add(`<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding << /Type /Encoding /Differences [65 ${diffs}] >> >>`);
  const img = (w, h, comps, seed, extra = '') => stream(`/Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /${comps === 4 ? 'DeviceCMYK' : comps === 1 ? 'DeviceGray' : 'DeviceRGB'} /BitsPerComponent 8 /Filter /FlateDecode${extra}`, pixels(w, h, comps, seed));
  const big = img(900, 700, 3, 1), rgb = img(320, 220, 3, 2), cmyk = img(320, 220, 4, 3);
  const mask = img(320, 220, 1, 0), masked = img(320, 220, 3, 4, ` /SMask ${mask} 0 R`);
  const scan = img(620, 877, 3, 5), small = img(240, 160, 3, 6);
  const t = (f, size, x, y, s, tc = 0) => `BT /${f} ${size} Tf ${tc} Tc ${x} ${y} Td (${s}) Tj ET`;
  const para = (x, y, lines) => lines.map((s, k) => t('F1', 10.5, x, y - k * 16, s)).join('\n');
  const body = ['This fictional newsletter page shows how a design export mixes ', 'large photos with short text blocks and wide letter spacing ', 'so the reader keeps the words in the right order.'];
  const pages = [
    t('F1', 26, 80, 600, 'Fictional Design Booklet'),
    `q 560 0 0 540 18 210 cm /Big Do Q\n${t('F1', 28, 60, 770, 'BIGGER STRONGER', 9)}\n${para(60, 300, body)}`,
    `${t('F1', 18, 60, 770, 'Inside Story')}\n${para(60, 740, body)}\nq 220 0 0 150 50 470 cm /Rgb Do Q\nq 220 0 0 150 320 470 cm /Cmyk Do Q\nq 220 0 0 150 50 260 cm /Masked Do Q\n${para(60, 200, body)}`,
    'q 595 0 0 842 0 0 cm /Scan Do Q',
    `${t('F2', 12, 60, 760, 'ABCDEFGHIJ KLMNOPQRST UVWXYZ')}\n${t('F2', 12, 60, 740, 'QWERTYUIOP ASDFGHJKL ZXCVBNM')}\nq 200 0 0 140 60 500 cm /Small Do Q`,
  ];
  const pageIds = [], pagesId = objs.length + pages.length * 2 + 1;
  const res = `/Resources << /Font << /F1 ${font} 0 R /F2 ${broken} 0 R >> /XObject << /Big ${big} 0 R /Rgb ${rgb} 0 R /Cmyk ${cmyk} 0 R /Masked ${masked} 0 R /Scan ${scan} 0 R /Small ${small} 0 R >> >>`;
  for (const ops of pages) {
    const content = stream('', Buffer.from(ops, 'latin1'));
    pageIds.push(add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 595 842] ${res} /Contents ${content} 0 R >>`));
  }
  if (add(`<< /Type /Pages /Kids [${pageIds.map(i => i + ' 0 R').join(' ')}] /Count ${pageIds.length} >>`) !== pagesId) throw new Error('pages id');
  const cat = add(`<< /Type /Catalog /Pages ${pagesId} 0 R >>`);
  const parts = [Buffer.from('%PDF-1.5\n', 'latin1')]; const offs = []; let len = parts[0].length;
  objs.forEach((o, i) => {
    const b = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`, 'latin1'), Buffer.isBuffer(o) ? o : Buffer.from(o, 'latin1'), Buffer.from('\nendobj\n', 'latin1')]);
    offs.push(len); parts.push(b); len += b.length;
  });
  const xref = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offs.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('')
    + `trailer\n<< /Size ${objs.length + 1} /Root ${cat} 0 R >>\nstartxref\n${len}\n%%EOF\n`;
  return Buffer.concat([...parts, Buffer.from(xref, 'latin1')]);
}
