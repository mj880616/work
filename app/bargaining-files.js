// BARGAIN ③(요청 4399번, 설계 docs/design/bargaining-cases.md 1-3·4절, 사용자 결정 ④): 교섭 건 한 건 창의 '파일' 묶음.
// - 종류 7줄(요구안 … 합의서, bargaining-model.mjs FILE_KINDS). 줄마다 붙은 파일 이름(누르면 열기) · [끊기] · 작은 [+]. PC는 그 줄에 끌어 놓기.
// - [+] = 사업 보고·조직 자료와 같은 작은 메뉴 [기기에서 올리기]·[자료실에서 선택](report-library-pick.js).
// - 올리기 = 업무 자료 올리기 그대로(library-upload.js uploadFileForOrganization: library-files 요청 + 담당조직 연결 + AI 채우기) →
//   교섭 건 하위 폴더(조직 폴더 › 교섭 건 제목)에 넣기 → app_bargaining_case_files 한 줄(어느 종류). 자료는 하나라 조직 [자료] 목록에도 그대로 보인다.
//   하위 폴더는 처음 올릴 때 만들고 교섭 건 folder_id에 잇는다(조직 폴더는 org-files-folder.js orgFolderFor). 모으는 폴더를 아직 안 정했으면
//   지금처럼 한 번 묻는 길(fileIntoOrgFolder)로 넘기고, 파일은 교섭 건에 그대로 붙는다.
// - [끊기]는 연결 줄만 지운다(자료·드라이브 원본은 업무 자료에 남음, 되돌리기 있음). 자료 지우기는 업무 자료 휴지통 길로만.
// - 저장은 모두 서버(owner RLS + 기능 'bargaining' restrictive 정책). 기기 저장 없음. 남의 작업공간 자료는 서버가 거절한다.
import {notify} from './small-notice.js';
import {word} from './brand/brand.mjs';
import {emptyHtml} from './wait-state.js';
import {fileAttrs, httpUrl} from './file-actions.js';
import {bindDropTarget} from './meeting-compact.js';
import {createLibraryFolder, putDocumentInFolder} from './library-folder-data.js';
import {folderSiblings, nextSortOrder} from './library-tree.js';
import {askDriveFollow} from './drive-follow.mjs';
import {FILE_KINDS, fileKindsFor, FILE_LIMIT_PER_CASE, fileKindName, sortFiles, caseFolderName, linkedDocIds} from './bargaining-model.mjs';

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const enc = encodeURIComponent;
const errText = e => (e && e.message) || String(e || '');
export const FILE_SELECT = 'app_bargaining_case_files(id,document_id,file_kind,sort_order,created_at,app_documents(id,title,file_name,mime_type,file_id,drive_url,created_at))';
// 서버 줄 → 화면 줄(자료 칸을 펼침). 자료를 못 읽은 줄(지워졌거나 권한 없음)은 뺀다.
export const shapeFiles = rows => sortFiles((rows ?? []).filter(r => r && r.app_documents).map(r => {
  const d = r.app_documents;
  return {id: r.id, document_id: r.document_id, file_kind: r.file_kind, sort_order: r.sort_order, created_at: r.created_at,
    title: d.title || d.file_name || '파일', file_name: d.file_name || '', mime_type: d.mime_type || '', file_id: d.file_id || '', drive_url: d.drive_url || '', doc_created_at: d.created_at || ''};
}));
const shortDate = iso => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || '')); return m ? `${Number(m[2])}.${Number(m[3])}` : ''; };

