// V91-HL5(시안 docs/design/approved/read-highlight-memo-bookmark.html 2-가·3-가): 읽을 거리 줄의 저장 표시와 줄에 올리면 나오는 아이콘의 글자(HTML)를 만드는 순수 함수. DOM·네트워크 없음.
// 저장 표시 = 줄 오른쪽 위에 걸린 책갈피 리본(꽉 찬 강조색, 별표 대신). 누르면 저장한 글에서 삭제(부르는 쪽 now-row-acts.js dropSaved). 모양·자리는 row-swipe.css 한 곳.
// 줄 아이콘 = 테두리 없는 16칸 선 그림(글자 색을 따름). 그림 경로는 공용 줄 메뉴(row-menu.js ROW_MENU_ICON)와 같은 것을 쓰고, 책갈피만 여기서 정한다.
export const BOOKMARK_PATH = 'M4 2h8v12l-4-3-4 3z';
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
export const SAVED_ARIA_LABEL = '저장한 글에서 삭제';
// cls: 부르는 화면이 붙이는 꼬리표 클래스(nw-star·nnm-star — 시험·자리 기준). 누르면 data-now-act="unstar".
export const ribbonHtml = (cls = '') => `<button type="button" class="icon-btn row-ribbon${cls ? ' ' + esc(cls) : ''}" data-now-act="unstar" aria-label="${SAVED_ARIA_LABEL}" title="${SAVED_ARIA_LABEL}"><span class="row-ribbon-mark" aria-hidden="true"></span></button>`;
// 줄 아이콘 단추 하나. pressed: 켜고 끄는 단추(책갈피)의 눌린 상태. 글자(aria-label)는 부르는 쪽이 정한 고정 글자.
export function rowIconButtonHtml({id, label, d, pressed = null, attr = 'data-now-act'}) {
  const press = pressed === null ? '' : ` aria-pressed="${pressed ? 'true' : 'false'}"`;
  return `<button type="button" class="icon-btn now-hov-ico" ${attr}="${esc(id)}" aria-label="${esc(label)}" title="${esc(label)}"${press}><svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="${esc(d)}"/></svg></button>`;
}
