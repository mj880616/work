// NTK1(요청 #4081, docs/design/report-kind-group.md 2·4절): 사업 보고 종류 읽기·바꾸기. 기존 owner-RLS REST 길(rt.api)만 쓴다(새 권한 없음).
// 종류는 DB가 저장할 때 저절로 정한다(migration 20261211070000). 화면이 쓰는 것은 사람이 [종류 바꾸기]로 고른 값(report_group_by = 'user')과
// [자동으로 되돌리기](둘 다 null — DB가 규칙으로 다시 정함)뿐이다. 기기 저장 없음.
import { isReportGroup } from './report-group-model.mjs';

const ws = rt => { const id = rt.context.read()?.workspace?.id; if (!id) throw new Error('작업공간을 확인하지 못했어요.'); return encodeURIComponent(id); };
const FIELDS = 'id,meeting_at,report_group,report_group_by,report_group_why,report_group_also';
const PAGE = 1000;
// 칸이 아직 없으면(DB 적용 전, 400·42703) 빈 표 — 노트 목록은 지금처럼 묶음 없이 보인다. 그 밖의 실패도 목록을 막지 않는다.
export async function readReportGroups(rt = window.KPTURuntime) {
  const out = new Map();
  try {
    for (let from = 0; from < 20 * PAGE; from += PAGE) {
      const rows = await rt.api(`/rest/v1/app_meetings?workspace_id=eq.${ws(rt)}&deleted_at=is.null&select=${FIELDS}&order=id.asc&offset=${from}&limit=${PAGE}`);
      if (!Array.isArray(rows)) break;
      for (const r of rows) if (r?.id) out.set(String(r.id).toLowerCase(), r);
      if (rows.length < PAGE) break;
    }
    return {ready: true, meetings: out};
  } catch {
    return {ready: false, meetings: out};
  }
}

// 보고 여러 개(묶음 노트면 그 회차 모두)의 종류를 사람 값으로. group = null이면 [자동으로 되돌리기].
export async function setReportGroup(ids, group, rt = window.KPTURuntime) {
  const list = [...new Set((Array.isArray(ids) ? ids : [ids]).map(id => String(id || '').toLowerCase()).filter(id => /^[0-9a-f-]{36}$/.test(id)))];
  if (!list.length || list.length > 500) throw new Error('보고를 확인하지 못했어요.');
  if (group !== null && !isReportGroup(group)) throw new Error('종류를 확인하지 못했어요.');
  const body = group === null ? {report_group: null, report_group_by: null} : {report_group: group, report_group_by: 'user'};
  const rows = await rt.api(`/rest/v1/app_meetings?workspace_id=eq.${ws(rt)}&id=in.(${list.join(',')})&select=${FIELDS}`, {method: 'PATCH', prefer: 'return=representation', body, singleFlight: false});
  if (!Array.isArray(rows) || rows.length !== list.length) throw new Error('종류를 저장하지 못했어요.');
  return rows;
}
