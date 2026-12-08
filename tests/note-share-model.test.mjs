// S71-69 SHARE-글공유 ② → V91-NM1 ②: 노트 보내기 — 보낼 글·파일 이름(고르기 칸·글만 판정은 [공유…] 창으로 바뀌어 지움).
import test from 'node:test';
import assert from 'node:assert/strict';
import {noteShareText, noteFileName} from '../app/note-share-model.mjs';

const doc = content => ({v: 'ed1', doc: {type: 'doc', content}});
const p = (...content) => ({type: 'paragraph', attrs: {style: 'body2'}, content});
const t = (text, marks) => (marks ? {type: 'text', text, marks} : {type: 'text', text});

test('보낼 글 = 제목 + 빈 줄 + 본문', () => {
  assert.deepEqual(noteShareText({title: ' 회의  메모 ', raw_text: '첫 줄\r\n둘째 줄\n'}), {title: '회의 메모', body: '첫 줄\n둘째 줄', text: '회의 메모\n\n첫 줄\n둘째 줄'});
  assert.equal(noteShareText({title: '', doc: doc([p(t('본문만'))])}).text, '본문만');
  assert.equal(noteShareText({title: '제목만', raw_text: ''}).text, '제목만');
  assert.equal(noteShareText({title: '', raw_text: '  '}), null);
});
test('보낼 파일 이름', () => {
  assert.match(noteFileName('회의/메모', 'pdf', new Date(2026, 10, 27)), /^회의 메모 2026-11-27\.pdf$/);
  assert.match(noteFileName('', 'html', new Date(2026, 10, 27)), /^노트 2026-11-27\.html$/);
});
