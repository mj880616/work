// OPS-CI속도 ③(V92-CI4): 화면 시험의 '로그인한 채로 바로 열기' 도우미(tests/app-e2e/helpers/session-login.mjs openSignedIn)를 본다.
// - 세션은 시험 코드가 저장소에 직접 쓰지 않고 앱의 세션 저장 함수(KPTURuntime.session.write)로만 넣는다(로그인 화면 길과 같은 함수).
// - 로그인 화면·로그인 경계를 보는 시험 파일은 이 도우미로 바꾸지 않고 로그인 화면을 그대로 거친다.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {LOGIN_SCREEN_SPECS} from './app-e2e/helpers/session-login.mjs';

const helper = readFileSync(new URL('./app-e2e/helpers/session-login.mjs', import.meta.url), 'utf8');
const openPart = helper.slice(helper.indexOf('export async function openSignedIn'));

test('openSignedIn은 앱의 세션 저장 함수로만 세션을 넣고, 앱 runtime-client.js를 그대로 불러 쓴다', () => {
  assert.match(openPart, /window\.KPTURuntime\.session\.write\(data\)/);
  assert.doesNotMatch(openPart, /(?:local|session)Storage/); // 기기 저장소를 직접 만지지 않는다
  assert.match(helper, /<script src="\/app\/runtime-client\.js"><\/script>/);
});

test('로그인 경계 시험 파일은 로그인 화면을 그대로 거친다', () => {
  assert.ok(LOGIN_SCREEN_SPECS.length >= 7);
  for (const name of LOGIN_SCREEN_SPECS) {
    const src = readFileSync(new URL(`./app-e2e/${name}`, import.meta.url), 'utf8');
    assert.doesNotMatch(src, /\bopenSignedIn\b/, `${name}: 로그인 화면을 건너뛰면 안 됨`);
    assert.match(src, /\/app\/login\/|login\/\?return=|loginEntry\(|enterLogin\(/, `${name}: 로그인 화면을 거쳐야 함`);
  }
});
