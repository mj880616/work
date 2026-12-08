// OPS-CI속도 ③(V92-CI4): 화면 시험의 '로그인한 채로 바로 열기' 도우미(tests/app-e2e/helpers/session-login.mjs openSignedIn)를 본다.
// - 앱 세션 칸 이름·주소·공개 키를 앱 코드(app/runtime-client.js)에서 그대로 읽는다(시험이 따로 적어 둔 값이 앱과 어긋나지 않게).
// - 로그인 화면·로그인 경계를 보는 시험 파일은 이 도우미로 바꾸지 않고 로그인 화면을 그대로 거친다.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {SIGNED_IN_RUNTIME, LOGIN_SCREEN_SPECS} from './app-e2e/helpers/session-login.mjs';

const runtime = readFileSync(new URL('../app/runtime-client.js', import.meta.url), 'utf8');

test('세션 칸 이름·주소·공개 키는 앱 코드의 값과 같다', () => {
  assert.equal(SIGNED_IN_RUNTIME.sessionKey, runtime.match(/sessionKey:'([^']+)'/)[1]);
  assert.equal(SIGNED_IN_RUNTIME.url, runtime.match(/\burl:'([^']+)'/)[1]);
  assert.equal(SIGNED_IN_RUNTIME.key, runtime.match(/\bkey:'([^']+)'/)[1]);
  // 앱이 세션을 읽는 곳이 이 칸(localStorage[sessionKey])이어야 도우미가 넣은 세션을 앱이 그대로 읽는다.
  assert.match(runtime, /localStorage\.getItem\(config\.sessionKey\)/);
});

test('로그인 경계 시험 파일은 로그인 화면을 그대로 거친다', () => {
  assert.ok(LOGIN_SCREEN_SPECS.length >= 7);
  for (const name of LOGIN_SCREEN_SPECS) {
    const src = readFileSync(new URL(`./app-e2e/${name}`, import.meta.url), 'utf8');
    assert.doesNotMatch(src, /\bopenSignedIn\b/, `${name}: 로그인 화면을 건너뛰면 안 됨`);
    assert.match(src, /\/app\/login\/|login\/\?return=|loginEntry\(|enterLogin\(/, `${name}: 로그인 화면을 거쳐야 함`);
  }
});
