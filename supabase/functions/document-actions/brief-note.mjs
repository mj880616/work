// SUMMARY-자료요약노트 ④(설계 docs/design/summary-as-note.md 5-2절): AI 요약 결과를 노트로 쓴다. 입출력은 deps로만 받는다(Node 시험 가능).
// - 노트는 **로그인 토큰 REST(userDb, 소유자 RLS)** 로만 읽고 쓴다. 서버 키(service_role)로 app_notes를 쓰지 않는다. 새 권한·새 길 없음.
// - 작업공간은 서버가 로그인 토큰으로 읽은 자료 행의 값(doc.workspace_id)만 쓴다. 화면이 보낸 작업공간·노트 값은 받지 않는다.
// - 글은 검증을 마친 v3에서 서버가 만든다(brief-room.mjs briefNoteText: 마크다운 이스케이프, 링크·이미지·HTML 없음).
// - metadata.summary는 고정 모양 {by:'ai', doc, name, sig}로만 쓴다. ai_export_allowed·가족 표시 같은 AI 재료 설정은 건드리지 않는다
//   (새 노트는 일반 노트와 같은 기본값, 덮어쓰는 노트는 그 노트의 현재 설정 그대로).
// - 다시 만들기: 안 고친 AI 글(sig 같음)은 그 노트를 새 글로 바꾼다. 고친 AI 글은 사용자가 [덮어쓰기]를 골랐을 때만(redo='overwrite'), 아니면 새 노트.
//   사용자가 직접 쓴 노트(by!='ai')와 표시 없는 노트는 어떤 경우에도 덮지 않는다. 덮어쓰기는 읽은 판(updated_at)일 때만 — 그사이 바뀌었으면 새 노트로 만든다.
// - 글 내용·AI 답은 로그에 남기지 않는다(고정 코드만).
import { SUMMARY_FOLDER_NAME, SUMMARY_NOTE_TITLE_MAX, briefNoteText, noteSig, summaryNameCopy, summaryNoteTitle } from '../_shared/brief-room.mjs';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const plain = v => !!v && typeof v === 'object' && !Array.isArray(v);
const enc = encodeURIComponent;
export const REDO_MODES = Object.freeze(['new', 'overwrite']);
export const cleanRedo = v => (REDO_MODES.includes(v) ? v : null);

/** '자료 요약' 폴더(맨 위, 이름 같은 것 중 순서·만든 날이 앞선 하나). 없으면 만든다. 폴더 표를 못 읽으면 null(노트는 폴더 없이 만든다). */
export async function ensureSummaryFolder(userDb, workspaceId, log = () => {}) {
  let rows;
  try { rows = await userDb(`app_note_folders?workspace_id=eq.${enc(workspaceId)}&select=id,parent_id,name,sort_order,created_at&limit=2000`); }
  catch { log('brief_note_folder_unreadable'); return null; }
  if (!Array.isArray(rows)) return null;
  const tops = rows.filter(f => plain(f) && typeof f.id === 'string' && UUID.test(f.id) && !f.parent_id);
  const have = tops.filter(f => String(f.name || '').trim() === SUMMARY_FOLDER_NAME)
    .sort((a, b) => (Number(a.sort_order) || 0) - (Number(b.sort_order) || 0) || String(a.created_at || '').localeCompare(String(b.created_at || '')) || String(a.id).localeCompare(String(b.id)))[0];
  if (have) return { id: have.id.toLowerCase(), name: SUMMARY_FOLDER_NAME };
  try {
    const order = tops.length ? Math.min(...tops.map(f => Number(f.sort_order) || 0)) - 1 : 0;
    const made = await userDb('app_note_folders?select=id', { method: 'POST', prefer: 'return=representation', body: { workspace_id: workspaceId, parent_id: null, name: SUMMARY_FOLDER_NAME, sort_order: order } });
    const id = Array.isArray(made) ? made[0]?.id : null;
    return typeof id === 'string' && UUID.test(id) ? { id: id.toLowerCase(), name: SUMMARY_FOLDER_NAME } : null;
  } catch { log('brief_note_folder_failed'); return null; }
}

/**
 * @param {{userDb: Function, doc: {id: string, workspace_id: string, title?: string, file_name?: string}, brief: object, redo?: string|null, now?: () => number, log?: (code: string) => void}} a
 * @returns {Promise<{id: string, mode: 'created'|'replaced'}>} 실패하면 던진다(부르는 쪽이 작업을 note_failed로 끝낸다).
 */
export async function writeSummaryNote({ userDb, doc, brief, redo = null, now = Date.now, log = () => {} }) {
  const ws = String(doc?.workspace_id ?? '').toLowerCase(), docId = String(doc?.id ?? '').toLowerCase();
  if (!UUID.test(ws) || !UUID.test(docId)) throw new Error('summary_note_bad_doc');
  const raw_text = briefNoteText(brief);
  if (!raw_text) throw new Error('summary_note_empty');
  const name = summaryNameCopy(doc.title || doc.file_name || '');
  const summary = { by: 'ai', doc: docId, ...(name ? { name } : {}), sig: noteSig(raw_text) };

  // 이 자료를 원문으로 가진 노트 중 AI가 만든 것(가장 최근에 고친 것). 휴지통에 간 노트는 서버가 숨긴다.
  const rows = await userDb(`app_notes?workspace_id=eq.${enc(ws)}&kind=eq.note&metadata->summary->>doc=eq.${enc(docId)}&select=id,raw_text,metadata,updated_at&order=updated_at.desc&limit=50`);
  const mine = (Array.isArray(rows) ? rows : []).find(n => plain(n?.metadata) && plain(n.metadata.summary) && n.metadata.summary.by === 'ai' && typeof n.id === 'string' && UUID.test(n.id));
  if (mine) {
    const untouched = typeof mine.metadata.summary.sig === 'string' && mine.metadata.summary.sig === noteSig(mine.raw_text);
    if ((untouched || cleanRedo(redo) === 'overwrite') && typeof mine.updated_at === 'string') {
      const stamp = new Date(now()).toISOString();
      // 편집기가 저장한 서식 칸(doc)은 비워 새 글이 보이게 한다. 폴더·고정 같은 다른 metadata 키는 그대로, 마크다운으로 보이게 표시한다.
      const kept = await userDb(`app_notes?id=eq.${enc(mine.id)}&workspace_id=eq.${enc(ws)}&kind=eq.note&updated_at=eq.${enc(mine.updated_at)}&select=id`, {
        method: 'PATCH', prefer: 'return=representation',
        body: { raw_text, doc: null, metadata: { ...mine.metadata, markdown: true, summary }, updated_at: stamp },
      });
      if (Array.isArray(kept) && kept.length === 1) return { id: mine.id, mode: 'replaced' };
      log('brief_note_changed_meanwhile'); // 그사이 고쳐졌다 → 덮지 않고 새 노트
    }
  }
  const folder = await ensureSummaryFolder(userDb, ws, log);
  const made = await userDb('app_notes?select=id', {
    method: 'POST', prefer: 'return=representation',
    body: { workspace_id: ws, kind: 'note', title: summaryNoteTitle(name).slice(0, SUMMARY_NOTE_TITLE_MAX), raw_text,
      metadata: { markdown: true, ...(folder ? { folder_id: folder.id, folder: folder.name } : {}), summary } },
  });
  const id = Array.isArray(made) ? made[0]?.id : null;
  if (typeof id !== 'string' || !UUID.test(id)) throw new Error('summary_note_not_saved');
  return { id: id.toLowerCase(), mode: 'created' };
}
