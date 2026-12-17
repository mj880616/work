import test from 'node:test';
import assert from 'node:assert/strict';
import * as core from '../../supabase/functions/drive-summary/core.mjs';
import { ORG_NOW_SUMMARY_CASES } from '../fixtures/org-now-summary-cases.mjs';

// ORGNOW ⑤(요청 #4511): Drive 요약 "현재 요약"은 조직 '지금' 문단을 먼저(30일 안), 없거나 오래되면 옛 요약, 그것도 없으면 오래된 문단.
// 같은 사례 표를 DB 시험(tests/auth-handoff/org-now-mcp-read-db.test.mjs)도 쓴다 — 두 곳 규칙이 갈라지면 둘 중 하나가 실패한다.
const now = new Date('2026-12-16T03:00:00Z'), DAY = 86400000;
const briefOf = c => c.ageDays == null ? undefined : { organization_id: c.key, now_text: c.nowText, now_at: new Date(now.getTime() - c.ageDays * DAY).toISOString() };

test('orgSummaryOf follows the shared case table', () => {
  for (const c of ORG_NOW_SUMMARY_CASES) {
    const s = core.orgSummaryOf({ id: c.key, recent_month_summary: c.old }, briefOf(c), now);
    assert.equal(s.from, c.from, c.key);
    assert.equal(s.text, c.text, c.key);
    if (c.from === 'now') assert.equal(s.day, new Date(now.getTime() - c.ageDays * DAY + 9 * 3600000).toISOString().slice(0, 10), c.key);
  }
  assert.equal(core.ORG_NOW_FRESH_DAYS, 30);
});

const fixtureData = (extra = {}) => ({
  organizations: [{ id: 'o1', name: '가상 가지부', active: true, recent_month_summary: '가상 옛 요약' }, { id: 'o2', name: '가상 나지부', active: true, recent_month_summary: '' }],
  organizationUpdates: [], projects: [], workstreams: [], progress: [], milestones: [], taskLinks: [], documents: [], meetings: [], ...extra,
});

test('organization copy shows the now paragraph first with its day, the old summary otherwise', () => {
  const org = core.renderDocuments(fixtureData({ orgBriefs: [{ organization_id: 'o1', now_text: '가상 지금 문단임.\n다음 일정: 12.20 가상 협의', now_at: '2026-12-15T01:00:00Z' }] }), now).org;
  assert.match(org, /<h2>가상 가지부<\/h2>\n<p>현재 요약: 가상 지금 문단임\.<br>다음 일정: 12\.20 가상 협의 \(2026-12-15 정리\)<\/p>/);
  assert.match(org, /<h2>가상 나지부<\/h2>\n<p>현재 요약: 없음<\/p>/);
  const plain = core.renderDocuments(fixtureData(), now).org;
  assert.match(plain, /<p>현재 요약: 가상 옛 요약<\/p>/);
  assert.doesNotMatch(plain, /정리\)/);
});

test('a paragraph row for an organization not in the list is never printed', () => {
  const org = core.renderDocuments(fixtureData({ orgBriefs: [{ organization_id: 'shared-other', now_text: 'PRIVATE_SHARED_NOW', now_at: '2026-12-15T01:00:00Z' }] }), now).org;
  assert.doesNotMatch(org, /PRIVATE_SHARED_NOW/);
});
