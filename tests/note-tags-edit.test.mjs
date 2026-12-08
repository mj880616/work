import test from 'node:test';
import assert from 'node:assert/strict';
import {addTag, removeTag, renameTag, cleanTagInput, sameTags, tagKey, TAG_LIMIT, TAG_INPUT_HELP, TAG_LIMIT_HELP} from '../app/note-tags.mjs';
import * as model from '../app/note-tags.mjs';

// V90-TG1(#3777): 태그 칸에서 더하고·고치고·빼는 계산. 본문은 받지도 돌려주지도 않는다(본문 #글자는 태그가 아님). 글은 지어낸 것.
test('tag input: leading # dropped, spaces become _, needs a letter, 40 chars, symbols only _ -', () => {
  assert.equal(cleanTagInput(' #가상 '), '가상');
  assert.equal(cleanTagInput('##가상 철도'), '가상_철도');
  assert.equal(cleanTagInput('Book-'), 'Book');
  assert.equal(cleanTagInput('2026'), null);
  assert.equal(cleanTagInput('a!b'), null);
  assert.equal(cleanTagInput('-가'), null);
  assert.equal(cleanTagInput(''), null);
  assert.equal(cleanTagInput('가'.repeat(40)), '가'.repeat(40));
  assert.equal(cleanTagInput('가'.repeat(41)), null);
});

test('add: goes at the end; same tag in any case is not added twice; bad input and the 50th+1 are refused', () => {
  let r = addTag([], '#가상');
  assert.deepEqual(r, {ok: true, tags: ['가상']});
  r = addTag(r.tags, 'Book');
  assert.deepEqual(r.tags, ['가상', 'Book']);
  assert.deepEqual(addTag(r.tags, 'book'), {ok: true, tags: ['가상', 'Book'], already: true}, '대소문자는 같은 태그');
  assert.deepEqual(addTag(r.tags, '123'), {ok: false, message: TAG_INPUT_HELP});
  const full = Array.from({length: TAG_LIMIT}, (_, i) => '가' + i);
  assert.deepEqual(addTag(full, '하나더'), {ok: false, message: TAG_LIMIT_HELP});
  assert.equal(addTag(full, '가3').ok, true, '이미 있는 태그는 한도와 상관없이 그대로');
});

test('remove: any case, others stay in place; a missing tag changes nothing', () => {
  assert.deepEqual(removeTag(['가상', 'Book', '나'], tagKey('BOOK')), ['가상', '나']);
  assert.deepEqual(removeTag(['가상'], '없음'), ['가상']);
});

test('rename: keeps the place; a name equal to another tag (any case) merges into one; bad names refused', () => {
  assert.deepEqual(renameTag(['가', 'Book', '나'], 'book', '#책'), {ok: true, tags: ['가', '책', '나']});
  assert.deepEqual(renameTag(['가', 'Book', '나'], 'book', 'BOOK'), {ok: true, tags: ['가', 'BOOK', '나']}, '대소문자만 바꾸기');
  assert.deepEqual(renameTag(['가', 'Book', '나'], '나', 'book'), {ok: true, tags: ['가', 'Book']}, '같은 태그가 되면 앞 자리 하나');
  assert.deepEqual(renameTag(['가'], '가', '!!'), {ok: false, message: TAG_INPUT_HELP});
  assert.equal(renameTag(['가'], '없음', '나').ok, false);
});

test('sameTags: order and shape matter, duplicates are one', () => {
  assert.equal(sameTags(['가', 'Book'], ['가', 'Book']), true);
  assert.equal(sameTags(['가', 'Book'], ['Book', '가']), false);
  assert.equal(sameTags(['가', 'Book', 'book'], ['가', 'Book']), true);
  assert.equal(sameTags(undefined, []), true);
});

test('the body path is gone: no body reading or writing helpers are exported', () => {
  for (const name of ['noteTags', 'addTagToDoc', 'removeTagFromDoc', 'removeTagFromTitle', 'isTagLine']) assert.equal(name in model, false, name);
});
