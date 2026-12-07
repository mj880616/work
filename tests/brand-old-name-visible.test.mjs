// V88-G1 일 2: 사용자에게 보이는 서버 글자(Claude 연결 안내·오류, 물어보기 안내)에 옛 이름이 남지 않는다.
// 식별자(web2_* 도구 이름·source 값·함수 폴더 이름)는 바꾸지 않으므로 글자 상수만 본다.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';

const read = p => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('mcp-read 사용자 안내 글에는 옛 이름 Web2가 없다(식별자 web2_*·source 값은 예외)', () => {
  const lines = read('supabase/functions/mcp-read/core.mjs').split('\n').filter(l => !l.trim().startsWith('//'));
  const bad = lines.filter(l => /Web2/.test(l));
  assert.deepEqual(bad, []);
  assert.match(read('supabase/functions/mcp-read/core.mjs'), /resource_name: 'WORK ON\+ 읽기'/);
});

test('물어보기 준비 안 됨 안내는 WORK ON+ 이름을 쓴다', () => {
  const s = read('supabase/functions/ai-assist/handler.ts');
  assert.match(s, /ask_not_ready: "WORK ON\+에 물어보기/);
  assert.doesNotMatch(s, /노동조합\+에 물어보기/);
  assert.match(read('supabase/functions/ai-assist/web2-ask.ts'), /개인 업무 시스템\(WORK ON\+\)/);
});
