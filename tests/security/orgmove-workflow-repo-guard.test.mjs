// ORGMOVE1 (저장소 단체 이전 '미리 준비'): 저장소를 단체 계정(workonplus/work)으로 옮겨도 예약·감시 workflow가 조용히
// 멈추지 않도록, 모든 workflow의 '이 저장소에서만' 조건이 옛 저장소·새 저장소 둘 다를 정확히 받는지 본다.
// 옛 값 하나만 비교하는 조건이 다시 생기면 실패한다(정리 PR ORGMOVE2에서 옛 값을 뺄 때 이 시험도 같이 고친다).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const DIR = new URL('../../.github/workflows/', import.meta.url);
const FILES = readdirSync(DIR).filter(name => /\.ya?ml$/.test(name)).sort();
const BOTH = `contains(fromJSON('["mj880616/work","workonplus/work"]'), github.repository)`;

test('workflow 파일을 읽었다', () => {
  assert.ok(FILES.length > 20, String(FILES.length));
});

test('어느 workflow도 github.repository를 글자 하나와 ==/!=로 비교하지 않는다(옛 값 하나만 남은 조건 없음)', () => {
  const bad = [];
  for (const name of FILES) {
    const lines = readFileSync(new URL(name, DIR), 'utf8').split('\n');
    lines.forEach((line, i) => {
      // 글자(따옴표 값)와 비교하는 것만 본다. 다른 값과의 비교(예: head_repository.full_name == github.repository)는 괜찮다.
      if (/github\.repository(?:_owner)?\s*[!=]=\s*['"]|['"]\s*[!=]=\s*github\.repository(?:_owner)?\b/.test(line)) bad.push(`${name}:${i + 1}`);
    });
  }
  assert.deepEqual(bad, []);
});

test('저장소 이름 목록을 쓰는 조건은 정확히 두 저장소(옛·새)만 담는다', () => {
  let count = 0;
  const bad = [];
  for (const name of FILES) {
    const lines = readFileSync(new URL(name, DIR), 'utf8').split('\n');
    lines.forEach((line, i) => {
      if (!/github\.repository\)/.test(line) || !/fromJSON\(/.test(line)) return;
      count += 1;
      if (!line.includes(BOTH)) bad.push(`${name}:${i + 1}`);
    });
  }
  assert.deepEqual(bad, []);
  assert.ok(count >= 15, `조건 수 ${count}`);
});

test('조건에 쓰는 저장소 목록은 JSON 두 값 그대로다(와일드카드·접미사 없음)', () => {
  const list = JSON.parse(BOTH.match(/fromJSON\('(.+?)'\)/)[1]);
  assert.deepEqual(list, ['mj880616/work', 'workonplus/work']);
});

test("if: 줄에 'mj880616/work'가 목록 밖에 홀로 남지 않는다", () => {
  const bad = [];
  for (const name of FILES) {
    const lines = readFileSync(new URL(name, DIR), 'utf8').split('\n');
    lines.forEach((line, i) => {
      if (!/^\s*(?:-\s*)?if:/.test(line)) return;
      if (line.replaceAll(BOTH, '').includes('mj880616')) bad.push(`${name}:${i + 1}`);
    });
  }
  assert.deepEqual(bad, []);
});
