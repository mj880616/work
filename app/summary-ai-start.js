// SUMMARY-자료요약노트 ④: 자료 ⋯ [요약 ›] › [받기] — 서버(document-actions brief-start)가 AI 요약을 노트 '자료 요약' 폴더에 직접 쓴다.
// 이 화면은 (1) 고친 AI 요약이 있으면 먼저 묻고(취소가 기본) (2) 작업을 시작하고 (3) 만드는 중 n건 글·끝났다/못 했다 알림만 맡는다.
// 노트도 서버가 쓴다: 작업공간·소유자는 서버가 로그인으로 확인하고 화면이 보낸 값은 document_id와 다시 만들기 방식('new'|'overwrite')뿐이다.
// 진행·실패는 작업 표(app_document_briefs)를 소유자 RLS로 읽기만(4초마다, 만드는 게 있을 때만). 기기 저장 없음.
import { askActions, notify } from './small-notice.js';
import { BRIEF_POLL_MS, BRIEF_SELECT, countMaking, errorLine, isStalled, makingLine, startError } from './brief-room-model.mjs';
import { REDO_ASK, SUMMARY_STARTED, needsRedoAsk, redoFromChoice, summaryDone } from './summary-note-model.mjs';

const ACTIONS = '/functions/v1/document-actions';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const wsOf = rt => { const id = rt.context.read()?.workspace?.id; if (!id) throw new Error('작업공간을 확인하지 못했어요.'); return encodeURIComponent(id); };
const state = { timer: null, active: new Map(), names: new Map(), asked: new Set(), text: '', rt: null, busy: false };

// 이 자료의 AI 요약 노트들(소유자 RLS 읽기, 휴지통에 간 노트는 서버가 숨김).
async function readAiNotes(docId, rt) {
  const rows = await rt.api(`/rest/v1/app_notes?workspace_id=eq.${wsOf(rt)}&kind=eq.note&metadata->summary->>doc=eq.${encodeURIComponent(docId)}&select=id,raw_text,metadata,updated_at&order=updated_at.desc&limit=50`, { singleFlight: false });
  return Array.isArray(rows) ? rows : [];
}

// '만드는 중 n건' 한 줄은 노트 화면의 [자료 요약] 폴더 안 맨 위에만 그린다(그리는 곳은 basket-notes.js). 여기서는 글만 알린다(없으면 빈 글).
function draw() {
  const text = makingLine(countMaking([...state.active.values()]));
  state.text = text;
  window.dispatchEvent(new CustomEvent('kptu:summary-making', { detail: { text } }));
}

async function tick() {
  const rt = state.rt; if (!rt) return;
  let rows;
  try { rows = await rt.api(`/rest/v1/app_document_briefs?workspace_id=eq.${wsOf(rt)}&status=in.(queued,running)&select=${BRIEF_SELECT}&limit=50`, { singleFlight: false }); }
  catch { schedule(); return; }
  const now = new Map((Array.isArray(rows) ? rows : []).filter(r => r && typeof r.id === 'string').map(r => [r.id, r]));
  const gone = [...state.active.keys()].filter(id => !now.has(id));
  if (gone.length) {
    try {
      const ids = gone.filter(id => UUID.test(id)).join(',');
      const ended = await rt.api(`/rest/v1/app_document_briefs?id=in.(${ids})&select=id,document_id,status,error_code`, { singleFlight: false });
      let made = false;
      for (const r of Array.isArray(ended) ? ended : []) {
        const name = state.names.get(r.document_id) || '';
        if (r.status === 'done') { made = true; notify(summaryDone(name), { record: false }); }
        else if (r.status === 'failed') notify(`${name ? `${name} — ` : ''}${errorLine(r.error_code)}`, { error: true, record: false });
      }
      // 노트 목록이 열려 있으면 새 노트가 보이게(휴지통에서 되돌릴 때 쓰는 같은 새로고침 신호).
      if (made) window.dispatchEvent(new CustomEvent('kptu:basket-notes-restored'));
    } catch { /* 알림만 못 띄움 — 노트는 이미 생겼거나 다음 열 때 보인다 */ }
  }
  // 서버가 멈춘 작업(시간 다 씀·잇기 실패)은 화면이 한 번씩 이어 달라고 한다.
  for (const b of now.values()) {
    if (isStalled(b, Date.now()) && !state.asked.has(b.id + b.updated_at)) {
      state.asked.add(b.id + b.updated_at);
      void rt.api(ACTIONS, { method: 'POST', body: { action: 'brief-step', brief_id: b.id }, refreshSession: false, singleFlight: false }).catch(() => {});
    }
  }
  state.active = now; draw(); schedule();
}
function schedule() {
  clearTimeout(state.timer); state.timer = null;
  if (!state.active.size) return;
  state.timer = setTimeout(() => void tick(), BRIEF_POLL_MS);
}

// 화면을 열 때: 만드는 중인 작업이 있으면 줄을 보이고 지켜본다(이미 지켜보는 중이면 그대로).
// 돌려주는 약속은 첫 확인이 끝났을 때 이행된다 — 노트 화면은 이걸 목록 그리기 전에 기다려 줄 자리를 첫 그림에 넣는다(밀림 없음).
let firstCheck = null;
export function resumeSummaryJobs(rt = window.KPTURuntime) {
  try { state.rt = rt; wsOf(rt); } catch { return Promise.resolve(); }
  if (state.timer) { draw(); return Promise.resolve(); }
  if (firstCheck) return firstCheck;
  state.busy = true;
  firstCheck = tick().catch(() => {}).finally(() => { state.busy = false; firstCheck = null; });
  return firstCheck;
}

// 자료 ⋯ [요약 ›] › [받기]. doc = {id, name}. 돌려주는 값: 'started' | 'cancelled' | 'failed'.
export async function startAiSummary(doc, anchor = null, rt = window.KPTURuntime) {
  const docId = typeof doc?.id === 'string' && UUID.test(doc.id) ? doc.id.toLowerCase() : '';
  if (!docId) { notify('자료를 확인하지 못했어요.', { error: true, record: false }); return 'failed'; }
  let redo = null;
  try {
    // 고친 AI 요약이 있으면 먼저 묻는다. 직접 쓴 요약은 어떤 경우도 덮이지 않으니 묻지 않는다(서버도 지킨다).
    if (needsRedoAsk(await readAiNotes(docId, rt), docId)) {
      const pick = await askActions(anchor?.isConnected ? anchor : null, { text: REDO_ASK.text, note: REDO_ASK.note, actions: REDO_ASK.actions.map(a => ({ ...a })) });
      redo = redoFromChoice(pick);
      if (!redo) return 'cancelled';
    }
  } catch { /* 노트를 못 읽으면 묻지 않고 간다 — 서버는 고친 글을 [덮어쓰기]를 고르지 않는 한 덮지 않는다 */ }
  try {
    const data = await rt.api(ACTIONS, { method: 'POST', body: { action: 'brief-start', document_id: docId, ...(redo ? { redo } : {}) }, refreshSession: false, singleFlight: false, timeoutMs: 30000 });
    state.rt = rt; state.names.set(docId, String(doc.name || '').trim());
    if (data?.brief?.id) state.active.set(data.brief.id, data.brief);
    notify(SUMMARY_STARTED, { record: false });
    draw(); schedule();
    return 'started';
  } catch (e) {
    notify(startError(e?.status === 429 ? 'ai_monthly_cap' : e?.status === 404 ? 'not_found' : ''), { error: true, record: false });
    return 'failed';
  }
}
