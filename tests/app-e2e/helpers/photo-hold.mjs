// STAB108b 사진 칸 꾹 누르기(마우스) 공용 도움 함수. 일곱 사진 시험에 복사돼 있던 hold(boundingBox → 바로 누르기)를 한 곳으로 모았다.
// 원인 후보(CI 간헐 실패, 로컬 재현 못 함): 칸이 보인다(toBeVisible)는 것은 자리가 확정됐다는 뜻이 아니다. 자리를 잰 뒤 누르기 전에 격자가 밀리면
// 누름이 칸이 아닌 곳(머리 줄·빈 자리)에 닿아 앱은 꾹 누르기를 시작하지 않고(선택 '0개'), 시험은 5초 뒤에야 모호하게 실패했다.
// 그래서 (1) 같은 자리·같은 크기가 연속 세 프레임 이어지고 그 한가운데 맨 위 요소가 그 칸(안)일 때만 누르고,
// (2) 누른 순간 pointerdown이 실제로 그 칸(요소 안)에 닿았는지 확인해, 닿지 않았으면 닿은 곳을 적어 바로 실패시킨다(원인이 보이게).
export async function holdCell(page, locator, ms = 700) {
  const at = await locator.evaluate(el => new Promise((resolve, reject) => {
    const t0 = performance.now();
    let last = '', same = 0;
    const tick = () => {
      const b = el.isConnected ? el.getBoundingClientRect() : null;
      const key = b ? [b.x, b.y, b.width, b.height, window.scrollX, window.scrollY].join(',') : '';
      if (b && b.width > 0 && b.height > 0) {
        same = key === last ? same + 1 : 1;
        const x = b.x + b.width / 2, y = b.y + b.height / 2, hit = document.elementFromPoint(x, y);
        if (same >= 3 && hit && (hit === el || el.contains(hit))) return resolve({ x, y });
      } else same = 0;
      last = key;
      if (performance.now() - t0 > 8000) return reject(new Error(`꾹 누를 칸이 자리를 잡지 못함(같은 자리 ${same}프레임)`));
      requestAnimationFrame(tick);
    };
    tick();
  }));
  await locator.evaluate(el => {
    window.__holdDown = null;
    window.addEventListener('pointerdown', e => {
      const t = e.target;
      window.__holdDown = { inside: el.contains(t), target: `${t.tagName}${t.className ? '.' + String(t.className).split(' ')[0] : ''}`, type: e.pointerType };
    }, { capture: true, once: true });
  });
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  const down = await page.evaluate(() => window.__holdDown);
  await page.waitForTimeout(ms);
  await page.mouse.up();
  if (!down || !down.inside) throw new Error(`꾹 누름이 그 칸에 닿지 않음: ${down ? `닿은 곳 ${down.target}(${down.type})` : 'pointerdown 자체가 안 옴(위에 덮은 것이 먹음)'}`);
}
