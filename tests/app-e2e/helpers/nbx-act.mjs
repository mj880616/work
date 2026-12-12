// 잊지 말기 줄 버튼 누르기. FORGET-줄단추정리(2026-11-29 사용자 결정): 줄에는 모든 폭에서 [이미 함][참고함][무시] ⋯(상대 약속 줄은 제 단추).
// MU2-2 FORGET-보낼곳(2026-12-08 사용자 결정): ⋯ = [할 일로][보낼 곳…] …, [업무 노트에][가족 노트에][일정으로][다른 노트에](업데이트 줄 [노트로])는
// [보낼 곳…] 하위 창(공용 고르기 창 #forgetSendSheet) 안 — 업데이트 줄의 ⋯는 basket.js 줄 메뉴(같은 표).
import {openRowMenuOn} from './finger.mjs'; // PCM2: 넓은 화면은 줄 ⋯ 없음 — 우클릭·꾹 누르기
const MENU = new Set(['task', 'event', 'note', 'note-work', 'note-family']);
const BASKET = {task: 'task', event: 'event', note: 'to-note', 'note-work': 'note-work', 'note-family': 'note-family'};
export const sendSheet = page => page.locator('#forgetSendSheet');
export async function pressRowAct(page, row, act) {
  if (!MENU.has(act)) { await row.locator(`[data-nbx-act="${act}"]`).click(); return; }
  await openRowMenuOn(row,'.nbx-more');
  const update = String(await row.getAttribute('data-nbx-row')).startsWith('u:'), a = update ? BASKET[act] : act;
  const item = name => page.locator(update ? `#basketRowMenu [data-basket-row-act="${name}"]` : `#forgetRowMenu [data-nbx-menu-act="${name}"]`);
  if (a === 'task') { await item('task').click(); return; }
  await item('send').click();
  await sendSheet(page).locator(`[data-nbx-send="${a}"]`).click();
}
