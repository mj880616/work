// V93-PF1(요청 3880): [조직·사업] 세 탭(조직 관리·사업 관리·주간 보고) 속도를 재고 지키는 흉내 서버 자료.
// 실제 계정의 자료 양을 흉내 낸 합성 자료(가짜 이름: 가상조직·가상사업·가상회의)만 쓴다. 실제 이름·업무 내용은 없다.
// 요청의 select 칸 목록을 읽어 그 칸만 만들어 돌려준다(필요 없는 큰 칸을 목록용으로 받으면 응답 크기에 그대로 드러난다).
// 쓰는 곳: scripts/perf/org-biz-tabs.spec.mjs(측정), tests/app-e2e/org-biz-tabs-speed.spec.mjs(요청 수·차례 길이 상한 시험).
const SB = 'https://xmlkxfjeagycwttklxjw.supabase.co';

/** 표마다 줄 수(실제 쓰는 양 흉내: 조직 수십·사업 수십·보고 수백). */
export const VOLUME = Object.freeze({
  app_suborganizations: 40,
  app_suborganization_assignees: 40,
  app_suborganization_updates: 480,
  app_spaces: 45,
  app_meetings: 320,
  app_documents: 220,
  app_record_links: 360,
  app_notes: 240,
  app_project_progress_updates: 160,
  app_project_milestones: 60,
  app_org_key_people: 60,
  app_suborganization_dispute_stages: 40,
});
const LONG = '가상 기록 본문입니다. 오늘 있었던 일과 다음 할 일을 적었습니다. '.repeat(8); // 약 300자
const VERY_LONG = '가상 회의 녹취 본문 한 줄입니다. 발언과 정리가 이어집니다. '.repeat(90); // 약 3,000자

// 기준 시각(openHome 기본 2026-10-06 10:00 KST)에서 i번째 줄은 i % 70일 앞 — 이번 주·지난 몇 주에 자료가 몰린다.
const BASE = Date.UTC(2026, 9, 6, 1, 0, 0);
const at = i => new Date(BASE - (i % 70) * 86400000 - (i % 9) * 3600000).toISOString();
const day = i => at(i).slice(0, 10);
const ref = (table, n) => i => `${table}-${i % n}`;
const orgId = ref('app_suborganizations', VOLUME.app_suborganizations);
const spaceId = ref('app_spaces', VOLUME.app_spaces);
const meetingId = ref('app_meetings', VOLUME.app_meetings);

function value(table, i, col) {
  const named = {
    app_suborganizations: `가상조직${i}`, app_spaces: `가상사업${i}`, app_org_key_people: `가상인물${i}`,
  }[table];
  switch (col) {
    case 'id': return `${table}-${i}`;
    case 'workspace_id': return 'w';
    case 'user_id': case 'owner_id': case 'assigned_by': case 'created_by': case 'author_id': return 'home-test';
    case 'organization_id': return table === 'app_suborganizations' ? null : orgId(i);
    case 'project_id': return table === 'app_spaces' ? null : (table === 'app_record_links' && i % 2 ? null : spaceId(i));
    case 'meeting_id': case 'source_meeting_id': return table === 'app_record_links' && i % 3 !== 0 ? null : meetingId(i);
    case 'note_id': return table === 'app_record_links' && i % 3 === 0 ? null : `app_notes-${i % VOLUME.app_notes}`;
    case 'google_task_id': return null;
    case 'parent_id': return table === 'app_spaces' && i >= 15 ? `app_spaces-${i % 15}` : (table === 'app_suborganizations' && i >= 30 ? `app_suborganizations-${i % 10}` : null);
    case 'stage_id': return 'stage-1';
    case 'stage_name': return '가상단계';
    case 'name': return named ?? `가상 이름 ${i}`;
    case 'title': return `가상 제목 ${i}`;
    case 'series_name': return `가상회의${i % 30}`;
    case 'round_no': return Math.floor(i / 30) + 1;
    case 'match_names': return [];
    case 'raw_text': case 'detail_text': case 'summary': case 'draft_text': case 'decisions': case 'body_text': case 'content': return LONG;
    case 'transcript_text': case 'text_content': case 'extracted_text': return VERY_LONG;
    case 'active': return true;
    case 'status': return table === 'app_record_links' ? 'confirmed' : 'active';
    case 'activity_kind': return ['회의', '협의', '기획', '행사'][i % 4];
    case 'category': return '회의자료';
    case 'mime_type': return 'application/pdf';
    case 'file_name': return `가상자료${i}.pdf`;
    case 'source': return 'upload';
    case 'sort_order': return i;
    case 'color': case 'archived_at': case 'deleted_at': case 'end_date': case 'ended_at': case 'completed_at': return null;
    case 'kind': return 'meeting';
    default:
      if (/_at$/.test(col) || col === 'occurred_at') return at(i);
      if (/(_on|_date|_day)$/.test(col) || col === 'day' || col === 'start_at') return day(i);
      if (/^is_|_allowed$/.test(col)) return false;
      if (/_count$/.test(col)) return 0;
      return null;
  }
}

