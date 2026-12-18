// STD-C12 메뉴는 내부 스크롤 없이 한 번에 다 보인다(2026-12-04 사용자 "우클릭 메뉴 스크롤 만들지 말고 걍 한 번에 다 보여줘요").
// 공용 줄 메뉴(anchored-menu.js)를 낮은 창(PC 높이 600·폰 412×600)에서 줄 아래 끝 가까이에서 열어도 스크롤 막대가 없고
// 모든 항목이 창 안에 들어온다. 화면 표는 helpers/row-menu-screens.mjs SCREENS(가짜 서버만).
import { test, expect } from '@playwright/test';
import { SCREENS, SCREEN_MENUS, MENUS as ROW_MENUS } from './helpers/row-menu-screens.mjs';

const MENUS = `${ROW_MENUS}, .od-link-menu`;

// RC1-04 메뉴는 구분선 빼고 8줄 안쪽(요청 #4207). 2026-12-17 재 보니 아래 4곳이 넘는다(고침은 메뉴 전수 조사 5절 가·나·다 차례, 요청 #3791 줄 — 이 줄에서 지운다).
const MAX_LINES = 8;
const OVER_8 = {
  '업무 자료 폴더 · 자료 줄 PC 1280×600': 11, '업무 자료 폴더 · 자료 줄 폰 412×600': 12,
  '파일 PC 1280×600': 13, '파일 폰 412×600': 13,
  '노트 PC 1280×600': 11, '노트 폰 412×600': 11,
  '노트 · 노트 줄 PC 1280×600': 10, '노트 · 노트 줄 폰 412×600': 10,
};

const state = page => page.locator(MENUS).filter({ visible: true }).first().evaluate(box => {
  const r = box.getBoundingClientRect(), b = [...box.querySelectorAll('button')].filter(x => x.checkVisibility());
  const last = b.at(-1)?.getBoundingClientRect();
  return { scroll: box.scrollHeight - box.clientHeight, top: r.top, bottom: r.bottom, vh: innerHeight, items: b.length, lastBottom: last?.bottom ?? 0, lastTop: last?.top ?? 0 };
});
const fits = s => { expect(s.scroll, '안쪽 스크롤 없음').toBeLessThanOrEqual(1); expect(s.top).toBeGreaterThanOrEqual(0); expect(s.bottom).toBeLessThanOrEqual(s.vh + 0.5); expect(s.lastBottom, '끝 항목이 보임').toBeLessThanOrEqual(s.vh); };

for (const [name, open, opt] of [...SCREENS, ...SCREEN_MENUS]) {
  for (const [label, width, touch] of [['PC 1280×600', 1280, false], ['폰 412×600', 412, true]]) {
    test.describe(`${name} ${label}`, () => {
      test.use({ hasTouch: touch, isMobile: touch });
      test('메뉴가 스크롤 없이 한 번에 다 보인다', async ({ page }) => {
        const screen = await open(page, width);
        await page.setViewportSize({ width, height: 600 });
        const mouse = !touch && opt?.rowOnly;
        const target = page.locator(`${screen.root} ${mouse ? screen.row : screen.pick}`).filter({ visible: true }).last();
        await expect(target).toBeVisible();
        // 줄이 창 아래쪽에 오도록 밀어 둔 뒤(메뉴가 아래로 못 열리는 자리) 연다.
        await target.evaluate(el => el.scrollIntoView({ block: 'end' }));
        if (mouse) await target.click({ button: 'right', position: { x: 12, y: 8 } });
        else if (!touch) await target.click();
        else await target.tap();
        await expect.poll(() => page.locator(MENUS).filter({ visible: true }).count()).toBeGreaterThan(0);
        const st = await state(page);
        fits(st);
        // RC1-04: 구분선 빼고 8줄 안쪽. 화면 표(SCREENS·SCREEN_MENUS) 전체에 걸린다(opt.maxLines로 더 좁힐 수 있음).
        // 이미 8줄을 넘는 메뉴는 OVER_8 기준선까지만 허용한다(늘리기 금지, 줄이면 숫자를 줄이고 8 이하가 되면 지운다 — px 기준선과 같은 방식).
        const base = OVER_8[`${name} ${label}`];
        if (base !== undefined) expect(st.items, `메뉴 ${base}줄 기준선 — 줄었으면 OVER_8 숫자를 고치고, 8 이하면 그 줄을 지운다`).toBe(base);
        else expect(st.items, `메뉴 ${opt?.maxLines ?? MAX_LINES}줄 안쪽`).toBeLessThanOrEqual(opt?.maxLines ?? MAX_LINES);
        expect(screen.errors).toEqual([]);
      });
    });
  }
}
