// PHOTO-정보위치(2026-11-29 사용자 요청 "정보에서 어느 드라이브, 어느 폴더에 있는 사진인지도 보여줘"): 사진 크게 보기 [정보] 판 '위치' 줄 규칙 한 곳.
// 화면(photo-strip.js)은 이 모델이 만든 {parts}만 그린다. 길은 이미 받은 자료(폰 relative_path·원드라이브 폴더 나무·구글 드라이브 폴더 층)로만 만든다.
// 출처별 모양: 폰 = 'DCIM › Screenshots'(앱이 주는 relative_path), 원드라이브 = '원드라이브 › 폴더 › 하위 폴더', 구글 드라이브 = '구글 드라이브 › 폴더 › 하위 폴더'.
export const LOCATION_SEP = ' › ';
export const LOCATION_MAX = 30; // 이보다 길면 앞부분을 '…'로 줄인다(누르면 전체).
export const OD_ROOT_NAME = '원드라이브';
export const GD_ROOT_NAME = '구글 드라이브';

const clean = v => String(v ?? '').replace(/[\u0000-\u001f]/g, '').trim();
const cleanParts = parts => (Array.isArray(parts) ? parts.map(clean).filter(Boolean).slice(0, 40) : []);

// 폰 사진: relative_path('DCIM/Screenshots/') → ['DCIM', 'Screenshots']. 없거나 이상하면 [].
export function phoneLocationParts(relativePath) {
  if (typeof relativePath !== 'string' || !relativePath || relativePath.length > 255) return [];
  return cleanParts(relativePath.split('/'));
}
// 원드라이브: 폴더 나무(odFolderTree 답)와 사진의 폴더 id → ['원드라이브', …]. 나무에 없는 폴더면 null(모름).
// 맨 위 폴더는 전체 보기(whole, 원드라이브 맨 위)면 '원드라이브'와 같은 곳이라 빼고, 고른 한 폴더면 그 이름을 둔다.
export function odLocationParts(tree, folderId, trailOf) {
  if (!tree?.top || typeof folderId !== 'string' || !folderId) return null;
  const trail = trailOf(tree, folderId);
  if (!trail.length) return null;
  const names = trail.filter(f => !(tree.whole && f.id === tree.top.id)).map(f => f.name);
  return [OD_ROOT_NAME, ...cleanParts(names)];
}
// 구글 드라이브: 맨 위 바로 아래 폴더부터 그 폴더까지의 이름 → ['구글 드라이브', …].
export const gdLocationParts = names => [GD_ROOT_NAME, ...cleanParts(names)];

// 보이는 글: 길면 앞부분을 줄인다. {head:true면 앞에 '…'가 붙음, text: 보이는 뒤쪽, full: 전체}.
export function locationText(parts, max = LOCATION_MAX) {
  const list = cleanParts(parts), full = list.join(LOCATION_SEP);
  if (full.length <= max || list.length < 2) return {cut:false, text:full, full};
  let keep = list.slice(-1);
  for (let i = list.length - 2; i >= 1; i--) {
    const next = [list[i], ...keep];
    if (next.join(LOCATION_SEP).length + 2 > max) break;
    keep = next;
  }
  return {cut:keep.length < list.length, text:keep.join(LOCATION_SEP), full};
}