// ───── 그리기 ─────
function fileLine(f, can) {
  const fa = {name: f.file_name || f.title, mime: f.mime_type, documentId: f.file_id ? f.document_id : '', driveId: f.file_id, driveUrl: f.drive_url};
  const href = httpUrl(f.drive_url), name = `<span class="bg-fn">${esc(f.title)}</span>`;
  return `<li data-bg-file="${esc(f.id)}">${href ? `<a class="bg-fa" href="${esc(href)}" target="_blank" rel="noopener noreferrer"${fileAttrs(fa, {press: true})} title="${esc(f.title)}">${name}</a>` : `<span class="bg-fa" title="${esc(f.title)}">${name}</span>`}`
    + `<span class="bg-fd">${esc(shortDate(f.doc_created_at || f.created_at))}</span>`
    + (can ? `<button type="button" class="row-act bg-link-btn" data-bg-file-unlink="${esc(f.id)}" aria-label="${esc(f.title)} 연결 끊기">끊기</button>` : '') + '</li>';
}
export function filesInnerHtml(c, can, busy = '', orgName = '') {
  const rows = fileKindsFor(orgName).map(([k, n, sub]) => {
    const list = (c.files || []).filter(f => f.file_kind === k);
    return `<div class="bg-fk" data-bg-fk="${k}"><span class="bg-lab"><span>${esc(n)}</span>${sub ? `<small>${esc(sub)}</small>` : ''}</span>`
      + `<div class="bg-fl">${list.length ? `<ul>${list.map(f => fileLine(f, can)).join('')}</ul>` : emptyHtml()}${busy === k ? '<span class="bg-fbusy" role="status">업로드 중…</span>' : ''}</div>`
      + (can ? `<button type="button" class="icon-btn wd-add-plus bg-fplus" id="bgFileAdd_${k}" data-bg-file-add="${k}" aria-label="${esc(n)} 업로드" aria-haspopup="menu">+</button>` : '<span></span>') + '</div>';
  }).join('');
  return `<div class="bg-files">${rows}</div>`;
}
// 종류 줄마다 끌어 놓기(PC). 다시 그릴 때마다 새 줄이므로 매번 붙인다(bindDropTarget는 같은 줄에 두 번 붙지 않는다).
export function bindFileDrops(body, {canDrop, onFiles}) {
  body?.querySelectorAll('[data-bg-fk]').forEach(row => bindDropTarget(row, files => onFiles(row.dataset.bgFk, files), canDrop));
}

// ───── 하위 폴더 ─────
// 교섭 건 하위 폴더: 저장된 folder_id가 살아 있으면 그것, 아니면 조직 폴더 아래 같은 이름 폴더(있으면 다시 씀) 또는 새로 만들고 folder_id에 잇는다.
// 반환 {id} | null(모으는 폴더를 아직 안 정함 → 부른 쪽이 조직 폴더 길로 넘김) | throw(서버 오류).
const folderJobs = new Map();
export function caseFolder(ctx, c) {
  const run = (folderJobs.get(c.id) || Promise.resolve()).then(() => makeCaseFolder(ctx, c), () => makeCaseFolder(ctx, c));
  folderJobs.set(c.id, run.catch(() => {}));
  return run;
}
async function makeCaseFolder({rt, workspaceId, orgId}, c) {
  if (c.folder_id) {
    const rows = await rt.api(`/rest/v1/app_library_folders?id=eq.${enc(c.folder_id)}&workspace_id=eq.${enc(workspaceId)}&deleted_at=is.null&select=id`).catch(() => null);
    if (Array.isArray(rows) && rows.length === 1) return {id: c.folder_id};
  }
  const {orgFolderFor} = await import('./org-files-folder.js');
  const got = await orgFolderFor({org: {id: orgId}, rt});
  if (got.status === 'off') return null;
  if (got.status !== 'ok') throw new Error(word('조직 폴더를 확인하지 못했어요.'));
  const name = caseFolderName(c), parentId = got.folder.id, folders = got.folders || [];
  let folder = folders.find(f => (f.parent_id || null) === parentId && !f.deleted_at && String(f.name) === name) || null;
  if (!folder) {
    folder = await createLibraryFolder((p, o) => rt.api(p, o), {workspace: workspaceId, project_id: got.folder.project_id || null, parent_id: parentId, name,
      sort_order: nextSortOrder(folderSiblings(folders, {free: true, parentId}))});
    if (!folder?.id) throw new Error(word('교섭 건 폴더를 만들지 못했어요.'));
    folders.push(folder);
  }
  await rt.api(`/rest/v1/app_bargaining_cases?id=eq.${enc(c.id)}`, {method: 'PATCH', body: {folder_id: folder.id, updated_at: new Date().toISOString()}});
  c.folder_id = folder.id;
  return {id: folder.id};
}

