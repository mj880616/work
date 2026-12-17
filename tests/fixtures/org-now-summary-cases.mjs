// ORGNOW ⑤: 조직 '현재 요약' 고르기 규칙의 같은 사례 표. Drive 요약(core.mjs orgSummaryOf)과
// Claude 연결 DB 함수(public.app_mcp_org_status, 20261216090000)가 이 표 하나로 같은 답을 내는지 본다. 모두 가짜 글.
// ageDays: '지금' 문단을 만든 지 며칠(null = 문단 없음). old: 옛 '최근 1달 요약'. from: 'now' | 'old' | null.
export const ORG_NOW_SUMMARY_CASES = Object.freeze([
  { key: 'fresh-now-over-old', nowText: '가상 지금 문단 하나임.', ageDays: 1, old: '가상 옛 요약 하나', from: 'now', text: '가상 지금 문단 하나임.' },
  { key: 'fresh-now-no-old', nowText: '가상 지금 문단 둘임.', ageDays: 29, old: null, from: 'now', text: '가상 지금 문단 둘임.' },
  { key: 'stale-now-old-wins', nowText: '가상 오래된 문단 셋임.', ageDays: 40, old: '가상 옛 요약 셋', from: 'old', text: '가상 옛 요약 셋' },
  { key: 'stale-now-no-old', nowText: '가상 오래된 문단 넷임.', ageDays: 40, old: '  ', from: 'now', text: '가상 오래된 문단 넷임.' },
  { key: 'blank-now-old', nowText: '   ', ageDays: 1, old: '가상 옛 요약 다섯', from: 'old', text: '가상 옛 요약 다섯' },
  { key: 'no-now-old', nowText: null, ageDays: null, old: '가상 옛 요약 여섯', from: 'old', text: '가상 옛 요약 여섯' },
  { key: 'nothing', nowText: null, ageDays: null, old: null, from: null, text: '' },
]);
