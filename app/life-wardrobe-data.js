// LIFE-L2 생활 › 옷장의 서버 길(요청 4634번, 설계 docs/design/life-tab.md 4절 — 확정 5번 '지금처럼 노트에 저장, 화면만 생활 전용').
// 새 저장소 없음: 옷 = 노트(basket-data.js 소유자 RLS 길), 종류 = 하위 폴더, 칸 = 폴더 속성(옷장 틀), 옷장 표시 = 폴더 보기 설정 life(note-folders-data.js).
// 화면은 이 파일의 함수만 부른다. 기기 저장 없음.
import {readFolderNotes, createNoteDoc, setNoteFolderRef} from './basket-data.js';
import {readNoteFolders, createNoteFolder, deleteNoteFolder, setNoteFolderTableView, setNoteFolderProps} from './note-folders-data.js';
import {templateDef, effectiveProps} from './note-props-model.mjs';
import {noteFolderId} from './note-tree.mjs';
import {nextSortOrder, folderSiblings} from './library-tree.js';
import {wardrobeFolder, wardrobeOnView, wardrobeOffView, wardrobeLookView, withDetailProps, withMeasureProps, kindFolders, OUTFIT_FOLDER} from './note-wardrobe-model.mjs';
import {lifeOf} from './life-folders.mjs';

export const WARDROBE_NAME = '옷장';
const sortOrder = (folders, parentId) => nextSortOrder(folderSiblings(folders, {free: true, parentId: parentId || null}));
const replace = (folders, id, patch) => folders.map(f => f.id === id ? {...f, ...patch} : f);

function treeIds(rootId, folders) {
  const out = new Set([rootId]);
  for (let grew = true; grew;) { grew = false; for (const f of folders) if (f.parent_id && out.has(f.parent_id) && !out.has(f.id)) { out.add(f.id); grew = true; } }
  return [...out];
}
// 폴더와 옷 노트를 함께 읽는다. 옷장 폴더가 아직 없으면 notes = [] 이고 만들지 않는다(첫 [저장] 때 만든다).
// 예전에 노트에서 [옷장으로 보기]로 켜 둔 폴더면 여기서 life 표시를 붙인다(화면 버튼 없이 저절로 — 설계 4-2). 못 붙여도 옷은 그대로 보인다.
export async function readWardrobe(rt = window.KPTURuntime) {
  const got = await readNoteFolders(rt);
  if (!got.ready) throw new Error('옷장을 불러오지 못했어요.');
  let folders = got.folders;
  const root = wardrobeFolder(folders);
  if (!root) return {folders, root: null, notes: []};
  const [rows] = await Promise.all([
    readFolderNotes(treeIds(root.id, folders), {names: root.parent_id ? [] : [root.name]}, rt),
    lifeOf(root) ? null : adoptFolder(root.id, folders, rt).then(next => { folders = next; }, () => {}),
  ]);
  folders = await ensureMeasures(root.id, folders, rt);
  const tree = new Set(treeIds(root.id, folders));
  return {folders, root: folders.find(f => f.id === root.id), notes: rows.filter(n => !n.parent_note_id && tree.has(noteFolderId(n, folders)))};
}
// 폴더 하나를 생활의 옷장으로: life 표시 + 칸이 하나도 없으면 옷장 틀 칸. 바뀐 폴더 목록을 돌려준다.
export async function adoptFolder(id, folders, rt = window.KPTURuntime) {
  const view = await setNoteFolderTableView(id, wardrobeOnView(folders.find(f => f.id === id)), rt);
  let next = replace(folders, id, {table_view: view});
  if (!effectiveProps(id, next).length) next = replace(next, id, {props_def: await setNoteFolderProps(id, templateDef(next.find(f => f.id === id)?.props_def, 'wardrobe'), rt)});
  return next;
}
// 생활에서 관리 끝: 폴더·옷 노트는 그대로, 표시만 뗀다(노트 목록에 다시 보임).
export async function releaseFolder(root, rt = window.KPTURuntime) { return setNoteFolderTableView(root.id, wardrobeOffView(root), rt); }