// ───── 붙이기·끊기 ─────
async function linkRow({rt, workspaceId}, c, kind, documentId) {
  const sort = (c.files || []).filter(f => f.file_kind === kind).length;
  const rows = await rt.api(`/rest/v1/app_bargaining_case_files?select=id,document_id,file_kind,sort_order,created_at`, {method: 'POST', prefer: 'return=representation',
    body: {workspace_id: workspaceId, case_id: c.id, document_id: documentId, file_kind: kind, sort_order: sort}});
  const row = Array.isArray(rows) ? rows[0] : rows;
  if (!row?.id) throw new Error('연결 결과를 받지 못했어요.');
  return row;
}
const docLine = (row, d) => ({id: row.id, document_id: row.document_id, file_kind: row.file_kind, sort_order: row.sort_order, created_at: row.created_at,
  title: d?.title || d?.file_name || '파일', file_name: d?.file_name || '', mime_type: d?.mime_type || '', file_id: d?.file_id || '', drive_url: d?.drive_url || '', doc_created_at: d?.created_at || row.created_at});
const announce = (ctx, folderId) => {
  window.dispatchEvent(new CustomEvent('kptu:documents-changed', {detail: {organization_id: ctx.orgId}}));
  if (folderId) { window.dispatchEvent(new CustomEvent('kptu:library-folders-changed', {detail: {folder_id: folderId}})); askDriveFollow((p, o) => ctx.rt.api(p, o)); }
};
async function libraryReady() {
  const loader = window.KPTUViewLoader;
  if (loader?.load && !loader.isLoaded?.('library')) await loader.load('library');
  if (!(await window.__KPTU_LIBRARY_UPLOAD_READY__) || typeof window.KPTULibrary?.uploadFileForOrganization !== 'function') throw new Error('업무 자료 업로드를 불러오지 못했어요.');
}

// 기기 파일 올리기(+ 메뉴 [기기에서 올리기]·끌어 놓기). ctx = {rt, workspaceId, orgId, live():이 창·이 건이 아직 그대로인가, changed(), setMsg(text,error), busy(kind|'')}.
export async function uploadFiles(ctx, c, kind, files) {
  const list = Array.from(files || []).filter(f => f && typeof f.name === 'string');
  if (!list.length || !FILE_KINDS.some(([k]) => k === kind)) return;
  if ((c.files || []).length + list.length > FILE_LIMIT_PER_CASE) { ctx.setMsg(`한 건에 파일은 ${FILE_LIMIT_PER_CASE}개까지예요.`, true); return; }
  ctx.busy(kind);
  let folder = null, folderFailed = false, put = 0, failed = 0;
  const made = [];
  try {
    await libraryReady();
    try { folder = await caseFolder(ctx, c); } catch (e) { folderFailed = true; console.warn('bargaining case folder', errText(e)); }
    for (const file of list) {
      if (!ctx.live()) break;
      try {
        const {doc} = await window.KPTULibrary.uploadFileForOrganization({id: ctx.orgId}, file);
        if (!doc?.id) throw new Error('자료를 만들지 못했어요.');
        made.push(doc.id);
        if (folder && !(await putDocumentInFolder((p, o) => ctx.rt.api(p, o), {workspace: ctx.workspaceId, documentId: doc.id, folderId: folder.id}))) folderFailed = true;
        const row = await linkRow(ctx, c, kind, doc.id);
        c.files = sortFiles([...(c.files || []), docLine(row, doc)]);
        put++;
        if (ctx.live()) ctx.changed();
      } catch (e) { failed++; console.warn('bargaining file upload', errText(e)); }
    }
  } catch (e) { ctx.setMsg('파일을 업로드하지 못했어요. ' + errText(e), true); ctx.busy(''); return; }
  ctx.busy('');
  // 모으는 폴더를 아직 안 정했으면 지금처럼 한 번 묻고 조직 폴더에 넣는다(교섭 건 연결은 이미 됨).
  if (!folder && !folderFailed && made.length) void import('./org-files-folder.js').then(m => m.fileIntoOrgFolder({docIds: made, org: {id: ctx.orgId}, rt: ctx.rt})).catch(() => {});
  if (put) announce(ctx, folder?.id || '');
  if (failed) ctx.setMsg(`${failed}개를 업로드하지 못했어요.${put ? ` ${put}개는 업로드했어요.` : ''}`, true);
  else if (folderFailed) ctx.setMsg(word`${fileKindName(kind)}에 ${put}개를 붙였어요. 교섭 건 폴더에는 넣지 못했어요.`, true);
  else if (put) ctx.setMsg(''); // 올린 결과 한 줄은 업무 자료 올리기 표시(upload-progress)가 이미 알린다 — 겹쳐 알리지 않는다.
}

