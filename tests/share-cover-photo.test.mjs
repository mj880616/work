// 공유 미리보기 사진(요청 #3666): 노트 사진 ⠿ 메뉴 [공유 미리보기 사진으로]로 한 장을 고르면 노트 내용(서버 저장)의 그 사진에
// cover:true가 붙고, 링크 미리보기(share-page-read preview·image)는 그 사진을 먼저 쓴다. 안 고르면 지금처럼 글 첫 사진. 가짜 값만.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {cleanDoc} from '../app/ed-schema.mjs';
import {menuKeysFor} from '../app/ed-block-menu-model.mjs';
import {blogBlocks} from '../app/blog-app-model.mjs';
import {coverFirst, noteDriveSrcs, sharePhotoIds} from '../supabase/functions/share-page-read/handler.ts';

const U = n => `0000000${n}-0000-4000-8000-00000000000${n}`;
const img = (src, extra = {}) => ({type: 'image', attrs: {src, alt: '', ...extra}});
const doc = content => ({v: 'ed1', doc: {type: 'doc', content}});
const note = d => ({id: U(9), kind: 'note', title: 't', raw_text: '', doc: d, deleted_at: null, archived_at: null});
const imagesOf = d => { const out = []; const walk = n => { if (n?.type === 'image') out.push(n.attrs); (n?.content || []).forEach(walk); }; walk(d.doc); return out; };

test('편집기 저장 모양: cover는 주소 있는 사진에 true로만 남는다', () => {
  const kept = imagesOf(cleanDoc(doc([img('drive:aaa', {cover: true}), img('drive:bbb', {cover: 'yes'}), img(null, {cover: true, wait: 'abcdef12'})])));
  assert.equal(kept[0].cover, true);
  assert.equal('cover' in kept[1], false);
  assert.equal('cover' in kept[2], false);
});

test('서버 미리보기 차례: 고른 사진이 맨 앞, 없으면 글 차례 그대로(= 글 첫 사진)', () => {
  assert.deepEqual(coverFirst(['a', 'b', 'c'], 'c'), ['c', 'a', 'b']);
  assert.deepEqual(coverFirst(['a', 'b'], null), ['a', 'b']);
  assert.deepEqual(coverFirst(['a', 'b'], 'z'), ['a', 'b']);
  const d = doc([img('drive:one'), {type: 'photo_row', content: [img('drive:two'), img('drive:three', {cover: true})]}]);
  assert.deepEqual(noteDriveSrcs(note(d)), ['drive:three', 'drive:one', 'drive:two']);
  assert.deepEqual(noteDriveSrcs(note(doc([img('drive:one'), img('drive:two')]))), ['drive:one', 'drive:two']);
  const blocks = [{type: 'doc', doc: doc([img(`share:${U(1)}`), img(`share:${U(2)}`, {cover: true})])}];
  assert.deepEqual(sharePhotoIds(blocks), [U(2), U(1)]);
});

test('블로그 사본에도 고른 사진 표시가 실린다(사진 주소가 있을 때만)', () => {
  const photos = new Map([['drive:one', {id: U(1), key: 'a'.repeat(64)}], ['drive:two', {id: U(2), key: 'b'.repeat(64)}]]);
  const blocks = blogBlocks(note(doc([img('drive:one'), img('drive:two', {cover: true}), img('drive:gone', {cover: true})])), photos);
  const attrs = imagesOf(blocks[0].doc);
  assert.equal(attrs[1].cover, true);
  assert.equal('cover' in attrs[0], false);
  assert.equal('cover' in attrs[2], false);
  assert.deepEqual(sharePhotoIds(blocks), [U(2), U(1)]);
});

test('메뉴: 사진 블록 메뉴에 x:cover가 있고, 노트 사진 옵션만 켠다', () => {
  assert.ok(menuKeysFor('photo').includes('x:cover'));
  assert.equal(menuKeysFor('photoRow').includes('x:cover'), false);
  const body = readFileSync(new URL('../app/note-body.js', import.meta.url), 'utf8');
  assert.match(body, /cover: true, \/\/ 공유 미리보기 사진/);
  const editor = readFileSync(new URL('../app/ed-editor.js', import.meta.url), 'utf8');
  assert.match(editor, /if \(photos\?\.cover && c\.node\.attrs\.src\) out\.push\(\{key: 'cover', text: '공유 미리보기 사진으로'/);
});