// select 글자 'a,b,c:other!inner(x,y)'를 칸 목록으로(괄호 안은 묶인 표).
function parseSelect(text) {
  const out = []; let depth = 0, cur = '';
  for (const ch of text) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) { out.push(cur.trim()); cur = ''; } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out.map(part => {
    const m = part.match(/^(?:([\w]+):)?([\w]+)(?:![\w]+)?\((.*)\)$/s);
    if (m) return { alias: m[1] || m[2], table: m[2], cols: parseSelect(m[3]) };
    const [colExpr] = part.split('::');
    const alias = colExpr.includes(':') ? colExpr.split(':')[0] : colExpr;
    const col = colExpr.includes(':') ? colExpr.split(':')[1] : colExpr;
    return { alias, col: col.split('->')[0] };
  });
}
function rowOf(table, i, fields) {
  const row = {};
  for (const f of fields) {
    if (f.table) row[f.alias] = rowOf(f.table, i, f.cols);
    else if (f.col === '*') for (const c of ['id', 'workspace_id', 'name', 'parent_id', 'status', 'active', 'sort_order', 'color', 'created_at', 'updated_at', 'archived_at', 'owner_id']) row[c] = value(table, i, c);
    else row[f.alias] = value(table, i, f.col);
  }
  return row;
}
// PostgREST 거르기 중 화면이 쓰는 것만(eq·in·is·not.is·gte·lte·gt·lt). 모르는 거르기는 통과.
function keep(table, i, params) {
  for (const [key, raw] of params) {
    if (['select', 'order', 'limit', 'offset', 'on_conflict', 'columns'].includes(key) || key.includes('.')) continue;
    if (key === 'or' || key === 'and') continue;
    const v = value(table, i, key);
    const m = raw.match(/^(not\.)?(eq|in|is|gte|lte|gt|lt|neq)\.(.*)$/s);
    if (!m) continue;
    const [, neg, op, arg] = m;
    let ok = true;
    if (op === 'eq') ok = String(v) === arg;
    else if (op === 'neq') ok = String(v) !== arg;
    else if (op === 'in') ok = arg.replace(/^\(|\)$/g, '').split(',').map(s => s.replace(/^"|"$/g, '')).includes(String(v));
    else if (op === 'is') ok = arg === 'null' ? v == null : String(v) === arg;
    else if (v == null) ok = false;
    else if (op === 'gte') ok = String(v) >= arg;
    else if (op === 'lte') ok = String(v) <= arg;
    else if (op === 'gt') ok = String(v) > arg;
    else if (op === 'lt') ok = String(v) < arg;
    if (neg) ok = !ok;
    if (!ok) return false;
  }
  return true;
}

/**
 * 흉내 서버를 붙인다(openHome의 beforeLoad 안에서 부른다 — 여기 길이 먼저 답한다).
 * latency: 자료 요청 한 번의 서버 왕복(ms), fnLatency: Edge 함수 한 번(ms). 모든 Supabase 요청에 같은 왕복을 얹는다(차례로 이어진 요청이 시간에 그대로 드러남).
 * 돌려주는 log: 요청마다 {path, select, start, end, bytes}.
 */
export async function installOrgBizServer(page, { latency = 120, fnLatency = 400, volume = VOLUME } = {}) {
  const log = [];
  const clock = () => performance.now();
  await page.route(SB + '/**', async route => {
    const req = route.request(), u = new URL(req.url()), path = u.pathname;
    const entry = { path: path.replace('/rest/v1/', '').replace('/functions/v1/', 'fn:'), method: req.method(), select: u.searchParams.get('select') || '', action: u.searchParams.get('action') || '', start: clock(), end: 0, bytes: 0 };
    if (!path.startsWith('/auth/')) log.push(entry);
    const wait = path.startsWith('/auth/') ? 0 : path.startsWith('/functions/') ? fnLatency : latency;
    if (wait) await new Promise(r => setTimeout(r, wait));
    const table = path.startsWith('/rest/v1/') ? path.slice('/rest/v1/'.length) : '';
    const n = volume[table];
    // 주간 보고 바탕 자료(분류 주간보고)는 openHome 기본 답을 그대로 쓴다.
    const weeklyBase = table === 'app_documents' && /주간보고/.test(decodeURIComponent(u.searchParams.get('category') ?? ''));
    if (req.method() === 'GET' && n && !weeklyBase) {
      const fields = parseSelect(u.searchParams.get('select') || '*');
      const params = [...u.searchParams.entries()];
      let rows = [];
      for (let i = 0; i < n; i++) if (keep(table, i, params)) rows.push(rowOf(table, i, fields));
      // 쪽 나눠 읽기: offset·limit(또는 Range 머리)를 지킨다.
      const range = (req.headers()['range'] || '').match(/^(\d+)-(\d+)$/);
      const offset = range ? Number(range[1]) : Number(u.searchParams.get('offset') || 0);
      const limit = range ? Number(range[2]) - Number(range[1]) + 1 : Number(u.searchParams.get('limit') || 0);
      rows = rows.slice(offset, limit ? offset + limit : undefined);
      const accept = req.headers()['accept'] || '';
      const body = JSON.stringify(accept.includes('vnd.pgrst.object') ? rows[0] ?? null : rows);
      entry.bytes = body.length; entry.end = clock();
      return route.fulfill({ status: 200, contentType: 'application/json', body });
    }
    entry.end = clock();
    return route.fallback();
  });
  return log;
}

/** 요청 줄에서 차례 길이(앞 요청이 끝난 뒤에야 시작한 요청이 몇 단계 이어지는지 — 가장 긴 사슬). */
export function chainDepth(entries) {
  const done = entries.filter(e => e.end).sort((a, b) => a.start - b.start);
  const depth = new Map();
  let max = 0;
  for (const e of done) {
    let d = 1;
    for (const q of done) if (q !== e && q.end <= e.start + 1) d = Math.max(d, (depth.get(q) || 0) + 1);
    depth.set(e, d); max = Math.max(max, d);
  }
  return max;
}