// [자료실에서 선택]: 이미 있는 자료를 이 종류로 붙인다(다시 올리기·폴더 옮기기 없음). 담당조직이 비어 있는 자료는 이 조직 자료로도 붙인다.
export async function pickFromLibrary(ctx, c, kind, anchor) {
  const pick = await import('./report-library-pick.js');
  const have = linkedDocIds(c.files);
  await pick.pickFromLibrary(anchor, {column: 'organization_id', targetId: ctx.orgId, chosen: have, onPick: docs => void linkPicked(ctx, c, kind, docs, pick)});
}
async function linkPicked(ctx, c, kind, docs, pick) {
  const have = linkedDocIds(c.files), fresh = (docs || []).filter(d => d?.id && !have.has(d.id));
  if (!fresh.length) { ctx.setMsg('이미 이 건에 붙은 자료예요.'); return; }
  if ((c.files || []).length + fresh.length > FILE_LIMIT_PER_CASE) { ctx.setMsg(`한 건에 파일은 ${FILE_LIMIT_PER_CASE}개까지예요.`, true); return; }
  let put = 0, failed = 0;
  for (const d of fresh) {
    if (!ctx.live()) break;
    try { const row = await linkRow(ctx, c, kind, d.id); c.files = sortFiles([...(c.files || []), docLine(row, d)]); put++; }
    catch (e) { failed++; console.warn('bargaining file link', errText(e)); }
  }
  const orgless = fresh.filter(d => !d.organization_id).map(d => d.id);
  if (orgless.length) await pick.attachTo({column: 'organization_id', id: ctx.orgId}, orgless, {quiet: true}).catch(() => {});
  if (ctx.live()) ctx.changed();
  if (put) announce(ctx, '');
  ctx.setMsg(failed ? `${failed}개를 붙이지 못했어요.` : '', failed > 0);
  if (put && !failed) notify(`${fileKindName(kind)}에 ${put}개를 붙였어요.`);
}

// [끊기]: 연결 줄만 지운다. 되돌리기 = 같은 종류·같은 자료로 다시 붙이기.
export async function unlinkFile(ctx, c, linkId) {
  const f = (c.files || []).find(x => x.id === linkId);
  if (!f) return;
  const keep = c.files;
  c.files = keep.filter(x => x.id !== linkId);
  ctx.changed();
  try {
    await ctx.rt.api(`/rest/v1/app_bargaining_case_files?id=eq.${enc(linkId)}`, {method: 'DELETE'});
    ctx.setMsg('');
    notify('연결만 끊었어요. 자료는 업무 자료에 남아요.', {undo: async () => {
      const row = await linkRow(ctx, c, f.file_kind, f.document_id);
      c.files = sortFiles([...(c.files || []).filter(x => x.document_id !== f.document_id), {...f, id: row.id}]);
      if (ctx.live()) ctx.changed();
    }, label: word('교섭 건 파일 연결 끊기')});
  } catch (e) {
    c.files = keep; ctx.changed();
    ctx.setMsg('연결을 끊지 못했어요. ' + errText(e), true);
  }
}
