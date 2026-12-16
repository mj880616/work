// CC-현황판주소(요청 #4218): 개발 기록(history.json) 뽑기 규칙 — CC가 쓰던 hist.py와 같은 결과.
import assert from 'node:assert/strict';
import test from 'node:test';
import { buildHistory, clean, historyRow, requestTitle } from '../scripts/cc-board-history.mjs';

test('clean: 주석·코드 표시·굵게·링크·주소를 걷고 160자에서 자른다', () => {
  assert.equal(clean('<!-- 숨김 --> **굵게** `코드` [글](https://x.test) https://y.test 끝 -'), '굵게 코드 글 끝');
  assert.equal(clean('가'.repeat(170)).length, 161);
});

test('historyRow: 배경/한 줄 요약 줄에서 왜·결과, 요청 번호면 요청 제목', () => {
  const titles = new Map([['4218', requestTitle('[요청][CC] 현황판을 계정과 상관없이')]]);
  const row = historyRow({
    n: 4300, t: '[CC-현황판주소]  현황판 Worker  (요청 #4218)', at: '2026-12-12T01:30:00Z',
    b: '행 이름: CC-현황판주소\r\n배경: 한 계정 게시물이라 다른 계정이 못 고침\r\n한 줄 요약: Worker 경로에 공개 자료 현황판'
  }, titles);
  assert.deepEqual(row, {
    n: 4300, d: '2026-12-12 10:30', t: '[CC-현황판주소] 현황판 Worker (요청 #4218)', tag: 'CC-현황판주소',
    row: 'CC-현황판주소', why: '요청: 현황판을 계정과 상관없이 — 한 계정 게시물이라 다른 계정이 못 고침',
    res: 'Worker 경로에 공개 자료 현황판', req: ['4218']
  });
});

test('historyRow: 절 머리(## 원인 / ## 변경)·번호 절에서 첫 글 줄, 없으면 제목이 결과', () => {
  const a = historyRow({ n: 1, t: '[X] 고침', at: '2026-12-01T00:00:00Z', b: '## 원인\n\n| 표 |\n저장 순서가 거꾸로였다\n## 변경\n- 순서를 바로잡았다\n' });
  assert.equal(a.why, '저장 순서가 거꾸로였다');
  assert.equal(a.res, '순서를 바로잡았다');
  const b = historyRow({ n: 2, t: '[X] 다른 고침', at: '2026-12-01T00:00:00Z', b: '3. 원인(사실/추정)\n- 사실: 캐시가 남음\n4. 변경 파일 요약\n- 해당 없음' });
  assert.equal(b.why, '', '사실·추정으로 시작하는 줄은 버린다(hist.py BAD)');
  assert.equal(b.res, '다른 고침');
});

test('buildHistory: count가 맨 앞, 늦은 것부터', () => {
  const text = buildHistory([
    { n: 1, t: '앞', at: '2026-12-01T00:00:00Z', b: '' },
    { n: 2, t: '뒤', at: '2026-12-02T00:00:00Z', b: '' }
  ], new Map());
  assert.match(text, /^\{"count":2,"rows":\[/);
  assert.deepEqual(JSON.parse(text).rows.map(r => r.n), [2, 1]);
});

test('mergeRows·historyText: 앞 판에 새로 읽은 PR을 번호로 합치고(새것이 이김) count가 맨 앞', async () => {
  const { mergeRows, historyText } = await import('../scripts/cc-board-history.mjs');
  const previous = [{ n: 1, d: '2026-12-01 09:00', t: '옛' }, { n: 2, d: '2026-12-02 09:00', t: '고치기 전' }];
  const fresh = [{ n: 2, d: '2026-12-02 09:00', t: '고친 뒤' }, { n: 3, d: '2026-12-03 09:00', t: '새' }];
  const text = historyText(mergeRows(previous, fresh));
  assert.match(text, /^\{"count":3,"rows":\[/);
  assert.deepEqual(JSON.parse(text).rows.map(r => [r.n, r.t]), [[3, '새'], [2, '고친 뒤'], [1, '옛']]);
});
