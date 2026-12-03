import {expect} from '@playwright/test';
// UI-이름고치기단추(S69-100, 요청함 11/25 '저장 버튼만 미세하게 디자인이 다른'): 파일 이름 고치는 칸(app/file-rename.js)의
// [이름 추천 받기][저장][취소]는 공용 ② 작은 버튼(button.secondary) 한 모양 — 높이·테두리·바탕·모서리·글자 크기·굵기·색이 셋 모두 같다.
const LOOK = ['height', 'borderTopWidth', 'borderTopStyle', 'borderTopColor', 'borderRadius', 'backgroundColor', 'color', 'fontSize', 'fontWeight', 'paddingLeft'];
export async function readRenameButtons(scope) {
  const acts = scope.locator('.fr-acts');
  await expect(acts.locator('button')).toHaveText(['이름 추천 받기', '저장', '취소']);
  return acts.locator('button').evaluateAll((bs, keys) => bs.map(b => {
    const c = getComputedStyle(b), out = {text: b.textContent, secondary: b.classList.contains('secondary')};
    for (const k of keys) out[k] = c[k];
    return out;
  }), LOOK);
}
export async function expectRenameButtonsOneLook(scope) {
  const [ai, save, cancel] = await readRenameButtons(scope);
  for (const b of [ai, save, cancel]) {
    expect(b.secondary, b.text).toBe(true);
    for (const k of LOOK) expect(b[k], `${b.text} ${k}`).toBe(ai[k]);
  }
  // 보이는 얇은 회색 선(투명·바탕색이 아님), 공용 작은 버튼 높이
  expect(ai.borderTopStyle).toBe('solid');
  expect(ai.borderTopColor).not.toBe('rgba(0, 0, 0, 0)');
  expect(ai.borderTopColor).not.toBe(ai.backgroundColor);
  const compact = await scope.evaluate(el => getComputedStyle(el).getPropertyValue('--ds-compact-height').trim());
  expect(ai.height).toBe(compact);
}

// UI-이름고치기칸넘침(요청함 12/3 '수정 버튼이 칸을 넘어간당'): 이름 고치는 칸(.fr-box)과 그 안 [이름 추천 받기][저장][취소]는
// 어느 폭에서도 부모 칸(카드·줄) 오른쪽 선 안에 있다. 폭이 좁으면 단추 묶음이 입력칸 아래 줄로 내려오고, 넓으면 한 줄.
// 부모 사슬 중 끊는 상자(overflow가 visible이 아닌)까지, 또는 8단계까지 오른쪽 선을 넘지 않는지 본다.
export async function expectRenameBoxInside(scope, {minLeft = 0} = {}) {
  const box = scope.locator('.fr-box').first();
  await expect(box.locator('.fr-acts button:visible').last()).toBeVisible();
  const r = await box.evaluate((el, min) => {
    const rect = n => n.getBoundingClientRect();
    const out = {viewport: innerWidth, over: [], buttons: [], left: rect(el).left, min};
    const b = rect(el);
    for (const bt of el.querySelectorAll('.fr-acts button')) { if (bt.offsetParent) out.buttons.push(Math.round(rect(bt).right - b.right)); }
    let p = getComputedStyle(el).position === 'absolute' ? null : el.parentElement; // 떠 있는 판(일정 사진 이름 칸)은 부모 칸 대신 화면 안만 본다
    for (let i = 0; i < 8 && p && p !== document.body; i++, p = p.parentElement) {
      const c = getComputedStyle(p);
      const pr = rect(p);
      if (pr.width && b.right > pr.right + 1) out.over.push(`${p.tagName}.${String(p.className).split(' ')[0]} 오른쪽 ${Math.round(pr.right)} < 칸 ${Math.round(b.right)}`);
      if (c.overflowX !== 'visible') break;
    }
    out.right = b.right;
    return out;
  }, minLeft);
  expect(r.over, '부모 칸 밖으로 나감').toEqual([]);
  expect(r.right, '화면 오른쪽 밖').toBeLessThanOrEqual(r.viewport + 0.5);
  for (const d of r.buttons) expect(d, '단추가 이름 고치는 칸 밖').toBeLessThanOrEqual(1);
}
