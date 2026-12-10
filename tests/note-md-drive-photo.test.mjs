// IMG1: Claude 연결로 만든 마크다운 노트의 본문 그림. 한 문단이 `![설명](drive:<Drive 파일 ID>)` 하나뿐이면 사진 칸(image, src drive:<ID>)이 되고,
// 다른 주소·글자와 섞인 그림·모양이 틀린 ID는 지금처럼 글자로 남는다. 읽기 화면은 마크다운 노트 중 그런 줄이 있는 것만 변환 모양으로 그린다. 합성 글.
import test from 'node:test';
import assert from 'node:assert/strict';
import MarkdownIt from '../app/markdown-lib/markdown-it-15.0.2/markdown-it.esm.min.mjs';
import {safeHref} from '../app/ed-schema.mjs';
import {toPlain} from '../app/ed-text.mjs';
import {markdownToDoc, hasDrivePhotoLine} from '../app/ed-markdown.mjs';
import {noteStartDoc, noteDrivePhotos} from '../app/note-doc.mjs';

const md = new MarkdownIt({html: false, linkify: true, breaks: true, typographer: false});
md.linkify.set({fuzzyEmail: false}); md.validateLink = u => !!safeHref(u); // 앱 ed-editor.js loadMarkdownIt과 같은 설정
const blocks = text => markdownToDoc(md, text).doc.content;

test('a paragraph that is only ![설명](drive:<id>) becomes a photo node with that id and description', () => {
  const c = blocks('## 현장\n\n![현장 사진](drive:1AbC_dE-9)\n\n끝');
  assert.deepEqual(c.map(n => n.type), ['heading', 'image', 'paragraph']);
  assert.equal(c[1].attrs.src, 'drive:1AbC_dE-9');
  assert.equal(c[1].attrs.alt, '현장 사진');
  assert.equal(toPlain({v: 'ed1', doc: {type: 'doc', content: [c[1]]}}), '[사진: 현장 사진]');
});

test('no description, spaces around, inside a list or quote: still a photo', () => {
  assert.equal(blocks('  ![](drive:abc123)  ')[0].type, 'image');
  assert.equal(blocks('  ![](drive:abc123)  ')[0].attrs.src, 'drive:abc123');
  const list = blocks('- 첫째\n- ![그림](drive:abc123)')[0];
  assert.ok(list.content[1].content.some(n => n.type === 'image' && n.attrs.src === 'drive:abc123')); // 목록 칸은 문단으로 시작한다(cleanDoc)
  assert.equal(blocks('> ![그림](drive:abc123)')[0].content[0].type, 'image');
});

test('outside addresses, letters beside the photo and wrong id shapes stay letters', () => {
  const outside = blocks('![밖](https://img.example/a.png)')[0];
  assert.equal(outside.type, 'paragraph');
  assert.match(outside.content[0].text, /^이미지: 밖 \(https:\/\/img\.example\/a\.png\)$/);
  for (const text of ['앞 글 ![그림](drive:abc123)', '![그림](drive:abc123) 뒤 글', '![그림](drive:../etc)', '![그림](drive:)', '![그림](share:abc123)', '![그림](drive:abc 123)']) {
    const c = blocks(text);
    assert.ok(c.every(n => n.type !== 'image'), text);
  }
  // 코드 안의 같은 글자도 그림이 아니다.
  assert.equal(blocks('```\n![그림](drive:abc123)\n```')[0].type, 'code_block');
});

test('a markdown note without doc opens with the photo, and its drive ids are listed for the note screen', () => {
  const note = {raw_text: '본문\n\n![현장](drive:photo_md1)\n\n![남의](drive:other_note_file)', metadata: {markdown: true}};
  const v = noteStartDoc(note, md);
  assert.deepEqual(noteDrivePhotos(v), ['photo_md1', 'other_note_file']); // 무엇을 그릴지는 note-body.js fillPhotos가 첨부로 거른다
  assert.equal(hasDrivePhotoLine(note.raw_text), true);
  assert.equal(hasDrivePhotoLine('글 ![그림](drive:abc123) 글'), false);
  assert.equal(hasDrivePhotoLine('![그림](https://img.example/a.png)'), false);
});
