// S69-98 NOTE-에버노트 ⑦ 관련 노트: 낱말·점수·고르기·자료 검색 낱말(app/note-related-model.mjs) + 화면 연결 정적 확인.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {words, keywords, relation, relatedNotes, docQuery, docRows, REL_MAX, DOC_MAX, hideKey, hiddenSet, docAsk} from '../app/note-related-model.mjs';

const n = (id, title, raw_text, extra = {}) => ({id, title, raw_text, updated_at: '2026-11-0' + (id.length % 9) + 'T00:00:00Z', ...extra});
test('낱말: 조사 떼기·짧은 말·숫자·주소·흔한 말 제외', () => {
  assert.deepEqual(words('임금협상은 https://x.com/a 2026 그리고 교섭에서 a 임금협상을'), ['임금협상', '교섭', '임금협상']);
  const k = keywords(n('a', '임금 교섭', '교섭 일정 교섭 자료 교섭 교섭'));
  assert.equal([...k.keys()][0], '교섭'); // 제목 3 + 본문 최대 3
  assert.equal(k.get('교섭'), 6); assert.equal(k.get('임금'), 3);
});
test('관련: 태그·낱말이 겹쳐야 하고, 같은 폴더만으로는 아니다', () => {
  const tagsOf = x => x.tags || [], folderOf = x => x.folder || null;
  const a = n('a', '임금 교섭 준비', '사측 안 검토', {tags: ['교섭'], folder: 'f1'});
  assert.deepEqual(relation(a, n('b', '여행 계획', '바다', {folder: 'f1'}), {tagsOf, folderOf}), {score: 0, why: ''});
  const byTag = relation(a, n('c', '다른 글', '내용', {tags: ['교섭']}), {tagsOf, folderOf});
  assert.equal(byTag.why, '#교섭'); assert.ok(byTag.score >= 4);
  const byWord = relation(a, n('d', '임금 교섭 결과', '정리', {folder: 'f1'}), {tagsOf, folderOf});
  assert.ok(byWord.score >= 4); assert.match(byWord.why, /임금|교섭/);
});
test('relatedNotes: 자기·잠긴·가족 노트 제외, 점수 순, 최대 4개', () => {
  const tagsOf = x => x.tags || [], folderOf = () => null;
  const me = n('me', '현장 안전 점검', '안전 점검 결과 정리', {tags: ['안전']});
  const list = [me, n('locked', '안전 점검 비밀', '안전', {tags: ['안전'], lock: true}), n('fam', '안전 점검', '안전', {metadata: {family_list: true}}),
    ...Array.from({length: 6}, (_, i) => n('r' + i, '안전 점검 ' + i, '점검 '.repeat(i + 1), {tags: i % 2 ? ['안전'] : []})), n('x', '여행', '바다')];
  const got = relatedNotes(me, list, {tagsOf, folderOf, hidden: x => !!x.lock});
  assert.equal(got.length, REL_MAX);
  assert.ok(got.every(r => !['me', 'locked', 'fam', 'x'].includes(r.id)));
  assert.ok(got[0].score >= got.at(-1).score);
  assert.deepEqual(relatedNotes({...me, lock: true}, list, {tagsOf, folderOf, hidden: x => !!x.lock}), []); // 잠긴 노트를 열었을 때도 아무것도
});
test('자료: 대표 낱말 하나로 묻고, 자료 줄만 2개', () => {
  assert.equal(docQuery(n('a', '교섭 일정', '교섭 교섭')), '교섭');
  assert.equal(docQuery(n('a', '', '')), '');
  const groups = new Map([['document', {kind: 'document', items: [{source: 'document', id: 'd1', title: '교섭 자료'}, {source: 'document', id: 'd2', title: '둘'}, {source: 'document', id: 'd3', title: '셋'}]}], ['note', {items: [{source: 'note', id: 'n1'}]}]]);
  assert.deepEqual(docRows(groups, '교섭'), [{id: 'd1', title: '교섭 자료', why: '교섭'}, {id: 'd2', title: '둘', why: '교섭'}]);
  assert.deepEqual(docRows(null, 'x'), []);
});
test('화면 연결: 읽기 화면 칸 하나, 기존 검색 RPC(자료만)·AI 없음·기기 저장 없음', () => {
  const notes = readFileSync(new URL('../app/basket-notes.js', import.meta.url), 'utf8');
  assert.match(notes, /<section class="note-rel-box" data-note-related aria-label="연결·관련 노트" hidden><\/section>/);
  assert.match(notes, /hidden:note => pinLock\.noteHidden\(note\)/);
  const ui = readFileSync(new URL('../app/note-related.js', import.meta.url), 'utf8');
  assert.match(ui, /searchRecords\(word, \{kind: 'document', per\}\)/);
  assert.doesNotMatch(ui, /ai-assist|(?:local|session)Storag[e]|indexedD[B]/);
});
// NOTE-관련숨기기(요청 #3639 ③ 가안, 사용자 결정 2026-12-11): ✕로 뺀 줄은 이 노트의 관련 칸에서만 빠지고, 빈자리에 다음 후보가 올라온다.
test('숨기기: 이 노트에서 뺀 노트는 빠지고 다음 후보가 올라오며, 다른 노트 추천은 그대로', () => {
  const tagsOf = x => x.tags || [], folderOf = () => null;
  const me = n('me', '현장 안전 점검', '안전 점검 결과 정리', {tags: ['안전']}), other = n('other', '안전 점검 다른 메모', '안전 점검', {tags: ['안전']});
  const list = [me, other, ...Array.from({length: 6}, (_, i) => n('r' + i, '안전 점검 ' + i, '점검 '.repeat(i + 1), {tags: ['안전']}))];
  const before = relatedNotes(me, list, {tagsOf, folderOf});
  assert.equal(before.length, REL_MAX);
  const set = hiddenSet([{note_id: 'ME', target_kind: 'note', target_id: before[0].id}, {note_id: 'me', target_kind: 'bad', target_id: 'r5'}, null]);
  assert.equal(set.size, 1); // 모양이 틀린 줄은 버림, 대소문자 무관
  const skip = id => set.has(hideKey(me.id, 'note', id));
  const after = relatedNotes(me, list, {tagsOf, folderOf, skip});
  assert.equal(after.length, REL_MAX); // 빈자리에 다음 후보
  assert.ok(!after.some(r => r.id === before[0].id));
  assert.ok(after.some(r => !before.some(b => b.id === r.id)));
  // 다른 노트에서는 같은 줄이 그대로 추천된다(이 노트에서만 숨김).
  const forOther = relatedNotes(other, list, {tagsOf, folderOf, skip: id => set.has(hideKey(other.id, 'note', id))});
  assert.deepEqual(forOther, relatedNotes(other, list, {tagsOf, folderOf}));
});
test('숨기기: 뺀 자료는 빠지고 검색을 그만큼 더 받아 다음 자료로 채운다', () => {
  const groups = new Map([['document', {kind: 'document', items: ['d1', 'd2', 'd3', 'd4'].map(id => ({source: 'document', id, title: id}))}]]);
  const set = hiddenSet([{note_id: 'a', target_kind: 'document', target_id: 'd1'}, {note_id: 'b', target_kind: 'document', target_id: 'd2'}]);
  assert.equal(docAsk('a', set), DOC_MAX + 1);
  assert.equal(docAsk('c', set), DOC_MAX); // 뺀 것이 없으면 지금처럼 2
  assert.equal(docAsk('a', new Set(Array.from({length: 20}, (_, i) => hideKey('a', 'document', 'x' + i)))), 8);
  assert.deepEqual(docRows(groups, 'w', DOC_MAX, id => set.has(hideKey('a', 'document', id))).map(r => r.id), ['d2', 'd3']);
});
test('숨기기 화면 연결: 서버 표 한 곳(owner REST), ✕·되돌리기 알림, 기기 저장 없음', () => {
  const data = readFileSync(new URL('../app/note-related-hidden-data.js', import.meta.url), 'utf8');
  assert.match(data, /\/rest\/v1\/app_note_related_hidden/);
  assert.doesNotMatch(data, /(?:local|session)Storag[e]|indexedD[B]|service_role/);
  const ui = readFileSync(new URL('../app/note-related.js', import.meta.url), 'utf8');
  assert.match(ui, /notify\('추천에서 뺐어요', \{label: '추천 빼기', undo:/);
  assert.match(ui, /data-note-rel-hide|noteRelHide/);
});
