// ED③ 업데이트: the update's big window (#edWindow, app/update-window.js). QUICK-입력정리(2026-11-28): [+ 추가] no longer lists it, and
// SHARE-노트로(2026-11-28) removed the phone widget [업데이트] cell; the window still opens through window.KPTUQuickWrite.open('update').
// - openWriteFromEntry: that same entrance (nothing else is faked) and waits for the new editor.
export async function openWriteFromEntry(page,width){
  // Below 761px the old way went through the basket screen first, and callers expect to start from there.
  if(width<761&&await page.evaluate(()=>window.KPTURouter.current)!=='basket'){await page.evaluate(()=>window.KPTURouter.go('basket'));await page.locator('#basketView [data-basket-list]').waitFor();}
  // The old ⤢ press scrolled the page to the input (callers that scrolled first relied on that); the menu press does not, so go to the top.
  if(width<761)await page.evaluate(()=>window.scrollTo(0,0));
  // STAB-main간헐(#4112): 열기는 걸기만 하고 바로 돌아온다(약속을 이 호출에 붙잡지 않음). 붙잡으면 앞 창이 닫히며 걸어 둔 뒤로가기가 막 끝난 직후
  // 새 창의 기록 밀어넣기(pushState)와 겹칠 때, CI 브라우저가 이 호출을 'Execution context was destroyed'로 끊었다(문서는 그대로, 창도 정상).
  // 창이 열렸는지는 아래 편집기 기다리기가 보고, 열기 실패는 앱이 알림·콘솔 오류로 남긴다(시험들이 보는 오류 목록에 잡힘).
  await page.evaluate(()=>{void window.KPTUQuickWrite.open('update');});// no scroll-into-view: callers may test the scroll position
  await page.locator('#edWindow .ed-window-body .ProseMirror').waitFor();
}
