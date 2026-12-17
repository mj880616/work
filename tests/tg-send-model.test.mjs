// TGSEND PR4(요청 #4380): 내 프로필 '텔레그램 보내기' 장의 글자·판단(app/tg-send-model.mjs). 지어낸 자료만.
import test from 'node:test';
import assert from 'node:assert/strict';
import {tgState, summaryText, phoneValue, codeValue, errorText, sendLine, resultLabel} from '../app/tg-send-model.mjs';

test('상태: 서버 답의 아는 상태만, 모르면 장 없음(null)', () => {
  assert.deepEqual(tgState({ok: true, status: 'connected', display_name: '가상', connected_at: '2026-12-16T00:00:00Z', ready: true}),
    {status: 'connected', name: '가상', connectedAt: '2026-12-16T00:00:00Z', ready: true});
  assert.equal(tgState({ok: true, status: 'weird'}), null);
  assert.equal(tgState({ok: false, status: 'off'}), null);
  assert.equal(tgState(null), null);
  assert.deepEqual(['connected', 'off', 'pending_code'].map(status => summaryText({status})), ['연결됨', '꺼짐', '연결하는 중']);
});

test('입력: 전화번호는 국가번호부터(앞 0은 틀림), 코드는 숫자 4~8자', () => {
  assert.equal(phoneValue('+82 10-0000-0000'), '+821000000000');
  assert.equal(phoneValue('82 10 0000 0000'), '+821000000000');
  assert.equal(phoneValue('010-0000-0000'), '');
  assert.equal(phoneValue('abc'), '');
  assert.equal(codeValue(' 24 680 '), '24680');
  assert.equal(codeValue('12'), '');
  assert.equal(codeValue('12a45'), '');
});

test('거절 코드 → 일상어, 너무 빠름은 기다릴 시간', () => {
  assert.match(errorText({serverCode: 'BAD_CODE'}), /코드가 맞지 않아요/);
  assert.match(errorText({serverCode: 'LOGIN_LIMIT'}), /하루 5번/);
  assert.equal(errorText({serverCode: 'TG_BLOCKED', retryAfter: 300}), '텔레그램이 잠시 막았어요. 5분 뒤 다시 해 주세요.');
  assert.equal(errorText({serverCode: 'TG_BLOCKED', retryAfter: 30}), '텔레그램이 잠시 막았어요. 30초 뒤 다시 해 주세요.');
  assert.equal(errorText(new Error('x')), '하지 못했어요. 잠시 뒤 다시 해 주세요.');
});

test('보낸 글 한 줄: 글 앞 40자 + 보낸 수, 사람마다 결과 말', () => {
  const job = {id: 'j1', text: '가'.repeat(50), recipient_count: 3};
  const items = [
    {job_id: 'j1', position: 2, name: '나', status: 'failed', reason: 'PRIVACY'},
    {job_id: 'j1', position: 1, name: '가', status: 'sent', reason: null},
    {job_id: 'j1', position: 3, name: '다', status: 'skipped', reason: 'STOPPED'},
    {job_id: 'j2', position: 1, name: '라', status: 'sent', reason: null},
  ];
  const line = sendLine(job, items);
  assert.equal(line.text, `${'가'.repeat(40)}…`);
  assert.equal(line.sum, '1/3명 보냄');
  assert.deepEqual(line.people, [{name: '가', result: '보냄'}, {name: '나', result: '실패 · 상대가 막음'}, {name: '다', result: '보내지 않음 · 앞에서 멈춤'}]);
  assert.equal(resultLabel('queued', null), '보내는 중');
});
