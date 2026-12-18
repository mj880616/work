// LIFE-L2(요청 4634번, 설계 docs/design/life-tab.md 4-2·4-3절, 확정 5·6번): 생활 탭이 관리하는 노트 폴더 판정 한 곳(화면 없는 계산).
// 표시 = 폴더 보기 설정 table_view.life(서버 app_note_folder_set_table_view, 작업공간에 값마다 폴더 하나 — migration 20261218091000_note_folder_life).
// 자료는 노트 그대로다. 노트 화면은 이 폴더 나무와 그 안 노트를 자료 모델에서 빼고(CSS 숨김 아님), 찾기에서는 '생활' 표시로 남겨 생활 화면을 연다.
import {noteFolderId} from './note-tree.mjs';

// life 값 → 여는 화면(라우터 이름). 화면이 있는 값만 둔다 — 식물은 L3가 화면과 함께 더한다(그 전에는 노트에 그대로 보임).
export const LIFE_VIEWS = Object.freeze({wardrobe: 'wardrobe'});
export const lifeOf = folder => { const v = folder?.table_view?.life; return Object.hasOwn(LIFE_VIEWS, String(v)) ? v : null; };
export const lifeFolder = (folders, kind) => (folders || []).find(f => lifeOf(f) === kind) || null;

// 생활이 관리하는 폴더와 그 아래 모든 폴더: 폴더 id → life 값.
export function lifeFolderMap(folders = []) {
  const byId = new Map((folders || []).map(f => [f.id, f])), out = new Map();
  if (![...byId.values()].some(lifeOf)) return out;
  for (const f of byId.values()) {
    let at = f;
    for (let guard = 0; at && guard < 200; guard++) { const v = lifeOf(at); if (v) { out.set(f.id, v); break; } at = byId.get(at.parent_id); }
  }
  return out;
}
// 노트 화면이 그릴 폴더(생활 폴더 나무를 뺀 것).
export function withoutLife(folders = []) {
  const life = lifeFolderMap(folders);
  return life.size ? folders.filter(f => !life.has(f.id)) : folders;
}
// 노트를 노트 화면 것과 생활 것으로 가른다. folders = 빼기 전 폴더 전부. life 줄 = {note, kind}.
export function splitLife(notes = [], folders = []) {
  const map = lifeFolderMap(folders);
  if (!map.size) return {notes, life: []};
  const keep = [], life = [];
  for (const note of notes) { const kind = map.get(noteFolderId(note, folders)); if (kind) life.push({note, kind}); else keep.push(note); }
  return {notes: keep, life};
}
