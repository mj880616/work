// NTK1(요청 4081번, docs/design/report-kind-group.md): 사업 보고 영역 폴더 안 종류 묶음 — 글자·차례·묶기 계산 한 곳(순수 함수).
// 종류 값은 DB 검사(migration 20261211070000 app_meetings_report_group_check)와 같다. 자동 분류는 DB가 저장할 때 한다(화면은 읽기만).
import { word } from './brand/brand.mjs';
// 기본 낱말 표(DEFAULT_REPORT_WORDS)는 DB 함수 private.app_report_group_words의 기본 표와 같다(tests/report-group-model.test.mjs가 맞춤).

// 화면 글자는 얼굴별(WORK ON+ 기본 얼굴은 app/brand/girok-words.mjs '…#rgroup' — 노조 색 글자 없이). 값(id)은 얼굴과 상관없이 같다.
export const REPORT_GROUPS = Object.freeze([
  ['regular', word('정기 회의', 'rgroup')],
  ['branch', word('산하조직', 'rgroup')],
  ['negotiation', word('교섭·협의', 'rgroup')],
  ['action', word('투쟁·행동', 'rgroup')],
  ['policy', word('국회·정책', 'rgroup')],
  ['other', word('기타', 'rgroup')],
]);
export const REPORT_GROUP_IDS = Object.freeze(REPORT_GROUPS.map(([id]) => id));
const LABELS = new Map(REPORT_GROUPS);
export const reportGroupLabel = id => LABELS.get(id) || LABELS.get('other');
export const isReportGroup = id => LABELS.has(id);

// 사람마다 고칠 수 있는 종류(정기 회의·기타는 낱말이 아니라 규칙). 표 위 줄이 먼저 이긴다.
export const REPORT_WORD_KINDS = Object.freeze(['action', 'branch', 'negotiation', 'policy']);
export const DEFAULT_REPORT_WORDS = Object.freeze({
  action: Object.freeze(['기자회견', '집회', '선전전', '결의대회', '총궐기']),
  branch: Object.freeze(['총회', '간담회', '교육', '지부', '지회', '산별']),
  negotiation: Object.freeze(['면담', '협의', '교섭', '부처', '장관', '대통령실']),
  policy: Object.freeze(['국회', '토론회', '기고', '정책', '법안']),
});

// 서버가 만든 사업 보고 노트(회차 report · 회의 이름 묶음 report_series). 그 밖의 노트는 묶지 않는다.
export const isReportRecord = note => note?.record_kind === 'report' || note?.record_kind === 'report_series';

// 보고 하나의 종류(app_meetings 줄). 아직 못 정한 것(서버 AI 몫)·모르는 값은 기타 묶음에 둔다.
const groupOfMeeting = m => (m && isReportGroup(m.report_group) ? m.report_group : 'other');
const timeOf = v => { const t = Date.parse(v || ''); return Number.isFinite(t) ? t : 0; };

// 노트 하나의 묶음 정보: {group, at(최신 위 정렬용), rounds(묶음 머리 개수), meeting(⋯ [종류 바꾸기] 대상 보고 줄), series}.
// 묶음 노트는 그 아래 회차 노트 중 회의 일시가 가장 늦은 보고를 따른다(회차는 같은 종류로 함께 움직인다 — DB 규칙 ①).
export function reportNoteInfo(note, {meetings, notes}) {
  if (note?.record_kind === 'report') {
    const m = meetings.get(String(note.record_ref || '').toLowerCase()) || null;
    return {group: groupOfMeeting(m), at: timeOf(m?.meeting_at || note.occurred_at), rounds: 1, meeting: m, series: false};
  }
  const kids = notes.filter(n => n?.record_kind === 'report' && String(n.parent_note_id || '').toLowerCase() === String(note.id).toLowerCase());
  let last = null, lastAt = -1;
  for (const k of kids) {
    const m = meetings.get(String(k.record_ref || '').toLowerCase()) || null, at = timeOf(m?.meeting_at || k.occurred_at);
    if (at > lastAt) { last = m; lastAt = at; }
  }
  return {group: groupOfMeeting(last), at: lastAt < 0 ? timeOf(note.occurred_at) : lastAt, rounds: kids.length, meeting: last, series: true,
    meetingIds: kids.map(k => String(k.record_ref || '').toLowerCase()).filter(Boolean)};
}

