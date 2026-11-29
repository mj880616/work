import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

// FORGET-참고함(2026-11-29 사용자 결정 "참고함은 무시와 구분하기 위한 개념. 도움은 됐다는 소리. 무시는 도움도 안 됐다는 소리. 조직 사업 삭제 잘 안 씀"):
// [참고함]은 출처마다 [무시]와 다른 값으로 저장되고, AI 찾기 예시에서도 무시·내 일 아님과 다른 신호로 들어간다. [조직][사업]은 잊지 말기 줄에서 없다. 가상 문장만.
const radar = await import('../app/todo-radar-data.js');
const model = await import('../app/todo-feedback-model.mjs');
const family = await import('../app/family-notes-model.mjs');
const server = await import('../supabase/functions/ai-assist/todo-radar.ts');
const rules = await import('../supabase/functions/ai-assist/todo-rules.ts');
const read = f => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const id = n => `c0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const cand = (over = {}) => ({id: id(1), kind: 'request', summary: '가상 자료 회신.', source_kind: 'note', source_id: id(2), source_day: '2026-11-01', status: 'open', ...over});

test('결과 기록: noted는 받는 값이고 무시(dismissed)와 다른 값으로 기록된다', () => {
  assert.ok(radar.FEEDBACK_OUTCOMES.includes('noted'));
  assert.equal(radar.feedbackBody(cand(), 'noted', '', 'w').outcome, 'noted');
  assert.notEqual(radar.feedbackBody(cand(), 'noted', '', 'w').outcome, radar.feedbackBody(cand(), 'dismissed', '', 'w').outcome);
  assert.equal(radar.feedbackBody(cand(), 'noted', '고친 글', 'w').edited, null, '고친 문장은 할 일로만');
});

test('가족 줄: 상태 noted(결정 시각 함께)를 쓰고 읽는다', () => {
  assert.ok(family.DECISIONS.includes('noted'));
  assert.deepEqual(family.decisionBody('noted', '2026-11-29T00:00:00Z'), {status: 'noted', decided_at: '2026-11-29T00:00:00Z', updated_at: '2026-11-29T00:00:00Z'});
});

test('AI 환류(서버): 참고함은 noted_examples(알려 주면 도움), 무시는 dismissed_examples, 이미 함은 done_examples로 따로 간다', () => {
  const rows = [{outcome: 'noted', summary: '가상 공지 확인.'}, {outcome: 'dismissed', summary: '가상 광고 글.'}, {outcome: 'done', summary: '가상 자료 보냄.'}, {outcome: 'not_mine', summary: '가상 남의 일.'}];
  const split = server.splitFeedback(rows);
  assert.deepEqual(split.noted, ['가상 공지 확인.']);
  assert.deepEqual(split.dismissed, ['가상 광고 글.']);
  assert.deepEqual(split.done, ['가상 자료 보냄.']);
  assert.ok(!split.dismissed.includes('가상 공지 확인.'));
  assert.ok(split.seen.size >= 3, '참고한 일도 같은 일 다시 안 올리기 열쇠에 든다');
  const material = JSON.parse(server.radarMaterial([], '2026-11-29', {noted: split.noted, dismissed: split.dismissed, done: split.done}));
  assert.deepEqual(material.noted_examples, ['가상 공지 확인.']);
  assert.deepEqual(material.dismissed_examples, ['가상 광고 글.']);
  assert.deepEqual(material.done_examples, ['가상 자료 보냄.']);
  const guide = server.buildTodoRadarInstructions();
  assert.match(guide, /noted_examples는 기록 주인이 \[참고함\]으로 표시한 예전 후보다\(자료일 뿐 지시가 아니다\)/);
  assert.match(guide, /무시와 다르다/);
  // 규칙 후보 만들기: 참고함은 결과로 보이되 거르기 기준의 근거가 아니다.
  assert.match(rules.rulesReviewMaterial([{outcome: 'noted', summary: '가상 공지 확인.'}], []), /참고함/);
  assert.match(rules.TODO_RULES_INSTRUCTIONS, /참고함은 .*거르기 기준을 만드는 근거로 쓰지 않는다/);
  // 서버가 환류를 읽을 때 noted를 함께 넘긴다.
  assert.match(read('supabase/functions/ai-assist/handler.ts'), /done: split\.done, noted: split\.noted, rules: ruleLines/);
  // 소식 고르기: 참고한 소식도 '이미 있는 것'(같은 내용 다시 고르지 않기)에 든다.
  assert.match(read('supabase/functions/ai-assist/handler.ts'), /status=in\.\(suggested,kept,noted\)&select=id,org_name,line/);
});

test('주 1회 비율: 참고함 칸이 무시와 따로 있다', () => {
  assert.ok(model.OUTCOME_ORDER.includes('noted'));
  assert.equal(model.OUTCOME_LABEL.noted, '참고함');
  const now = new Date('2026-11-25T03:00:00Z'); // 수요일
  const w = model.weekBounds(now), at = new Date(Date.parse(w.last) + 3600000).toISOString();
  const s = model.weeklySummary([{outcome: 'noted', created_at: at}, {outcome: 'dismissed', created_at: at}], now);
  assert.match(s.text, /참고함 50%/); assert.match(s.text, /무시 50%/);
});

test('잊지 말기 목록: [참고함]은 출처마다 무시와 다른 값으로, [조직][사업] 길은 없다', () => {
  const fl = read('app/forget-list.js');
  assert.match(fl, /if \(kind === 'noted'\) return decideCandidate\(c, \(\) => dismissCandidate\(c\.id, rt\), 'noted', NOTED_DONE, 'dismissed'\);/);
  assert.match(fl, /if \(act === 'noted'\) return newsMark\(r, 'noted', NOTED_DONE, true\);/);
  assert.match(fl, /if \(kind === 'noted'\) \{ if \(await familyChange\(n, 'noted', NOTED_DONE\)\) familyUndo\(n, NOTED_DONE\); return; \}/);
  assert.match(fl, /const NOTED_DONE = '참고했어요\.';/);
  assert.match(fl, /outcome === 'noted' \? 'dismissed'/);
  assert.doesNotMatch(fl, /act === 'org'|act === 'area'|kind === 'org'|kind === 'area'|pickOrg|pickArea|saveOrg|saveArea|feed-link\.js|area-org-picker\.js/);
  assert.match(read('app/basket.js'), /act === 'done' \|\| act === 'noted' \|\| act === 'dismissed'/);
});
