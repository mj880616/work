// WEEKLY-수기수정본(요청 3661): 한글에서 고쳐 올린 '내 수정본'의 3. 2)·4. 1) 표에 새로 쓴 줄 → 그 조직 기록 채우기 계획(순수 규칙, weekly-final-fill.mjs).
// 이름·글은 모두 지어낸 것(A노조·가상지부). 기준은 그 주에 Web2가 내준 초안 줄(draft.issued).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as F from '../app/weekly-final-fill.mjs';
import {recordItem} from '../app/record-window-model.mjs';

const W = '2026-11-16', A = 'aaaaaaaa-0000-4000-8000-000000000001', B = 'bbbbbbbb-0000-4000-8000-000000000002';
const ORGS = [{id: A, name: 'A노동조합', aliases: []}, {id: B, name: '가상지부', aliases: ['가상 지부']}];
const issued = lines => ({at: '2026-11-20T06:00:00Z', from: 'generated', lines});
// Web2가 내준 초안(1~4절 글 줄) — 요약표 줄 몇 개 + 3. 2)·4. 1) 줄.
const ISSUED = issued([
  {section: 'work', text: '가상 영역'}, {section: 'work', text: '가상 과제'}, {section: 'work', text: '- 가상 사업 진행'},
  {section: 'struggle', text: '가상지부'}, {section: 'struggle', text: '- 11.17. 가상 교섭 결렬'},
  {section: 'orgs', text: 'A노조'}, {section: 'orgs', text: '- 11.18. 가상 간담회'},
]);
// 수정본 1~4절 줄(비율 기준) = 초안 줄 + 사람이 더한 줄.
const linesOf = extra => [...ISSUED.lines, ...extra.map(text => ({section: 'orgs', text}))];
const report = ({orgs = [], sites = []} = {}) => ({orgs, sites});
const rec = (id, org, day, raw) => recordItem({id, organization_id: org, raw_text: raw, occurred_at: `${day}T12:00:00+09:00`});

test('4. 1) 조직 칸에 사람이 새로 쓴 줄 → 그 조직 기록 한 줄(날짜 없음 = 그 주 금요일), 초안에 있던 줄은 건너뜀', () => {
  const r = F.finalFillPlan({week: W, issued: ISSUED, orgs: ORGS, lines: linesOf(['- 가상 위원회 구성 논의']),
    report: report({orgs: [{org: ['A노조'], status: ['- 11.18. 가상 간담회', '- 가상 위원회 구성 논의']}]})});
  assert.equal(r.status, 'ok');
  assert.deepEqual(r.plans, [{organization_id: A, raw_text: '가상 위원회 구성 논의', day: '2026-11-20', end_day: null, day_none: true, table: 'orgs'}]);
  assert.deepEqual(r.counts, {fresh: 1, same: 0, no_org: 0, over: 0});
});

test('3. 2) 투쟁 사업장 칸: 날짜를 붙여 고친 줄은 그 날짜(기간이면 끝 날까지) 기록으로, 별칭·지부 붙은 이름도 맞춤', () => {
  const r = F.finalFillPlan({week: W, issued: ISSUED, orgs: ORGS, lines: linesOf(['x']),
    report: report({sites: [{org: ['가상 지부', '(쟁의)'], status: ['- 11.17. 가상 교섭 결렬', '- 11.19.~11.21. 가상 집중 교섭 3일', '- 11.20. 가상 조정 신청']}]})});
  assert.deepEqual(r.plans.map(p => [p.organization_id, p.raw_text, p.day, p.end_day, p.day_none, p.table]), [
    [B, '가상 집중 교섭 3일', '2026-11-19', '2026-11-21', false, 'sites'],
    [B, '가상 조정 신청', '2026-11-20', null, false, 'sites'],
  ]);
});

test('같은 조직·그 주 기록에 같은 글(띄어쓰기·문장부호만 다름)이 있으면 건너뜀 — 다시 올려도 두 번 만들지 않음', () => {
  const records = [rec('u1', A, '2026-11-20', '가상 위원회 구성 논의.')];
  const r = F.finalFillPlan({week: W, issued: ISSUED, orgs: ORGS, records, lines: linesOf(['- 가상 위원회  구성 논의']),
    report: report({orgs: [{org: ['A노조'], status: ['- 가상 위원회  구성 논의', '- 가상 위원회 구성 논의']}]})});
  assert.deepEqual(r.plans, []);
  assert.deepEqual(r.counts, {fresh: 2, same: 2, no_org: 0, over: 0});
});

test('조직 칸 이름이 내 담당조직과 안 맞으면 채우지 않고 세기만(애매하게 둘 이상 맞아도)', () => {
  const r = F.finalFillPlan({week: W, issued: ISSUED, orgs: ORGS, lines: linesOf(['x', 'y']),
    report: report({orgs: [{org: ['다른 사업장'], status: ['- 가상 새 소식']}, {org: [], status: ['- 이름 없는 칸 소식']}]})});
  assert.deepEqual(r.plans, []);
  assert.equal(r.counts.no_org, 2);
});

