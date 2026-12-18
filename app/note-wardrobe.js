// X1-2a 옷장 폴더 보기 그리기(요청 4185, 확정 docs/design/approved/wardrobe.md A① 그림 칸 — 폰 3열·PC 6열, 그림 + 이름 한 줄 + 색 점).
// 계산은 note-wardrobe-model.mjs 한 곳. 카드는 노트 줄과 같은 표시(data-nx-note·data-note-row·data-note-row-more)를 달아
// 누르기 = 노트 열기, ⋯·우클릭·Shift+F10·고르기 = 노트 줄과 같은 메뉴·같은 동작(basket-notes.js의 기존 길을 그대로 탄다, RC1-01).
// 그림 자리는 처음부터 같은 크기(정사각형)라 사진이 늦게 와도 칸이 움직이지 않는다(RC5-01). 사진은 기존 노트 사진 길(diary-data.js photoElement)만 쓴다.
import {wardrobeItems, kindChips, drawingOf, drawingSrc, firstPhoto, shapeOf, SHAPE_PATHS, colorOfItem} from './note-wardrobe-model.mjs';
import {photoElement} from './diary-data.js';
import {emptyHtml} from './wait-state.js';

const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));

function iconHtml(shape, color) {
  return `<svg class="nw-ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false"${color?.css ? ` style="--nw-fill:${esc(color.css)}"` : ''}><path d="${SHAPE_PATHS[shape] || SHAPE_PATHS.hanger}"/></svg>`;
}

// 옷장 보기 한 번에 그리기: 종류 칩 줄 + 그림 칸. 빈 옷장은 칸 대신 한 줄(새 옷은 머리 줄 [+ 새 노트] 하나 — 단추를 겹쳐 두지 않음, RC6-03).
// {rootId, folders, notes, folderOf, kind, title(note), hidden(note), picked(note), dots, folderName(id)}
export function wardrobeHtml({rootId, folders, notes, folderOf, kind = null, chips:showChips = true, title, hidden = () => false, picked = () => false, dots = false, moreIcon = ''}) {
  const chips = kindChips({rootId, folders, notes, folderOf});
  const known = chips.some(c => c.id === kind) ? kind : null;
  const items = wardrobeItems({rootId, folders, notes, folderOf, kind:known, title});
  const kindName = id => folders.find(f => f.id === id)?.name || '';
  const chipRow = showChips && chips.length > 1 ? `<div class="nw-chips ds-chip-row" role="group" aria-label="종류">${chips.map(c => `<button type="button" class="ds-chip${c.id === known ? ' on' : ''}" data-nw-kind="${esc(c.id ?? '')}" aria-pressed="${c.id === known}">${esc(c.name)} <span class="nw-n">${c.count}</span></button>`).join('')}</div>` : '';
  const cards = items.map(({note, kind:k}) => {
    const lock = hidden(note), name = lock ? '잠김' : [...String(title(note) || '')].slice(0, 40).join('');
    const svg = lock ? null : drawingOf(note), photo = lock || svg ? null : firstPhoto(note), color = lock ? null : colorOfItem(note, folderOf(note), folders);
    const pic = svg ? `<img class="nw-svg" alt="" src="${esc(drawingSrc(svg))}">`
      : photo ? `<span class="nw-photo" data-nw-photo="${esc(note.id)}" data-nw-file="${esc(photo.drive_file_id)}"></span>`
      : iconHtml(shapeOf(kindName(k)), color);
    const dot = color?.css ? `<span class="nw-dot" style="--nw-fill:${esc(color.css)}" aria-hidden="true"></span>` : '';
    const on = picked(note);
    return `<div class="nw-card nx-note${on ? ' nx-picked' : ''}" data-nx-note="${esc(note.id)}"${lock ? ' data-nx-locked' : ''}>`
      + (dots ? `<button type="button" class="basket-row-more icon-btn nw-more" data-note-row-more="${esc(note.id)}" aria-label="${esc(name)} 메뉴" aria-haspopup="true" aria-expanded="false" aria-controls="noteDocMenu">${moreIcon}</button>` : '')
      + `<button type="button" class="row-act nw-open" data-note-row="${esc(note.id)}"${on ? ' aria-pressed="true"' : ''}><span class="nw-pic">${pic}</span><span class="nw-name">${dot}<span class="nw-t">${esc(name)}</span></span>${color ? `<span class="a11y-only">, ${esc(color.name)}</span>` : ''}</button></div>`;
  }).join('');
  const body = items.length ? `<div class="nw-grid" role="list" aria-label="옷 ${items.length}벌">${cards}</div>` : emptyHtml('옷 없음');
  return `<section class="nw" data-nw="${esc(rootId)}" aria-label="옷장">${chipRow}${body}</section>`;
}

// 그린 뒤 사진 칸 채우기(같은 노트·같은 사진 칸이 이미 채워져 있으면 그대로 — 다시 그려도 깜박이지 않게 요소를 옮겨 쓴다).
const filled = new Map(); // 'noteId:fileId' → 마지막으로 만든 사진 요소(이번 접속 메모리, 기기 저장 아님)
export function fillWardrobePhotos(box, notes, {rt} = {}) {
  const byId = new Map((notes || []).map(n => [n.id, n]));
  for (const slot of box.querySelectorAll('[data-nw-photo]')) {
    const note = byId.get(slot.dataset.nwPhoto), file = note && firstPhoto(note);
    if (!file || file.drive_file_id !== slot.dataset.nwFile) continue;
    const key = note.id + ':' + file.drive_file_id;
    let el = filled.get(key);
    if (!el || el.isConnected) { el = photoElement({id:note.id}, file, 'small', {rt, link:false, retry:false}); filled.set(key, el); }
    slot.replaceChildren(el);
  }
}
