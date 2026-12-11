// PHOTO-빈폰폴더(요청 4195): 만든 빈 폰 폴더 경로(view_prefs.phone_folders_new) 계산과 '옮길 곳' 창 [새 폴더] 이름 검사(모든 창 공통).
import test from 'node:test';
import assert from 'node:assert/strict';
import {parsePhoneNew, phoneNewValue, phoneNewPrune, remapPhoneNew, phoneNewRows, PHONE_NEW_MAX} from '../app/phone-folders-model.mjs';
import {newFolderProblem, ROOT} from '../app/folder-dest-sheet.mjs';
import {validValue, PHONE_FOLDERS_NEW_MAX} from '../app/view-prefs.js';

test('서버 값 읽기: 모양이 맞는 DCIM·Pictures 아래 경로만, 겹침 없이 20개까지', () => {
  assert.deepEqual(parsePhoneNew(['Pictures/여행/', 'Pictures/여행/', 'DCIM/', 'Download/a/', 'Pictures/a', 7, 'DCIM/Camera/새/']), ['Pictures/여행/', 'DCIM/Camera/새/']);
  assert.deepEqual(parsePhoneNew(null), []);
  assert.equal(parsePhoneNew(Array.from({length: 30}, (_, i) => `Pictures/p${i}/`)).length, PHONE_NEW_MAX);
  assert.equal(PHONE_NEW_MAX, PHONE_FOLDERS_NEW_MAX);
});

test('저장 값: 비면 칸 지우기(null), 넘치거나 모양이 틀리면 저장하지 않음(false), 저장 값은 화면 기억 검사를 통과', () => {
  assert.equal(phoneNewValue([]), null);
  assert.deepEqual(phoneNewValue(['Pictures/a/', 'Pictures/a/']), ['Pictures/a/']);
  assert.equal(phoneNewValue(['Pictures/a']), false);
  assert.equal(phoneNewValue(Array.from({length: 21}, (_, i) => `Pictures/p${i}/`)), false);
  const v = phoneNewValue(['DCIM/Camera/바다/', 'Pictures/여행/']);
  assert.equal(validValue('phone_folders_new', v), true);
});

test('폰 목록에 나타난 경로(그 자체 또는 그 아래 폴더)는 지운다', () => {
  const list = ['Pictures/여행/', 'Pictures/가족/', 'DCIM/새/'];
  assert.deepEqual(phoneNewPrune(list, [{id: 'Pictures/여행/'}, {id: 'DCIM/새/안/'}, {id: 'DCIM/Camera/'}]), ['Pictures/가족/']);
  assert.deepEqual(phoneNewPrune(list, []), list);
});

test('이름 바꾸기·옮기기·지우기를 따라간다', () => {
  const list = ['Pictures/A/새/', 'Pictures/B/'];
  assert.deepEqual(remapPhoneNew(list, 'Pictures/A/', 'DCIM/A2/'), ['DCIM/A2/새/', 'Pictures/B/']);
  assert.deepEqual(remapPhoneNew(list, 'Pictures/B/', null), ['Pictures/A/새/']);
  assert.deepEqual(phoneNewRows(['Pictures/여행/']), [{id: 'Pictures/여행/', name: '여행', count: 0, pending: true}]);
});

test('옮길 곳 창 [새 폴더] 이름 검사: 빈 이름·고른 폴더 바로 안 같은 이름(대소문자·조합형 무시)만 막는다', () => {
  const folders = [{id: 'a', name: 'Camera', parent_id: null}, {id: 'b', name: '여행', parent_id: 'a'}, {id: 'c', name: '고아', parent_id: 'gone'}];
  assert.equal(newFolderProblem(folders, ROOT, '   '), '폴더 이름을 입력해 주세요.');
  assert.equal(newFolderProblem(folders, ROOT, 'camera'), '같은 이름 폴더가 있어요.');
  assert.equal(newFolderProblem(folders, null, ' Camera '), '같은 이름 폴더가 있어요.');
  assert.equal(newFolderProblem(folders, ROOT, '고아'), '같은 이름 폴더가 있어요.', '부모가 목록에 없으면 맨 위 바로 안(나무와 같은 판단)');
  assert.equal(newFolderProblem(folders, 'a', '여행'.normalize('NFD')), '같은 이름 폴더가 있어요.');
  assert.equal(newFolderProblem(folders, ROOT, '여행'), '', '다른 폴더 안 같은 이름은 괜찮다');
  assert.equal(newFolderProblem(folders, 'a', '바다'), '');
});
