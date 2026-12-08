// V90-IC1(2026-12-08 사용자 결정 "가", docs/design/approved/editor-list-icons.html): 편집줄 글머리·번호·할 일 단추 = 가로 줄 없이 표시 하나만 크게(18px),
// 눌림·펼침 = 진한 바탕 + 진한 아이콘(토큰 --kptu-primary-pressed·-ink), 테두리는 키보드 초점(:focus-visible)일 때만.
// 실제 앱 CSS 전부를 불러온 노트 편집기에서 본다(helpers/real-note-editor.mjs). PC 1280은 마우스, 폰 412는 터치.
import {test, expect} from '@playwright/test';
import {openRealNoteEditor, edBar} from './helpers/real-note-editor.mjs';
import {edCmd} from './helpers/ed-tools.mjs';

const MARKS = {bullet: ['circle'], ordered: ['path'], check: ['rect']};
const LIST_BTN = ['bullet', 'ordered', 'check'];

// 계산된 색(rgb()·color(srgb …) 어느 모양이든)을 [r,g,b] 정수로 바꿔 비교한다.
async function rgbOf(page, color) {
  return page.evaluate(c => {
    const cv = document.createElement('canvas'); cv.width = cv.height = 1;
    const g = cv.getContext('2d', {willReadFrequently: true}); g.fillStyle = '#000'; g.fillStyle = c; g.fillRect(0, 0, 1, 1);
    return [...g.getImageData(0, 0, 1, 1).data].slice(0, 3);
  }, color);
}
const lum = ([r, g, b]) => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const style = (loc, ...props) => loc.evaluate((el, ps) => { const c = getComputedStyle(el); return Object.fromEntries(ps.map(p => [p, c[p]])); }, props);
const hasRing = async loc => { const s = await style(loc, 'outlineStyle', 'outlineWidth'); return s.outlineStyle !== 'none' && s.outlineWidth !== '0px'; };
const anyRing = page => page.evaluate(() => [...document.querySelectorAll('[data-note-detail] .ed-bar button')].filter(b => { const c = getComputedStyle(b); return c.outlineStyle !== 'none' && c.outlineWidth !== '0px'; }).map(b => b.dataset.edCmd));

// 눌림(켜짐·펼침) 단추: 바탕이 줄 바탕과 구분되고(1.2:1 이상), 아이콘은 그 바탕 위에서 잘 보인다(4.5:1 이상). 색은 토큰 그대로.
async function expectPressedLook(page, b, label) {
  const bar = await style(edBar(page), 'backgroundColor');
  const now = await style(b, 'backgroundColor', 'color');
  const tok = await page.evaluate(() => { const c = getComputedStyle(document.documentElement); return [c.getPropertyValue('--kptu-primary-pressed').trim(), c.getPropertyValue('--kptu-primary-pressed-ink').trim()]; });
  expect(tok[0] && tok[1], '눌림 토큰이 정의돼 있다').toBeTruthy();
  const [bg, ink, surface, tokBg, tokInk] = await Promise.all([rgbOf(page, now.backgroundColor), rgbOf(page, now.color), rgbOf(page, bar.backgroundColor), rgbOf(page, tok[0]), rgbOf(page, tok[1])]);
  expect(bg, `${label} 바탕 = 토큰`).toEqual(tokBg);
  expect(ink, `${label} 아이콘 = 토큰`).toEqual(tokInk);
  expect(ratio(bg, surface), `${label} 눌림 바탕 ↔ 줄 바탕 대비`).toBeGreaterThanOrEqual(1.2);
  expect(ratio(ink, bg), `${label} 아이콘 ↔ 눌림 바탕 대비`).toBeGreaterThanOrEqual(4.5);
}