test('기준(그 주 받은 초안)이 없으면·수정본이 너무 다르면·읽은 줄이 너무 적으면 아무것도 채우지 않음', () => {
  const rep = report({orgs: [{org: ['A노조'], status: ['- 가상 새 소식']}]});
  assert.equal(F.finalFillPlan({week: W, issued: null, orgs: ORGS, lines: linesOf([]), report: rep}).status, 'no_baseline');
  assert.equal(F.finalFillPlan({week: W, issued: {at: 'x', lines: 'bad'}, orgs: ORGS, lines: linesOf([]), report: rep}).status, 'no_baseline');
  assert.equal(F.finalFillPlan({week: '11/16', issued: ISSUED, orgs: ORGS, lines: linesOf([]), report: rep}).status, 'no_baseline');
  // 다른 주 파일: 줄 대부분이 초안에 없음(60% 넘음).
  const other = ['다른 주 1', '다른 주 2', '다른 주 3', '다른 주 4', '다른 주 5', '다른 주 6', '다른 주 7', '다른 주 8', '다른 주 9', '다른 주 10', '다른 주 11'];
  const far = F.finalFillPlan({week: W, issued: ISSUED, orgs: ORGS, lines: linesOf(other), report: rep});
  assert.deepEqual([far.status, far.plans], ['too_different', []]);
  assert.equal(F.finalFillPlan({week: W, issued: ISSUED, orgs: ORGS, lines: [{section: 'orgs', text: 'A노조'}], report: rep}).status, 'few_lines');
});

test('한 번에 채우는 줄은 FILL_MAX 까지, 나머지는 세기만', () => {
  const many = Array.from({length: F.FILL_MAX + 3}, (_, i) => `- 가상 소식 ${i + 1}번`);
  const r = F.finalFillPlan({week: W, issued: issued([...ISSUED.lines, ...many.map(text => ({section: 'work', text: text + '!'}))]), orgs: ORGS,
    lines: [...ISSUED.lines, ...many.map(text => ({section: 'work', text: text + '!'}))], report: report({orgs: [{org: ['A노조'], status: many}]})});
  assert.equal(r.plans.length, F.FILL_MAX);
  assert.equal(r.counts.over, 3);
});

test('줄 글 → 기록 날짜: Web2 날짜 모양만 날짜로, 붙은 숫자 글은 글 그대로, 연말·연초 넘김', () => {
  assert.deepEqual(F.fillLine('- 11.2. 가상 교섭', W), {text: '가상 교섭', day: '2026-11-02', end_day: null, none: false});
  assert.deepEqual(F.fillLine('○ 가상 3.1운동 기념 행사', W), {text: '가상 3.1운동 기념 행사', day: '2026-11-20', end_day: null, none: true});
  assert.deepEqual(F.fillLine('- 1.5. 가상 신년 교섭', '2026-12-28'), {text: '가상 신년 교섭', day: '2027-01-05', end_day: null, none: false});
  assert.deepEqual(F.fillLine('- 12.30. 가상 송년 회의', '2027-01-04'), {text: '가상 송년 회의', day: '2026-12-30', end_day: null, none: false});
  // 모르는 모양(끝이 앞선 기간)은 날짜로 읽지 않고 글 그대로 날짜 없음 기록.
  assert.deepEqual(F.fillLine('- 11.20.~11.18. 가상 거꾸로 기간', W), {text: '11.20.~11.18. 가상 거꾸로 기간', day: '2026-11-20', end_day: null, none: true});
  assert.equal(F.fillLine('- ', W), null);
  assert.equal(F.fillLine('- ·', W), null);
});

test('공용 규칙을 다시 쓰지 않는다: 새 줄 기준은 weekly-lines.mjs, 조직 맞추기는 org-name-match.mjs, 같은 글은 record-window-model.mjs filledAlready', () => {
  const src = readFileSync(new URL('../app/weekly-final-fill.mjs', import.meta.url), 'utf8');
  for (const s of ["from './weekly-lines.mjs'", "from './org-name-match.mjs'", "filledAlready", "from './record-window-model.mjs'"]) assert.ok(src.includes(s), s);
  const io = readFileSync(new URL('../app/weekly-final-fill.js', import.meta.url), 'utf8');
  assert.match(io, /saveOrganizationUpdate/); // #3518 과 같은 저장 길(owner RLS)
  assert.match(io, /source_kind: 'user'/);
  assert.doesNotMatch(io, /localStorage|sessionStorage|console\.(log|warn|error)/); // 기기 저장 없음, 글 로그 없음
});
