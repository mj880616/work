import test from 'node:test';
import assert from 'node:assert/strict';
import {tagsOfNote, tagGroups, noteHasTag, tagKey, normalTags} from '../app/note-tags.mjs';

// V90-TG1(#3777): 노트 태그 원본은 노트 표의 태그 칸(tags) 하나. 본문·제목의 #글자는 태그가 아니다. 이름·글은 지어낸 것.
test('tags come from the tags column only: #words in the title or body are plain letters', () => {
  assert.deepEqual(tagsOfNote({title: '가상 회의 #제목글자', raw_text: '#본문글자 오늘 글\n#가상줄', tags: []}), []);
  assert.deepEqual(tagsOfNote({title: '가상', raw_text: '#본문글자', tags: ['가상태그']}), ['가상태그']);
  assert.deepEqual(tagsOfNote({title: '칸 없는 옛 행', raw_text: '#본문글자'}), [], '칸이 없으면 빈 목록(본문을 읽지 않음)');
  assert.deepEqual(tagsOfNote(null), []);
});

test('stored list is cleaned for the screen: same tag once (any case, first shape), non-strings dropped', () => {
  assert.deepEqual(normalTags(['Book', 'book', 'BOOK', '가상']), ['Book', '가상']);
  assert.deepEqual(normalTags(['가상', null, 3, '', '나']), ['가상', '나']);
  assert.deepEqual(normalTags('가상'), []);
});

test('tag groups: count per tag (one per note), most used first then by name; filter by key — body #words do not count', () => {
  const notes = [
    {id: 'a', title: '가 #읽기', raw_text: '#생각', tags: ['읽기', '생각']},
    {id: 'b', title: '나', raw_text: '본문 #생각 #읽기', tags: ['생각']},
    {id: 'c', title: '다', raw_text: '#가나다', tags: ['가나다', '생각']},
  ];
  assert.deepEqual(tagGroups(notes).map(g => [g.tag, g.count]), [['생각', 3], ['가나다', 1], ['읽기', 1]]);
  assert.equal(noteHasTag(notes[0], tagKey('읽기')), true);
  assert.equal(noteHasTag(notes[1], tagKey('읽기')), false, '본문에 #읽기가 있어도 태그 칸에 없으면 아님');
});