// 옷장 폴더가 없으면 만든다. 폴더를 만든 뒤 표시를 못 붙이면(다른 기기가 먼저 만들었거나 저장 실패) 방금 만든 빈 폴더는 지우고, 서버에 옷장이 있으면 그것을 쓴다.
async function ensureRoot(folders, rt) {
  const now = wardrobeFolder(folders);
  if (now) return {folders, root: now};
  const row = await createNoteFolder({name: WARDROBE_NAME, parent_id: null, sort_order: sortOrder(folders, null)}, rt);
  try {
    const next = await adoptFolder(row.id, [...folders, {props_def: null, table_view: null, ...row}], rt);
    return {folders: next, root: next.find(f => f.id === row.id)};
  } catch (error) {
    await deleteNoteFolder(row.id, rt).catch(() => {});
    const again = await readNoteFolders(rt), root = again.ready ? wardrobeFolder(again.folders) : null;
    if (!root) throw error;
    return {folders: again.folders, root};
  }
}
// 종류 폴더에 핏·실측 칸이 없으면 더한다(화면 버튼 없이 저절로, 처음 한 번). 못 더해도 옷은 그대로 보이고 다음에 열 때 다시 한다.
async function ensureMeasures(rootId, folders, rt) {
  const made = await Promise.all(kindFolders(rootId, folders).map(async f => {
    const def = withMeasureProps(f, folders); if (!def) return null;
    try { return [f.id, await setNoteFolderProps(f.id, def, rt)]; } catch { return null; }
  }));
  return made.filter(Boolean).reduce((list, [id, def]) => replace(list, id, {props_def: def}), folders);
}
async function ensureKind(root, folders, {id, name}, rt) {
  const has = folders.find(f => f.parent_id === root.id && (id ? f.id === id : f.name === name && f.name !== OUTFIT_FOLDER));
  if (has) return {folders, kind: has};
  const row = await createNoteFolder({name, parent_id: root.id, sort_order: sortOrder(folders, root.id)}, rt);
  const next = await ensureMeasures(root.id, [...folders, {props_def: null, table_view: null, ...row}], rt);
  return {folders: next, kind: next.find(f => f.id === row.id)};
}
// 종류 폴더까지 갖춘다(새 옷 저장·종류 바꾸기). kind = {id|null, name}.
export async function ensurePlace(folders, kind, rt = window.KPTURuntime) {
  const a = await ensureRoot(folders, rt);
  const b = await ensureKind(a.root, a.folders, kind, rt);
  return {folders: b.folders, root: b.folders.find(f => f.id === a.root.id), kind: b.kind};
}
// 새 옷 한 벌: 종류 폴더 안 노트 하나 + 칸 값. values(props) = 폴더 칸 → 값 객체.
export async function createCloth(folders, {name, kind, values}, rt = window.KPTURuntime) {
  const place = await ensurePlace(folders, kind, rt);
  const note = await createNoteDoc({title: name, raw_text: '', folder: place.kind, props: values(effectiveProps(place.kind.id, place.folders))}, rt);
  return {...place, note};
}
export async function moveCloth(note, folders, kind, rt = window.KPTURuntime) {
  const place = await ensurePlace(folders, kind, rt);
  const saved = await setNoteFolderRef(note, place.kind, rt);
  return {...place, saved};
}
// [그림 칸]·[자세히] 보기 모양 저장(폴더 보기 설정 한 칸). 저장된 보기 설정을 돌려준다.
export async function saveLook(root, look, rt = window.KPTURuntime) { return setNoteFolderTableView(root.id, wardrobeLookView(root, look), rt); }
// 예전 옷장에 [자세히] 칸이 없으면 더한다(처음 누를 때 한 번). 바뀐 폴더 목록을 돌려준다.
export async function ensureDetailProps(root, folders, rt = window.KPTURuntime) {
  const def = withDetailProps(root, folders);
  return def ? replace(folders, root.id, {props_def: await setNoteFolderProps(root.id, def, rt)}) : folders;
}
