// 잊지 말기 줄 버튼 누르기. FORGET-줄단추정리(2026-11-29 사용자 결정): 줄에는 모든 폭에서 [이미 함][참고함][무시] ⋯(상대 약속 줄은 제 단추),
// [할 일로][업무 노트에][가족 노트에] · [일정으로][다른 노트에]는 그 줄 ⋯ 메뉴 — 업데이트 줄은 basket.js 줄 메뉴.
import {openRowMenuOn} from './finger.mjs'; // PCM2: 넓은 화면은 줄 ⋯ 없음 — 우클릭·꾹 누르기
const MENU = new Set(['task', 'event', 'note', 'note-work', 'note-family']);
const BASKET = {task: 'task', event: 'event', note: 'to-note', 'note-work': 'note-work', 'note-family': 'note-family'};
export async function pressRowAct(page, row, act) {
  if (!MENU.has(act)) { await row.locator(`[data-nbx-act="${act}"]`).click(); return; }
  await openRowMenuOn(row,'.nbx-more');
  const update = String(await row.getAttribute('data-nbx-row')).startsWith('u:');
  await page.locator(update ? `#basketRowMenu [data-basket-row-act="${BASKET[act]}"]` : `#forgetRowMenu [data-nbx-menu-act="${act}"]`).click();
}
