// 재발 방지 점검표 RC1-06(docs/design/regression-checklist.md, 요청 #4207): 메뉴 모양은 하나 — 모든 줄 메뉴에서
// 구분선은 메뉴 맨 위·맨 아래에 오지 않고(한 줄짜리 메뉴엔 맨 위 구분선 없음), 두 줄 겹치지 않으며, 한 메뉴 안 구분선 모양(두께·색)이 같다.
// RC12-05: 메뉴 항목 이름 끝에 ▾·▼·›·▸가 붙지 않는다.
// RC1-06 [삭제] 경고색: 모든 줄 메뉴에서 지우기 항목([삭제]·[휴지통으로]·[영구 삭제] 등) 글자는 경고색(--kptu-danger)이다(이슈 #4207 고침 줄, 2026-12-16).
// 기준: standard-interactions.md 19절 MN, design-decisions 'UI-메뉴창정리'.
// 화면 표는 helpers/row-menu-screens.mjs SCREENS(가짜 서버만, menu-no-scroll.spec.mjs와 같은 열기).
import { test, expect } from '@playwright/test';
import { SCREENS, SCREEN_MENUS, MENUS } from './helpers/row-menu-screens.mjs';

// 떠 있는 메뉴 판 하나를 읽는다: 보이는 자식 차례(단추/구분선)와 구분선 모양.
const look = page => page.locator(MENUS).filter({ visible: true }).first().evaluate(box => {
  const vis = el => el.checkVisibility() && el.getBoundingClientRect().height > 0;
  // 구분선은 두 가지로 그린다: <hr role="separator"> 한 줄, 또는 단추 위 테두리(.row-menu-sep). 둘 다 '구분선'으로 센다.
  const isSep = el => el.matches('hr, [role="separator"]');
  const topLine = el => !isSep(el) && parseFloat(getComputedStyle(el).borderTopWidth) > 0;
  const leaves = [...box.querySelectorAll('button, hr, [role="separator"]')].filter(el => vis(el) && !el.parentElement.closest('button'));
  const order = leaves.flatMap(el => (isSep(el) ? ['sep'] : topLine(el) ? ['sep', 'btn'] : ['btn']));
  // 구분선 모양 = 보이는 선 두께·색. hr은 위 테두리(없으면 높이·바탕), 단추 위 테두리는 그 테두리.
  const seps = leaves.filter(el => isSep(el) || topLine(el)).map(el => {
    const s = getComputedStyle(el);
    if (parseFloat(s.borderTopWidth) > 0) return `${s.borderTopWidth} ${s.borderTopColor}`;
    return `${Math.round(el.getBoundingClientRect().height)}px ${s.backgroundColor}`;
  });
    const labels = leaves.filter(el => !isSep(el)).map(el => el.textContent.replace(/\s+/g, ' ').trim());
  // RC1-06: 경고색 = 메뉴 안에서 var(--kptu-danger)를 실제로 풀어 본 색(테마마다 값이 달라 글자로 비교하지 않음).
  const probe = document.createElement('span');
  probe.style.color = 'var(--kptu-danger)';
  box.appendChild(probe);
  const danger = getComputedStyle(probe).color;
  probe.remove();
  const removes = leaves.filter(el => !isSep(el) && /삭제|휴지통으로/.test(el.textContent) && !/취소|되살리/.test(el.textContent))
    .map(el => ({ label: el.textContent.replace(/\s+/g, ' ').trim(), color: getComputedStyle(el).color }));
  return { order, seps, labels, danger, removes };
});

// sheet = 항목이 하나뿐이라 메뉴 없이 공용 고르기 창이 바로 열리는 줄(잊지 말기 [보낼 곳]) — 메뉴 구분선 규칙 대상이 아니다(고르기 창은 줄마다 선).
for (const [name, open, opt] of [...SCREENS, ...SCREEN_MENUS].filter(([, , o]) => !o?.sheet)) {
  for (const [label, width, touch] of [['PC 1280', 1280, false], ['폰 412', 412, true]]) {
    test.describe(`${name} ${label}`, () => {
      test.use({ hasTouch: touch, isMobile: touch });
      test('RC1-06·RC12-05 구분선이 맨 위·맨 아래에 없고 겹치지 않으며 모양이 같다, [삭제]는 경고색, 항목 이름에 ▾·› 없음', async ({ page }) => {
        const screen = await open(page, width);
        const mouse = !touch && opt?.rowOnly;
        const target = page.locator(`${screen.root} ${mouse ? screen.row : screen.pick}`).filter({ visible: true }).first();
        await expect(target).toBeVisible();
        if (mouse) await target.click({ button: 'right', position: { x: 12, y: 8 } });
        else if (!touch) await target.click();
        else await target.tap();
        await expect.poll(() => page.locator(MENUS).filter({ visible: true }).count()).toBeGreaterThan(0);
        const s = await look(page);
        expect(s.order.length, '메뉴에 항목이 있다').toBeGreaterThan(0);
        expect(s.order[0], '맨 위는 구분선이 아니다').toBe('btn');
        expect(s.order.at(-1), '맨 아래는 구분선이 아니다').toBe('btn');
        expect(s.order.join(','), '구분선 두 개가 붙어 있지 않다').not.toContain('sep,sep');
        expect(new Set(s.seps).size, `구분선 모양이 하나 ${JSON.stringify(s.seps)}`).toBeLessThanOrEqual(1);
        // RC12-05: 메뉴 안 단추 이름에 펼침 기호(▾·▼)나 옛 하위 창 표시(›·▸)가 붙어 보이지 않는다(하위 창 표시는 '…' 하나, MN4).
        for (const t of s.labels) expect(t, `메뉴 항목 '${t}'`).not.toMatch(/[▾▼›▸]/);
        // RC1-06: 지우기 항목 글자는 경고색.
        for (const r of s.removes) expect(r.color, `지우기 항목 '${r.label}' 글자색 = 경고색`).toBe(s.danger);
        expect(screen.errors).toEqual([]);
      });
    });
  }
}
