// 브리핑 룸 시험 가짜 서버(S70-84 두 칸 시험에서 옮김 — 칸 너비·목록 칸 접기 시험이 함께 쓴다). 자료 이름·문장은 모두 예시. 서버는 흉내.
import { expect } from '@playwright/test';
import { openHome } from './home-entry.mjs';

export const SB = 'https://xmlkxfjeagycwttklxjw.supabase.co';
export const D = n => `d0000000-0000-4000-8000-00000000000${n}`;
export const docs = [
  { id: D(1), title: '예시 연구 보고서', file_name: '예시 보고서.hwp', file_id: 'FILE_aaaaaaaaaa', file_size: 2048000, created_at: '2026-10-06T00:50:00Z' },
  { id: D(2), title: '가 예시 계획', file_name: '예시 계획.pdf', mime_type: 'application/pdf', file_id: 'FILE_bbbbbbbbbb', file_size: 5000, created_at: '2026-10-05T00:00:00Z' },
  { id: D(3), title: '나 예시 공문', file_name: '예시 공문.pdf', mime_type: 'application/pdf', file_id: 'FILE_cccccccccc', file_size: 7000, created_at: '2026-10-04T00:00:00Z' },
];
export const LEAD = '예시 요지 한 줄: 인건비 항목 배점이 늘어남.';
export const brief = { v: 3, lead: LEAD, gist: [LEAD], sections: [{ title: '예시 안건', items: [{ text: '예시 항목 하나', page: 3 }] }], quotes: [] };
const briefRows = (status = 'done') => [D(1), D(2), D(3)].map((id, i) => ({ id: 'b' + i, document_id: id, status, stage: 'done', step_no: 3, step_total: 3, page_count: 10, brief, error_code: null, created_at: '2026-10-0' + (i + 1) + 'T00:00:00Z', updated_at: '2026-10-07T00:00:00Z', finished_at: '2026-10-07T00:00:00Z' }));

// status: 브리핑 상태('done' 다 됨, 'failed' 못 만듦 — 오른쪽에 열 브리핑이 없는 경우). beforeLoad: 시험이 더 걸 흉내(서버 화면 기억 등).
export async function openBriefRoom(page, { status = 'done', beforeLoad = null } = {}) {
  const db = { folders: [{ id: 'f-brief', parent_id: null, name: '브리핑 요청함', sort_order: 1, project_id: null }], items: new Map([[D(1), 'f-brief'], [D(2), 'f-brief'], [D(3), 'f-brief']]), writes: [], seq: 0 };
  const home = await openHome(page, {
    beforeLoad: async () => {
      await page.route(SB + '/rest/v1/app_document_briefs**', r => r.fulfill({ json: briefRows(status) }));
      await page.route(SB + '/rest/v1/app_library_folders**', async r => {
        const req = r.request(), u = new URL(req.url()), m = req.method();
        if (m === 'GET') {
          const name = u.searchParams.get('name');
          const rows = name ? db.folders.filter(f => 'eq.' + f.name === decodeURIComponent(name) && !f.parent_id) : db.folders;
          return r.fulfill({ json: rows });
        }
        db.writes.push({ table: 'folders', method: m, url: u.search, body: req.postDataJSON?.() ?? null });
        if (m === 'POST') { const b = req.postDataJSON(); const row = { id: 'f-new' + (++db.seq), ...b }; db.folders.push(row); return r.fulfill({ status: 201, json: [row] }); }
        if (m === 'PATCH') { const id = (u.searchParams.get('id') || '').replace('eq.', ''); Object.assign(db.folders.find(f => f.id === id) || {}, req.postDataJSON()); return r.fulfill({ status: 204, body: '' }); }
        return r.fulfill({ status: 204, body: '' });
      });
      await page.route(SB + '/rest/v1/app_library_folder_items**', async r => {
        const req = r.request(), u = new URL(req.url()), m = req.method();
        if (m === 'GET') {
          const f = u.searchParams.get('folder_id') || '', d = u.searchParams.get('document_id') || '';
          const inF = f.startsWith('in.(') ? f.slice(4, -1).split(',') : f ? [f.replace('eq.', '')] : null;
          const inD = d.startsWith('in.(') ? d.slice(4, -1).split(',') : d ? [d.replace('eq.', '')] : null;
          return r.fulfill({ json: [...db.items].filter(([doc, fid]) => (!inF || inF.includes(fid)) && (!inD || inD.includes(doc))).map(([document_id, folder_id]) => ({ document_id, folder_id })) });
        }
        db.writes.push({ table: 'items', method: m, url: u.search, body: req.postDataJSON?.() ?? null });
        if (m === 'POST') { const b = req.postDataJSON(); if (db.items.has(b.document_id)) return r.fulfill({ status: 409, json: { code: '23505', message: 'duplicate key' } }); db.items.set(b.document_id, b.folder_id); return r.fulfill({ status: 201, body: '' }); }
        if (m === 'PATCH') { const id = (u.searchParams.get('document_id') || '').replace('eq.', ''); db.items.set(id, req.postDataJSON().folder_id); return r.fulfill({ status: 204, body: '' }); }
        return r.fulfill({ status: 204, body: '' });
      });
      await page.route(SB + '/rest/v1/app_documents?**', r => {
        if (r.request().method() !== 'GET') return r.fallback();
        const want = new URL(r.request().url()).searchParams.get('id');
        const rows = want?.startsWith('in.(') ? docs.filter(d => want.slice(4, -1).split(',').includes(d.id)) : docs;
        return r.fulfill({ json: rows.map(d => ({ workspace_id: 'w', category: '기타', visibility: 'private', ...d })) });
      });
      await page.route(SB + '/functions/v1/document-actions', r => r.fulfill({ json: { ok: true } }));
      await beforeLoad?.();
    },
  });
  await page.evaluate(() => window.KPTURouter.go('brief'));
  await expect(page.locator('#briefView .br-row')).toHaveCount(3);
  return { db, prefs: home.prefs };
}
