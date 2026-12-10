// NOTE-파일로노트 2단계 흐름의 순수 계산: 파일 종류·상한, 상태 칸 모양(파일 이름·쪽 수만), 진행 글자, 맨 위·하위 노트 본문, 사진 채우기.
import test from 'node:test';
import assert from 'node:assert/strict';
import {docKind, fileProblem, sniffKind, fileBaseName, fileSource, partSource, readFileSource, isFilePart, progressText, progressValue,
  failReason, failText, doneText, topDoc, partDoc, fillImages, waitKeys, FILE_MAX_BYTES} from '../app/doc-note-import-model.mjs';
import {buildNoteTree} from '../app/doc-note-model.mjs';


test('파일 종류·상한: PDF·HWP·HWPX, 50MB', () => {
  assert.equal(docKind('보고서.PDF'), 'pdf'); assert.equal(docKind('a.hwpx'), 'hwpx'); assert.equal(docKind('a.hwp'), 'hwp'); assert.equal(docKind('a.docx'), '');
  assert.equal(fileProblem({name:'a.pdf', size:10}), null);
  assert.equal(fileProblem({name:'a.hwp', size:10}), null); // 3단계: 옛 HWP도 rhwp로 HWPX로 바꿔 읽는다
  assert.match(fileProblem({name:'a.txt', size:10}), /PDF·한글/);
  assert.match(fileProblem({name:'a.pdf', size:0}), /빈 파일/);
  assert.match(fileProblem({name:'a.pdf', size:FILE_MAX_BYTES + 1}), /50MB/);
  assert.equal(sniffKind(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d])), 'pdf');
  assert.equal(sniffKind(new Uint8Array([0x50, 0x4b, 3, 4])), 'hwpx');
  assert.equal(sniffKind(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0])), 'hwp');
  assert.equal(sniffKind(new Uint8Array([1, 2, 3, 4])), '');
  assert.equal(fileBaseName('가상 보고서.final.pdf'), '가상 보고서.final');
});

test('상태 칸: 파일 이름·쪽 수·상태·일 번호만(내용 없음), 모양이 틀리면 버림', () => {
  const s = fileSource({name:'가상 보고서.pdf', pages:50, step:12, state:'reading', job:'fabc123', reason:'x y', extra:'내용'});
  assert.deepEqual(s, {kind:'file', name:'가상 보고서.pdf', state:'reading', job:'fabc123', pages:50, step:12});
  assert.equal(fileSource({name:'a.pdf', state:'bad', job:'fabc123'}), null);
  assert.equal(fileSource({name:'a.pdf', state:'ok', job:'짧'}), null);
  assert.deepEqual(partSource('fabc123'), {kind:'file-part', job:'fabc123'});
  assert.equal(readFileSource({metadata:{source:s}}), s);
  assert.equal(readFileSource({metadata:{source:{url:'https://example.com', state:'ok'}}}), null);
  assert.equal(isFilePart({metadata:{source:partSource('fabc123')}}, 'fabc123'), true);
  assert.equal(isFilePart({metadata:{source:partSource('fabc123')}}, 'fzzz999'), false);
});

test('진행 글자·막대(시안 나 A)', () => {
  assert.equal(progressText({phase:'reading', step:12, pages:50}), '만드는 중 12/50쪽');
  assert.equal(progressText({phase:'reading', step:0, pages:0}), '만드는 중');
  assert.equal(progressText({phase:'saving', done:3, total:12}), '저장하는 중 3/12');
  // DOCIMP4: 노트 하나의 그림을 올리는 동안 그림 차례(한 장뿐이면 덧붙이지 않음).
  assert.equal(progressText({phase:'saving', done:3, total:9, photo:4, photos:20}), '저장하는 중 3/9 · 사진 4/20');
  assert.equal(progressText({phase:'saving', done:3, total:9, photo:0, photos:1}), '저장하는 중 3/9');
  assert.equal(progressValue({phase:'reading', step:25, pages:50}), 35);
  assert.equal(progressValue({phase:'saving', done:12, total:12}), 100);
  assert.equal(doneText(5), '노트 5개를 만들었어요.');
  assert.equal(doneText(5, 0), '노트 5개를 만들었어요.');
  assert.equal(doneText(5, 3), '노트 5개를 만들었어요 · 못 넣은 그림 3개'); // DOCIMP3: 쪽 그림으로도 못 넣은 그림 수
});

test('실패 이유: 읽는 쪽 오류 코드 → 짧은 이유 → 일상어', () => {
  assert.equal(failReason({code:'not-zip'}), 'not_doc');
  assert.equal(failReason({name:'PasswordException', message:'No password given'}), 'encrypted');
  assert.equal(failReason({code:'too-many-entries'}), 'too_big');
  assert.equal(failReason({code:'upload'}), 'upload');
  assert.equal(failReason(new Error('뭔가')), 'read');
  assert.match(failText('too_many'), /60개/);
  assert.match(failText('empty'), /글이나 그림을 찾지 못했어요/); // DOCIMP3: 스캔 쪽은 쪽 그림으로 들어가므로 '스캔은 못 함' 안내를 쓰지 않는다
});

test('맨 위 노트 본문: 원문 정보 한 줄 + 원본 파일 + 첫 장 앞 글(하위 노트 목록은 화면의 하위 노트 칸이 보임 — 본문에 다시 넣지 않음)', () => {
  const tree = buildNoteTree({title:'가상 보고서', blocks:[{t:'p', text:'머리 글.', page:1}, {t:'h', level:1, text:'제1장'}, {t:'p', text:'가'}, {t:'h', level:1, text:'제2장'}, {t:'p', text:'나'}, {t:'h', level:1, text:'제3장'}, {t:'p', text:'다'}]});
  const doc = topDoc(tree, {fileName:'가상 보고서.pdf', pages:5, made:'2026. 12. 10.', file:{src:'drive:abcDEF_123', name:'가상 보고서.pdf', size:2048}});
  const c = doc.doc.content;
  assert.equal(c[0].content[0].text, '가상 보고서.pdf · 5쪽 · 2026. 12. 10.');
  assert.deepEqual(c[1], {type:'file', attrs:{src:'drive:abcDEF_123', name:'가상 보고서.pdf', size:2048}});
  assert.equal(c[2].content[0].text, '머리 글.');
  assert.equal(c.length, 3);
});

test('하위 노트 본문: 원문 쪽 줄 + 블록, 사진 자리 채우기', () => {
  const tree = buildNoteTree({title:'t', blocks:[{t:'h', level:1, text:'A', page:2}, {t:'p', text:'글', page:2}, {t:'img', ref:'p3f1', alt:'그림 1. 가상', page:3}, {t:'h', level:1, text:'B'}, {t:'p', text:'x'}, {t:'h', level:1, text:'C'}, {t:'p', text:'y'}]});
  const ch = tree.children[0];
  const doc = partDoc(ch);
  assert.equal(doc.doc.content[0].content[0].text, '원문 2~3쪽');
  assert.deepEqual(waitKeys(doc), ['docimg-p3f1']);
  const filled = fillImages(doc, {'docimg-p3f1':'drive:IMG_1'});
  const img = filled.doc.content.find(n => n.type === 'image');
  assert.deepEqual(img.attrs, {src:'drive:IMG_1', alt:'그림 1. 가상'});
  const notFilled = fillImages(doc, {}).doc.content.find(n => n.type === 'image');
  assert.equal(notFilled.attrs.src, null); assert.equal(notFilled.attrs.wait, 'docimg-p3f1');
});
