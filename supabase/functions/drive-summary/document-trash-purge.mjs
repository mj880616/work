// TRASH-자료실자료 ④(요청 #3636, 설계 docs/design/library-document-trash.md 5절 ④): 휴지통에 든 지 30일이 지난 업무 자료를 하루 한 번 영구 삭제한다.
// 다른 종류는 SQL 예약(private.app_trash_auto_purge)이 하지만, 자료는 Drive 원본을 Drive 휴지통으로 보내야 해서 서버 함수가 한다.
// 지우는 길은 사람이 [영구 삭제]를 누를 때와 같은 공용 _shared/document-purge.ts(주입: purge) — 원본 판정·다른 곳에서 쓰는 파일 보호·다시 확인이 모두 같다.
// 규칙:
// - 대상: deleted_at이 30일보다 오래된 자료만. 지우기 직전에도 그 시각을 다시 본다(되살렸거나 되살렸다 다시 지운 자료는 남는다).
// - 작업공간마다 그 작업공간의 주인(정확히 한 사람)과 그 작업공간의 Drive 연결로만 한다. 주인을 못 정하면 건너뛴다.
// - Drive 연결이 끊긴 작업공간은 파일이 달린 자료를 남겨 두고(다음 날 다시) 다른 작업공간으로 간다. 파일 없는 자료는 그대로 지운다.
// - 하룻밤 최대 maxPerRun개·budgetMs. 작업공간을 돌아가며 하나씩 집어, 막힌 작업공간이 다른 사람 차례를 막지 않게 한다.
// - 답·기록에는 개수만(작업공간·자료 id·제목·파일 이름 없음 — 남의 기록 안 보기).
export const DOCUMENT_TRASH_PURGE = Object.freeze({ days: 30, maxPerRun: 200, pageSize: 1000, maxPages: 10, budgetMs: 100000, parallel: 4 });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export class DocumentTrashPurgeError extends Error {
  constructor(code, status = 502) { super(code); this.status = status; }
}

// db: {get(path) → 행 배열}. purge({userId, workspaceId, documentId, trashedBefore}) → {drive_result, drive_preserved} 또는 예외(code·driveAuth).
export async function runDocumentTrashPurge({ db, purge, dryRun = false, now = () => new Date(), clock = () => Date.now(), limits = DOCUMENT_TRASH_PURGE }) {
  const started = clock(), cut = new Date(now().getTime() - limits.days * 86400000).toISOString();
  const queues = new Map(); // 작업공간 → 그 작업공간의 자료(오래된 것부터)
  let due = 0;
  for (let page = 0; page < limits.maxPages; page++) {
    const rows = await db.get(`app_documents?deleted_at=lt.${encodeURIComponent(cut)}&select=id,workspace_id,file_id&order=deleted_at.asc,id.asc&limit=${limits.pageSize}&offset=${page * limits.pageSize}`);
    if (!Array.isArray(rows)) throw new DocumentTrashPurgeError('DB_READ_FAILED');
    for (const r of rows) {
      if (!UUID.test(String(r?.id)) || !UUID.test(String(r?.workspace_id))) continue;
      due++;
      (queues.get(r.workspace_id) || queues.set(r.workspace_id, []).get(r.workspace_id)).push({ id: r.id, file: r.file_id != null });
    }
    if (rows.length < limits.pageSize) break;
  }
  const out = { dry_run: dryRun, due, workspaces: queues.size, purged: 0, drive_trashed: 0, drive_kept: 0, changed: 0, no_owner: 0, drive_unavailable: 0, failed: 0, deferred: 0 };
  if (dryRun) return out;

  const spaces = [];
  for (const [workspaceId, docs] of queues) {
    const owners = await db.get(`app_workspace_members?workspace_id=eq.${workspaceId}&role=eq.owner&select=user_id&limit=2`);
    if (!Array.isArray(owners)) throw new DocumentTrashPurgeError('DB_READ_FAILED');
    if (owners.length !== 1 || typeof owners[0]?.user_id !== 'string' || !owners[0].user_id) { out.no_owner += docs.length; continue; }
    spaces.push({ workspaceId, userId: owners[0].user_id, docs, driveDown: false });
  }
  let handled = 0, turn = 0;
  const left = () => spaces.reduce((n, s) => n + s.docs.length, 0);
  const take = () => {
    for (let tried = 0; tried < spaces.length; tried++) {
      const s = spaces[turn++ % spaces.length];
      while (s.docs.length) {
        const doc = s.docs.shift();
        if (doc.file && s.driveDown) { out.drive_unavailable++; continue; }
        return { s, doc };
      }
    }
    return null;
  };
  const work = async () => {
    while (handled < limits.maxPerRun && clock() - started < limits.budgetMs) {
      const next = take();
      if (!next) return;
      handled++;
      const { s, doc } = next;
      try {
        const r = await purge({ userId: s.userId, workspaceId: s.workspaceId, documentId: doc.id, trashedBefore: cut });
        out.purged++;
        if (r?.drive_result === 'trashed') out.drive_trashed++; else if (r?.drive_preserved) out.drive_kept++;
      } catch (e) {
        if (e?.driveAuth === true) { s.driveDown = true; out.drive_unavailable++; }
        else if (['NOT_IN_TRASH', 'NOT_FOUND', 'DOCUMENT_CHANGED'].includes(e?.code)) out.changed++;
        else out.failed++;
      }
    }
  };
  await Promise.all(Array.from({ length: limits.parallel }, work));
  out.deferred = left();
  return out;
}
