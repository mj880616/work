// 2026-12-17: 옛 Web1 공개 페이지 Edge 함수 8개를 운영에서 지웠다(요청 #3646 ③).
// 원본 폴더가 저장소에 남아 있으면 다시 배포할 길이 생기므로, 없음을 지킨다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = new URL('../../', import.meta.url).pathname;
const REMOVED = [
  'public-page-edit', 'pc0921-board', 'pc0914-checklist', 'joint-struggle-files',
  'press-conference-files', 'rail-1007-plan', 'rail-declaration-comments', 'rail-declaration-content',
];

test('지운 옛 Web1 Edge 함수 폴더는 저장소에 없다', () => {
  for (const name of REMOVED) assert.equal(existsSync(join(ROOT, 'supabase/functions', name)), false, name);
});