test.describe('PC 1280 마우스', () => {
  test.use({viewport: {width: 1280, height: 900}});

  test('글머리·번호·할 일 단추: 아이콘 18px · 표시 하나뿐(가로 줄 없음) · 다른 단추 크기 그대로', async ({page}) => {
    await openRealNoteEditor(page, 1280);
    const row = edBar(page).locator('.ed-tools > button:visible');
    await expect.poll(() => row.count()).toBeGreaterThan(5);
    for (const cmd of LIST_BTN) {
      const svg = edBar(page).locator(`.ed-tools > [data-ed-cmd="${cmd}"] .ed-wide-ic svg`);
      const box = await svg.boundingBox();
      expect([Math.round(box.width), Math.round(box.height)], `${cmd} 아이콘 크기`).toEqual([18, 18]);
      const kids = await svg.evaluate(s => [...s.children].map(k => k.tagName.toLowerCase()));
      expect(kids, `${cmd} 구성(표시 하나, text·줄 없음)`).toEqual(MARKS[cmd]);
    }
    // 번호의 1은 선 하나로 그린 그림이고(글꼴을 타지 않음) 가로로 긴 줄 모양이 아니다.
    const d = await edBar(page).locator('.ed-tools > [data-ed-cmd="ordered"] svg path').getAttribute('d');
    expect(d).toMatch(/^M[\d. ]+l[\d. -]+v[\d. ]+M[\d. ]+h[\d. ]+$/);
    // 같은 줄의 다른 그림 단추는 16px 그대로(표·사진·링크).
    for (const cmd of ['table', 'photo', 'link']) {
      const box = await edBar(page).locator(`.ed-tools > [data-ed-cmd="${cmd}"] svg`).first().boundingBox();
      expect(Math.round(box.width), `${cmd} 아이콘`).toBe(16);
    }
  });

  test('글머리를 켠 줄: 단추 눌림 바탕이 줄 바탕과 구분되고 아이콘이 진하다', async ({page}) => {
    await openRealNoteEditor(page, 1280);
    const bullet = edBar(page).locator('.ed-tools > [data-ed-cmd="bullet"]');
    await bullet.click(); // 펼침 목록 열림 = 펼침 표시
    await expect(bullet).toHaveAttribute('aria-expanded', 'true');
    await expectPressedLook(page, bullet, '글머리 ▾ 펼침');
    // 목록의 첫 모양을 골라 글머리 줄이 되면 단추가 눌림(aria-pressed)으로 남는다.
    await edBar(page).locator('.ed-list-menu button[data-ed-list-marker]').first().click();
    await expect(bullet).toHaveAttribute('aria-pressed', 'true');
    await expectPressedLook(page, bullet, '글머리 켜짐');
    // 켜지지 않은 이웃 단추는 바탕이 투명하다.
    expect((await style(edBar(page).locator('.ed-tools > [data-ed-cmd="check"]'), 'backgroundColor')).backgroundColor).toBe('rgba(0, 0, 0, 0)');
  });

  test('마우스로 누르면 테두리 없음, 키보드 초점이면 테두리, 키보드 초점인 단추를 마우스로 눌러도 테두리가 남지 않는다', async ({page}) => {
    await openRealNoteEditor(page, 1280);
    const row = edBar(page).locator('.ed-tools > button:visible');
    await expect.poll(() => row.count()).toBeGreaterThan(5);
    const ordered = edBar(page).locator('.ed-tools > [data-ed-cmd="ordered"]');
    // ① 마우스: 본문 초점에서 누름 · 본문 밖(초점이 단추로 옮겨 가는 경우)에서 누름 — 모두 테두리 없음.
    await ordered.click();
    expect(await anyRing(page), '마우스 누름(본문 초점)').toEqual([]);
    await page.keyboard.press('Escape');
    await page.mouse.click(5, 5);
    await ordered.click();
    expect(await anyRing(page), '마우스 누름(본문 밖)').toEqual([]);
    // ② 키보드: Alt+F10으로 줄에 들어가 ←→로 번호 단추까지 가면 테두리(2px)가 있다.
    await page.mouse.click(5, 5);
    await page.locator('[data-note-detail] .ed-input').first().click();
    await page.keyboard.press('Alt+F10');
    for (let i = 0; i < 8 && (await page.evaluate(() => document.activeElement.dataset.edCmd)) !== 'ordered'; i++) await page.keyboard.press('ArrowRight');
    await expect(ordered).toBeFocused();
    expect(await hasRing(ordered), '키보드 초점').toBe(true);
    expect((await style(ordered, 'outlineWidth')).outlineWidth).toBe('2px');
    // ③ 원인 재현(고치기 전 실패): 이미 키보드 초점인 번호 단추를 마우스로 누르면 테두리가 사라진다.
    await ordered.click();
    expect(await anyRing(page), '키보드 초점 단추를 마우스로 누른 뒤').toEqual([]);
  });
});

test.describe('폰 412 터치', () => {
  test.use({viewport: {width: 412, height: 900}, hasTouch: true, isMobile: true});

  test('폰: 글머리·번호는 [문단 ▾] 목록 안 글자 줄(줄 위 아이콘 안 그림) · 탭해도 테두리 없고, 눌린 줄 단추는 진한 바탕', async ({page}) => {
    await openRealNoteEditor(page, 412);
    const bar = edBar(page);
    const para = bar.locator('.ed-tools > [data-ed-cmd="gPara"]');
    await para.tap();
    await expect(para).toHaveAttribute('aria-expanded', 'true');
    // 목록 안 글머리·번호 줄은 글자이고, 줄 위 아이콘(.ed-wide-ic)은 폰에서 그리지 않는다.
    for (const cmd of ['bullet', 'ordered']) {
      const row = bar.locator(`.ed-pop:not([hidden]) [data-ed-cmd="${cmd}"]`);
      await expect(row).toBeVisible();
      await expect(row.locator('.ed-wide-ic')).toBeHidden();
    }
    expect(await anyRing(page), '손가락으로 누른 뒤 테두리').toEqual([]);
    await expectPressedLook(page, para, '폰 [문단 ▾] 펼침');
    // 굵게(켜짐 = aria-pressed)도 같은 진한 바탕.
    await para.tap();
    await page.locator('[data-note-detail] .ed-input').first().click();
    await bar.locator('.ed-tools > [data-ed-cmd="strong"]').tap();
    await expect(bar.locator('.ed-tools > [data-ed-cmd="strong"]')).toHaveAttribute('aria-pressed', 'true');
    await expectPressedLook(page, bar.locator('.ed-tools > [data-ed-cmd="strong"]'), '폰 굵게 켜짐');
    expect(await anyRing(page), '굵게를 누른 뒤 테두리').toEqual([]);
  });
});
