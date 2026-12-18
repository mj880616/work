// LIFE-L1(요청 4634번, docs/design/life-tab.md 6절): 하단바 [생활] 칸의 화면 틀. #habitsView·#wardrobeView·#plantsView의 유일한 만든 주인.
// - 습관: 홈 습관 시트와 같은 renderer(home-repeat.js)를 화면 안 자리에 그린다(openPage) — 카드·칠하기·세부·새 습관이 한 벌의 코드.
//   홈 줄은 그대로 홈에 있다(결정 4). 이 화면은 자기 상태 하나(홈 줄과 따로 읽음)이고, 떠날 때 'kptu:repeat-stale'로 홈 줄이 다시 읽게 한다.
// - 옷장(LIFE-L2): #wardrobeView 안의 주인은 life-wardrobe.js 하나 — 여기서는 자리만 만들고 들어올 때 알린다(옷장을 열 때만 불러옴).
// - 식물: L3에서 채운다. 지금은 노트 속 식물로 가는 한 줄 자리만(자료는 지금처럼 노트·기록에 있음, 결정 5).
// 저장하는 것 없음(기기 저장 없음). 습관 자료는 서버(repeat-data.js)가 맡는다.
import {mountHomeRepeat} from './home-repeat.js';
import {todayKey, ownerScope} from './diary-data.js';
import {failEl} from './wait-state.js';

const rt = window.KPTURuntime;
const appView = document.getElementById('appView');
const panel = (id, label, inner) => { if (document.getElementById(id)) return; appView?.insertAdjacentHTML('beforeend', `<section id="${id}" class="view-panel hidden" aria-label="${label}">${inner}</section>`); };
const soon = (name, where) => `<div class="life-soon"><p>${name}은(는) 곧 이 화면에서 따로 열려요. 지금은 노트의 ${where} 폴더에 있어요.</p><button type="button" class="row-act" data-life-notes>노트 열기</button></div>`;
panel('habitsView', '습관', '<div class="life-body" data-life-habits></div>');
panel('wardrobeView', '옷장', '<div class="life-body" data-life-wardrobe></div>');
panel('plantsView', '식물', soon('식물', '식물'));

let repeat = null;
function enterHabits() {
  const box = document.querySelector('#habitsView [data-life-habits]');
  if (!box) return;
  if (!repeat) repeat = mountHomeRepeat({host: document.createElement('div'), rt, today: () => todayKey(), scope: () => ownerScope(rt), isOff: () => false, onHide: () => {}});
  repeat.render(todayKey());
  repeat.openPage(box);
}
let wardrobe = null;
async function enterWardrobe() {
  const box = document.querySelector('#wardrobeView [data-life-wardrobe]');
  if (!box) return;
  wardrobe ||= import('./life-wardrobe.js').then(m => m.mountWardrobe(box, rt));
  try { (await wardrobe).enter(); } catch (error) { wardrobe = null; console.error('life wardrobe', error?.name || 'Error'); box.replaceChildren(failEl({onRetry: enterWardrobe})); }
}
// 이 화면을 떠나면 홈 줄이 다음에 열릴 때 서버 값을 다시 읽는다(여기서 칠한 칸이 홈 줄 칩에 바로 보이게).
window.addEventListener('kptu:view-changed', event => {
  if (['habits', 'wardrobe', 'plants'].includes(event.detail?.view)) return;
  if (repeat) window.dispatchEvent(new CustomEvent('kptu:repeat-stale'));
});
document.addEventListener('click', event => {
  if (!event.target.closest?.('[data-life-notes]')) return;
  const notes = document.querySelector('.app-nav [data-basket-kind-nav="note"], .mobile-tabs [data-basket-kind-nav="note"]');
  if (notes) notes.click(); else window.KPTURouter?.go?.('basket', {source: 'life'});
});
window.KPTURouter?.on?.('habits', enterHabits);
window.KPTURouter?.on?.('wardrobe', enterWardrobe);
window.KPTURouter?.on?.('plants', () => {});
if (window.KPTURouter?.current === 'habits') enterHabits();
if (window.KPTURouter?.current === 'wardrobe') void enterWardrobe();
