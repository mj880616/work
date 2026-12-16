// NSP1: 손가락으로 위아래로 미는 스크롤. 브라우저 입력 단계에 실제 손가락 이벤트(CDP Input.dispatchTouchEvent)를 넣어,
// 화면 JS의 손짓(좌우 밀기·당겨서 새로고침)과 브라우저 터치 스크롤(스크롤 이어 넘기기·overscroll-behavior)이 사람 손가락과 같게 돈다.
// dy > 0 = 내용을 아래로 더 보기(손가락은 위로 민다). 천천히 끌고 잠깐 멈춘 뒤 떼서 관성(fling)은 거의 없다.
export async function fingerScroll(page, { x, y, dy, dx = 0, steps = 20 }) {
  const cdp = await page.context().newCDPSession(page);
  const tp = (px, py) => [{ x: Math.round(px), y: Math.round(py), id: 0 }];
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: tp(x, y) });
    for (let i = 1; i <= steps; i++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: tp(x - dx * i / steps, y - dy * i / steps) });
      await page.waitForTimeout(16);
    }
    await page.waitForTimeout(120);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally { await cdp.detach(); }
}
