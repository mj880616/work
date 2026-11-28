// VIEW-탭거르기통일(2026-11-28 사용자 결정, docs/design/approved/view-filter-unify.md): 탭의 고른 칸·거르기 ▾ 상자 바탕색의 하나뿐인 저장 문.
// - 값: 서버 화면 기억 view_prefs.pick_tone(사람별·모든 기기 같음, 기기 저장 없음). 이름·글자 색은 pick-tone-model.mjs, 색 값은 theme-tokens.css.
// - 화면에는 html의 data-pick-tone 하나만 바꾼다(첫 화면은 loader-v2.js가 공개 전에 붙임). 모든 화면의 ⑤ 탭·▾ 상자가 그 토큰을 읽으므로 화면별 코드가 없다.
// - DB 적용 전(쓰기 400)이면 view-prefs가 서버 값으로 되돌리고 kptu:view-prefs-rejected를 보낸다 → 원래 색으로 돌리고 한 줄 알린다(화면 색 고르기와 같은 방식).
// - 고르는 곳: 내 프로필 '탭·거르기 바탕색'(mountPickToneSettings). 칸은 공용 색 고르기 부품(color-swatch.mjs).
import {viewPrefs} from './view-prefs.js';
import {PICK_TONES, PICK_TONE_DEFAULT, keepPickTone, toneOf, toneAttr, inkFor} from './pick-tone-model.mjs';
import {swatchHtml} from './color-swatch.mjs';
import {notify} from './small-notice.js';
import {groupHtml} from './settings-list.mjs';

export const PICK_TONE_EVENT = 'kptu:pick-tone';
export const currentPickTone = () => keepPickTone(viewPrefs.get('pick_tone'));
function paint(id) {
  const value = toneAttr(id), root = document.documentElement;
  if (value) root.setAttribute('data-pick-tone', value); else root.removeAttribute('data-pick-tone');
  try { globalThis.dispatchEvent?.(new CustomEvent(PICK_TONE_EVENT, {detail: {tone: keepPickTone(id)}})); } catch { /* 알림만 */ }
}
export function setPickTone(id) {
  const next = keepPickTone(id);
  if (next === currentPickTone()) return false;
  viewPrefs.set('pick_tone', next === PICK_TONE_DEFAULT ? null : next, {rejectable: true});
  void viewPrefs.flush?.();
  paint(next);
  return true;
}
globalThis.addEventListener?.('kptu:view-prefs-rejected', e => {
  if (!(e.detail?.paths || []).includes('pick_tone')) return;
  paint(currentPickTone());
  notify('이 바탕색은 서버가 아직 받지 못해 앞서 선택한 색으로 되돌렸어요.');
});

// 내 프로필 '탭·거르기 바탕색' 장: 미리 보기 한 줄(탭 + ▾) + 색 칸 열다섯. 누르면 바로 서버 저장·모든 화면에 바로 반영.
export function mountPickToneSettings(host, {onSummary} = {}) {
  const render = () => {
    const now = currentPickTone();
    const preview = `<div class="pt-preview" inert aria-hidden="true"><span class="ds-seg" role="group" aria-label="미리 보기"><button type="button" class="ds-seg-btn" aria-pressed="true">폴더</button><button type="button" class="ds-seg-btn" aria-pressed="false">목록</button><button type="button" class="ds-seg-btn" aria-pressed="false">보드</button></span><button type="button" class="ds-pick"><span class="ds-pick-k">태그:</span> <span class="ds-pick-v">전체</span></button><button type="button" class="ds-pick is-set"><span class="ds-pick-k">종류:</span> <span class="ds-pick-v">회의</span></button></div>`;
    const swatches = PICK_TONES.map(t => swatchHtml({color: t.hex, ink: inkFor(t.hex), label: t.name, role: 'radio', on: t.id === now, attrs: {'data-pick-tone-choice': t.id}})).join('');
    host.innerHTML = groupHtml([`<div class="sl-row sl-info pt-row">${preview}</div>`, `<div class="sl-row sl-info pt-row"><div class="ui-swatches pt-swatches" role="radiogroup" aria-label="탭·거르기 바탕색">${swatches}</div></div>`])
      + '<p class="sl-note">탭의 선택한 칸과 거르기 ▾ 상자 바탕이 함께 바뀌어요. 글자 색은 바탕에 맞춰 저절로 바뀌어요.</p>';
    onSummary?.({text: toneOf(now).name});
  };
  host.addEventListener('click', e => {
    const b = e.target.closest?.('[data-pick-tone-choice]');
    if (b) setPickTone(b.dataset.pickToneChoice);
  });
  globalThis.addEventListener?.(PICK_TONE_EVENT, render);
  globalThis.addEventListener?.('kptu:view-prefs-ready', render);
  render();
  return {load: render};
}