// 태그(두 종류에 걸칠 때 주 종류 밖 나머지) 글자: '교섭·협의 · 국회·정책'. 없으면 ''.
export function reportAlsoText(m) {
  const also = Array.isArray(m?.report_group_also) ? m.report_group_also.filter(id => isReportGroup(id) && id !== m.report_group) : [];
  return also.map(reportGroupLabel).join(' · ');
}

// 한 폴더 줄(note-tree.mjs treeRows root = 그 폴더)을 종류 묶음으로 다시 세운다.
// - 하위 폴더 줄(과 그 안)·보통 노트(사람이 만든 노트)는 지금 자리·차례 그대로 맨 위.
// - 그 폴더 바로 아래 사업 보고 노트(와 펼친 하위 노트 줄)를 종류 차례로 묶고, 묶음마다 머리 줄 {type:'rgroup'} 하나. 빈 묶음은 그리지 않는다.
// - 묶음 안은 최신(회의 일시) 위. 닫힌 묶음(closed: Set of 종류 id)은 머리 줄만.
// 사업 보고 노트가 하나도 없으면 줄을 그대로 돌려준다(보통 폴더).
export function groupReportRows(rows, {root, notes, meetings, closed = new Set()}) {
  const blocks = [];
  for (const r of rows) {
    const top = r.type === 'note' ? r.depth === 0 && r.parent === root && !r.parentNote : r.depth === 0;
    if (top || !blocks.length) blocks.push([r]); else blocks.at(-1).push(r);
  }
  const head = [], byGroup = new Map(REPORT_GROUP_IDS.map(id => [id, []]));
  for (const block of blocks) {
    const first = block[0];
    if (first.type === 'note' && first.depth === 0 && first.parent === root && isReportRecord(first.note)) {
      const info = reportNoteInfo(first.note, {meetings, notes});
      byGroup.get(info.group).push({block, info});
    } else head.push(...block);
  }
  const groups = REPORT_GROUP_IDS.filter(id => byGroup.get(id).length);
  if (!groups.length) return rows;
  const out = [...head];
  for (const id of groups) {
    const list = byGroup.get(id).sort((a, b) => b.info.at - a.info.at || String(a.block[0].id).localeCompare(String(b.block[0].id)));
    const rounds = list.reduce((n, x) => n + x.info.rounds, 0), series = list.filter(x => x.info.series).length;
    const open = !closed.has(id);
    out.push({type: 'rgroup', id: `${root}:${id}`, group: id, label: reportGroupLabel(id), count: rounds, series, open, depth: 0, indent: 0, parent: root});
    if (open) for (const x of list) out.push(...x.block.map((r, i) => (i ? r : {...r, rgroup: id, rinfo: x.info})));
  }
  return out;
}

// 묶음 머리 개수 글자: 정기 회의는 '3묶음 · 41', 그 밖은 '23'.
export const reportGroupCountText = r => (r.group === 'regular' && r.series ? `${r.series}묶음 · ${r.count}` : String(r.count));

// ⋯ [종류 바꾸기] 아래 작은 글: 기계가 정한 값이면 그 까닭, 사람 값이면 ''.
export function reportGroupWhy(m) {
  if (!m) return '';
  if (m.report_group_by === 'series') return '자동: 같은 회의 이름 2회 이상';
  if (m.report_group_by === 'word') return '자동: 제목 낱말';
  if (m.report_group_by === 'ai') return m.report_group_why ? `AI: ${m.report_group_why}` : 'AI가 정함';
  if (m.report_group_by === 'none') return '자동으로 못 정함';
  if (!m.report_group_by) return '아직 정하는 중';
  return '';
}
