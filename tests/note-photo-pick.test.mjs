// 요청 3669 2단계: 같은 노트에 여러 장을 함께 올리면 결과 목록에 '전에 없던 첨부'가 여럿일 수 있다 — 서버가 알려 준 added로 제 사진을 고른다. 합성 데이터만.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pickMade} from '../app/note-body.js';

const a = id => ({drive_file_id: id, file_name: id + '.png'});
test('서버 added가 있으면 그 첨부를 고른다(함께 올린 다른 사진이 먼저 저장돼 목록에 있어도)', () => {
  const made = pickMade({attachments: [a('x'), a('other'), a('mine')], added: ['mine']}, new Set(['x']));
  assert.equal(made.drive_file_id, 'mine');
  assert.equal(pickMade({attachments: [a('x'), a('mine'), a('other')], added: ['mine']}, new Set(['x'])).drive_file_id, 'mine');
});
test('added가 없으면(배포 전 서버) 새 첨부 가운데 마지막 것, 목록만 돌려줘도 같다', () => {
  assert.equal(pickMade([a('x'), a('other'), a('mine')], new Set(['x'])).drive_file_id, 'mine');
  assert.equal(pickMade({attachments: [a('x'), a('mine')]}, new Set(['x'])).drive_file_id, 'mine');
  assert.equal(pickMade([a('x')], new Set(['x'])), null);
});
