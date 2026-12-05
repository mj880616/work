// CC-V84 주간보고 → 조직 기록 채우기(사용자 요청 12/4): 조직보고 칸에서 조직 기록이 아닌 줄(일정 줄)에 쓴 보고용 글이
// 그 조직 기록에 없으면 기록 한 줄로 채운다. 순수 규칙(record-window-model.mjs fillPlan·filledAlready·orgCell)만 본다. 이름·글은 모두 가짜.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as M from '../app/record-window-model.mjs';

const read = p => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const W = '2026-11-16', ORG = 'aaaaaaaa-0000-4000-8000-000000000001', OTHER = 'bbbbbbbb-0000-4000-8000-000000000002';
const rec = (id, day, raw, org = ORG) => M.recordItem({id, organization_id: org, raw_text: raw, occurred_at: `${day}T12:00:00+09:00`, created_at: '2026-11-10T00:00:00Z'});
const ev = (key, day, text, x = {}) => ({kind: 'event', key, org: ORG, day, end_day: null, text, cal: 'primary', ...x});
const evMark = (key, report_body, x = {}) => ({id: `m-${key}`, week_start: W, section: 'org', ref_kind: 'event', ref_key: key, report_body, choice: null, detail: null, ...x});
const lineFor = (event, mark) => M.lineOf(event, mark);

test('(a) 조직 기록에 없는 보고용 글(일정 줄) → 그 조직·그 날짜 기록 한 줄로 채움', () => {
  const l = lineFor(ev('e1', '2026-11-19', '가상지부 대의원대회'), evMark('e1', '가상지부 대의원대회 — 안건 3건 통과'));
  const plan = M.fillPlan({line: l, report: l.report, records: [], orgIds: [ORG]});
  assert.deepEqual(plan, {organization_id: ORG, raw_text: '가상지부 대의원대회 — 안건 3건 통과', day: '2026-11-19', end_day: null});
  assert.deepEqual(M.newRecordFields(plan), {occurred_at: '2026-11-19T12:00:00+09:00', end_day: null});
});

test('(a) 기간 일정은 끝 날까지 기간 기록으로', () => {
  const l = lineFor(ev('e2', '2026-11-18', '가상 집중 교섭', {end_day: '2026-11-20'}), evMark('e2', '가상 집중 교섭 3일'));
  assert.equal(M.fillPlan({line: l, report: l.report, orgIds: [ORG]}).end_day, '2026-11-20');
});

test('(b) 같은 조직·같은 주 기록에 띄어쓰기·문장부호만 다른 같은 글이 있으면 채우지 않음', () => {
  const l = lineFor(ev('e1', '2026-11-19', '가상 회의'), evMark('e1', '가상지부 대의원대회: 안건 3건 통과.'));
  const same = rec('u1', '2026-11-17', '가상지부  대의원대회 — 안건 3건 통과');
  assert.equal(M.fillPlan({line: l, report: l.report, records: [same], orgIds: [ORG]}), null);
  // 다른 주·다른 조직의 같은 글은 겹침이 아님
  assert.ok(M.fillPlan({line: l, report: l.report, records: [rec('u2', '2026-11-10', '가상지부 대의원대회 안건 3건 통과')], orgIds: [ORG]}));
  assert.ok(M.fillPlan({line: l, report: l.report, records: [rec('u3', '2026-11-19', '가상지부 대의원대회 안건 3건 통과', OTHER)], orgIds: [ORG]}));
  // 비슷한 글은 겹침으로 보지 않음(같은 글만)
  assert.ok(M.fillPlan({line: l, report: l.report, records: [rec('u4', '2026-11-19', '가상지부 대의원대회 안건 2건 통과')], orgIds: [ORG]}));
});

test('(c) 조직 기록에서 온 줄(보고용 글을 고친 기록 줄)은 채우지 않음', () => {
  const r = rec('u1', '2026-11-19', '가상지부 간담회');
  const l = M.lineOf(r, {id: 'm', week_start: W, section: 'org', ref_kind: 'org_update', ref_key: 'u1', report_body: '가상지부 간담회 — 다음 주 재개', choice: null, detail: null});
  assert.equal(M.fillPlan({line: l, report: l.report, records: [r], orgIds: [ORG]}), null);
});

test('(d) 이 창의 내 조직이 아니면 채우지 않음(서버는 조직 기록 owner RLS로 따로 거절)', () => {
  const l = lineFor(ev('e1', '2026-11-19', '가상 회의', {org: OTHER}), evMark('e1', '가상 회의 결과'));
  assert.equal(M.fillPlan({line: l, report: l.report, orgIds: [ORG]}), null);
  assert.equal(M.fillPlan({line: l, report: l.report, orgIds: []}), null);
  const src = read('app/record-window-view.js');
  // 채우기는 기존 로그인 사용자 길 하나(saveOrganizationUpdate → app_suborganization_updates, owner RLS) — 다른 쓰기 길·서버 권한 우회 없음.
  assert.match(src, /async function fillRecord[\s\S]*?M\.fillPlan\(\{line: l, report, records: ctl\.records, orgIds: ctl\.orgIds\}\)[\s\S]*?saveOrganizationUpdate\(/);
  assert.doesNotMatch(src, /service_role|SERVICE_ROLE/);
});

test('(e) 보고용 글을 지우거나(원래 글로) 보고에서 빼면 채우기를 부르지 않음 — 이미 채운 기록은 그대로', () => {
  const l = lineFor(ev('e1', '2026-11-19', '가상 회의'), evMark('e1', null, {choice: 'out'}));
  assert.equal(M.fillPlan({line: l, report: null, orgIds: [ORG]}), null);
  const src = read('app/record-window-view.js');
  // 빼기는 그 주 표시(choice out)만 쓰고, 채운 기록을 지우는 길은 없다.
  assert.doesNotMatch(src.match(/async function fillRecord[\s\S]*?\n  \}\n/)[0], /DELETE|deleteOrgUpdate/);
});

test('(f) 같은 줄을 여러 번 저장해도 두 번째부터는 채우지 않음, 글을 고치면 고친 글만 새로', () => {
  const event = ev('e1', '2026-11-19', '가상 회의');
  const first = lineFor(event, evMark('e1', '가상 회의 결과 정리'));
  const plan = M.fillPlan({line: first, report: first.report, records: [], orgIds: [ORG]});
  const filled = rec('new1', plan.day, plan.raw_text);
  assert.equal(M.fillPlan({line: first, report: first.report, records: [filled], orgIds: [ORG]}), null);
  const edited = lineFor(event, evMark('e1', '가상 회의 결과 정리 — 다음 회의 12월'));
  assert.ok(M.fillPlan({line: edited, report: edited.report, records: [filled], orgIds: [ORG]}));
});

test('채운 뒤 표에서는 일정 줄이 감춰지고 기록 줄 하나만 보임(같은 줄 두 번 안 보임)', () => {
  const event = ev('e1', '2026-11-19', '가상 회의');
  const marks = [evMark('e1', '전혀 다른 말로 쓴 보고용 글')];
  const before = M.orgCell({org: ORG, week: W, events: [event], marks});
  assert.deepEqual(before.shown.map(l => l.kind), ['event']);
  const filled = rec('new1', '2026-11-19', '전혀 다른 말로 쓴 보고용 글');
  const after = M.orgCell({org: ORG, week: W, records: [filled], events: [event], marks});
  assert.deepEqual(after.shown.map(l => [l.kind, l.text]), [['org_update', '전혀 다른 말로 쓴 보고용 글']]);
});
