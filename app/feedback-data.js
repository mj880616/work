// 공용 의견 칸의 서버 읽기·쓰기(설계 11-2절): 새 표 없이 ①이 만든 app_ai_feedback 하나(owner RLS, 사용자 로그인 토큰). 기기 저장 없음.
// 쓰기 권한은 ①이 정한 그대로 — 넣기(workspace_id·place·kind·parent_id·body·target_key·rating), 고치기(body·active·updated_at), 지우기. applied는 서버만 쓴다.
import {cleanNotes} from './feedback-panel-model.mjs';

const q = encodeURIComponent;
const COLS = 'id,place,kind,parent_id,body,active,applied,created_at';
const rt = () => window.KPTURuntime;
const workspaceOf = () => rt()?.context?.read?.()?.workspace?.id || '';

// 그 곳의 의견(답글 포함) → 줄 목록. 못 읽으면 던진다(화면이 '읽지 못했어요'를 보인다).
export async function loadNotes(place) {
  const w = workspaceOf();
  if (!w) throw new Error('no_workspace');
  const got = await rt().api(`/rest/v1/app_ai_feedback?workspace_id=eq.${q(w)}&place=eq.${q(place)}&kind=eq.note&select=${COLS}&order=created_at.desc&limit=200`, {singleFlight: false});
  if (!Array.isArray(got)) throw new Error('bad_rows');
  return cleanNotes(got);
}
export async function addNote(place, body, parentId = null) {
  const w = workspaceOf();
  if (!w) throw new Error('no_workspace');
  const row = {workspace_id: w, place, kind: 'note', body};
  if (parentId) row.parent_id = parentId;
  const got = await rt().api(`/rest/v1/app_ai_feedback?select=${COLS}`, {method: 'POST', body: row, prefer: 'return=representation', singleFlight: false});
  const made = cleanNotes(Array.isArray(got) ? got : [])[0];
  if (!made) throw new Error('save');
  return made;
}
export async function setNoteActive(id, active) {
  const w = workspaceOf();
  const got = await rt().api(`/rest/v1/app_ai_feedback?workspace_id=eq.${q(w)}&id=eq.${q(id)}&select=${COLS}`, {method: 'PATCH', body: {active, updated_at: new Date().toISOString()}, prefer: 'return=representation', singleFlight: false});
  const row = cleanNotes(Array.isArray(got) ? got : [])[0];
  if (!row) throw new Error('save');
  return row;
}
// 의견을 지우면 그 아래 답글도 함께 지워진다(표의 on delete cascade).
export async function deleteNote(id) {
  const w = workspaceOf();
  await rt().api(`/rest/v1/app_ai_feedback?workspace_id=eq.${q(w)}&id=eq.${q(id)}`, {method: 'DELETE', singleFlight: false});
}
