import test from 'node:test';
import assert from 'node:assert/strict';
import { splitDropped, fileOnlyFile, fileTitle, fileSpot, checkFiles, fileCellHtml, pendingCellHtml, pickFileRows, FILE_BOX, FILE_BYTES, FILE_MAX } from '../app/note-board-file-model.mjs';

// BOARD-파일바로: 노트 보드 파일 칸 계산(standard-interactions.md B13). 이름은 지어낸 것.
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const f = (name, type, size = 10) => ({ name, type, size });
const att = (name, mime, size = 2048, id = 'd1') => ({ drive_file_id: id, file_name: name, mime_type: mime, size_bytes: size });

test('끌어 놓은 파일: 사진은 사진 칸, 그 밖(SVG 포함)은 파일 칸으로 나눈다(순서 그대로)', () => {
  const { pics, others } = splitDropped([f('a.pdf', 'application/pdf'), f('b.png', 'image/png'), f('c.svg', 'image/svg+xml'), f('d.hwp', '')]);
  assert.deepEqual(pics.map(x => x.name), ['b.png']);
  assert.deepEqual(others.map(x => x.name), ['a.pdf', 'c.svg', 'd.hwp']);
});

test('파일 칸 노트 = 본문 없고 사진 아닌 첨부 하나뿐', () => {
  assert.equal(fileOnlyFile({ raw_text: '', attachments: [att('a.pdf', 'application/pdf')] }).file_name, 'a.pdf');
  assert.equal(fileOnlyFile({ raw_text: '글', attachments: [att('a.pdf', 'application/pdf')] }), null);
  assert.equal(fileOnlyFile({ raw_text: '', attachments: [att('a.png', 'image/png')] }), null, '사진은 사진 칸');
  assert.equal(fileOnlyFile({ raw_text: '', attachments: [att('a.pdf', 'application/pdf'), att('b.pdf', 'application/pdf', 1, 'd2')] }), null);
  assert.equal(fileOnlyFile(null), null);
});

test('제목 = 파일 이름 그대로(확장자 포함, 제어 문자 빈칸, 120자), 비면 날짜 제목', () => {
  assert.equal(fileTitle('교섭 자료.pdf'), '교섭 자료.pdf');
  assert.equal(fileTitle('a\u0000b.hwp'), 'a b.hwp');
  assert.equal([...fileTitle('가'.repeat(200))].length, 120);
  assert.equal(fileTitle('', new Date(2026, 10, 28, 21, 5)), '보드 파일 11월 28일 21:05');
});

test('여러 파일은 놓은 자리부터 가로로 나란히, 한 번에 10개·100MB까지·빈 파일은 빼고 까닭', () => {
  assert.deepEqual(fileSpot({ x: 100, y: 50 }, 0), { x: 100, y: 50 });
  assert.deepEqual(fileSpot({ x: 100, y: 50 }, 2), { x: 100 + 2 * (FILE_BOX.w + 12), y: 50 });
  const many = Array.from({ length: FILE_MAX + 2 }, (_, i) => f(`${i}.pdf`, 'application/pdf'));
  const r = checkFiles([...many, f('빈.pdf', 'application/pdf', 0), f('큰.zip', 'application/zip', FILE_BYTES + 1)]);
  assert.equal(r.ok.length, FILE_MAX);
  assert.deepEqual(r.skipped.map(s => s.why), ['한 번에 10개까지', '한 번에 10개까지', '빈 파일', '100MB 넘음']);
});

test('칸 글은 escape(파일 이름에 든 태그 글자를 그대로 보인다)', () => {
  const html = fileCellHtml(att('<b>x</b>.pdf', 'application/pdf'), esc);
  assert.match(html, /&lt;b&gt;x&lt;\/b&gt;\.pdf/);
  assert.doesNotMatch(html, /<b>x<\/b>/);
  assert.match(html, /data-kind="pdf"/);
  assert.match(html, /nb-ic/, 'S87-09 A안: 종류 색 아이콘 + 이름');
  assert.match(pendingCellHtml({ name: '<i>.hwp' }, esc), /&lt;i&gt;\.hwp/);
  assert.match(pendingCellHtml({ name: 'a.hwp' }, esc), /data-nb-pend-retry hidden>다시 올리기</);
});

test('[파일] 고르기 줄: 파일 칸 노트만, 최근 순, 이 보드에 있으면 고를 수 없음, 잠긴 노트는 빼고, 찾기', () => {
  const notes = [
    { id: 'a', raw_text: '', attachments: [att('옛 자료.pdf', 'application/pdf')], updated_at: '2026-11-01' },
    { id: 'b', raw_text: '', attachments: [att('새 자료.hwp', 'application/x-hwp')], updated_at: '2026-11-20' },
    { id: 'c', raw_text: '본문', attachments: [att('본문 있는.pdf', 'application/pdf')], updated_at: '2026-11-25' },
    { id: 'd', raw_text: '', attachments: [att('사진.png', 'image/png')], updated_at: '2026-11-26' },
    { id: 'e', raw_text: '', attachments: [att('잠김.pdf', 'application/pdf')], updated_at: '2026-11-27' },
  ];
  const rows = pickFileRows(notes, { onBoard: id => id === 'a', hidden: n => n.id === 'e' });
  assert.deepEqual(rows.all.map(r => [r.id, r.enabled, r.tag ?? null]), [['b', true, null], ['a', false, '이 보드에 있음']]);
  assert.equal(rows.all[0].kind, 'HWP');
  assert.deepEqual(pickFileRows(notes, { query: '옛' }).all.map(r => r.id), ['a']);
});
