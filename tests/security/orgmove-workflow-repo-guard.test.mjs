// ORGMOVE2 (저장소 단체 이전 마무리): 저장소가 단체 계정(workonplus/work)으로 옮겨졌으므로 모든 workflow의
// '이 저장소에서만' 조건은 새 저장소 하나만 정확히 받는다. 옛 저장소 이름·두 저장소 목록이 다시 생기면 실패한다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const DIR = new URL('../../.github/workflows/', import.meta.url);
const FILES = readdirSync(DIR).filter(name => /\.ya?ml$/.test(name)).sort();
const ONLY = "github.repository == 'workonplus/work'";
const LITERAL = /github\.repository(?:_owner)?\s*[!=]=\s*['"]|['"]\s*[!=]=\s*github\.repository(?:_owner)?\b/;
const OLD_OWNER = 'mj' + '880616';

test('workflow 파일을 읽었다', () => {
  assert.ok(FILES.length > 20, String(FILES.length));
});

test('github.repository를 글자와 비교하는 조건은 새 저장소 하나와 ==로만 비교한다', () => {
  let count = 0;
  const bad = [];
  for (const name of FILES) {
    const lines = readFileSync(new URL(name, DIR), 'utf8').split('\n');
    lines.forEach((line, i) => {
      // 글자(따옴표 값)와 비교하는 것만 본다. 다른 값과의 비교(예: head_repository.full_name == github.repository)는 괜찮다.
      if (!LITERAL.test(line)) return;
      count += 1;
      if (LITERAL.test(line.replaceAll(ONLY, ''))) bad.push(`${name}:${i + 1}`);
    });
  }
  assert.deepEqual(bad, []);
  assert.ok(count >= 15, `조건 수 ${count}`);
});

test('저장소 이름 목록(fromJSON)으로 고르는 조건이 남지 않는다', () => {
  const bad = [];
  for (const name of FILES) {
    const lines = readFileSync(new URL(name, DIR), 'utf8').split('\n');
    lines.forEach((line, i) => {
      if (/fromJSON\(/.test(line) && /github\.repository\)/.test(line)) bad.push(`${name}:${i + 1}`);
    });
  }
  assert.deepEqual(bad, []);
});

test('workflow 어디에도 옛 저장소 주인 이름이 남지 않는다', () => {
  const bad = [];
  for (const name of FILES) {
    const lines = readFileSync(new URL(name, DIR), 'utf8').split('\n');
    lines.forEach((line, i) => { if (line.includes(OLD_OWNER)) bad.push(`${name}:${i + 1}`); });
  }
  assert.deepEqual(bad, []);
});
