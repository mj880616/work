// DANGER125 · RC1-06: 지우기 계열 항목은 어느 메뉴 상자에서나 경고색 한 규칙(--kptu-danger)으로 칠해진다 — 메뉴 상자 종류 × 지우기 글자 클래스 표.
// 상자마다 단추 글자색 규칙이 따로 있어 한 곳이 다른 곳을 덮던 일(교섭 건 [삭제])을 구조로 막는다. 가짜 서버만, 밝은·어두운 모드, 폰 412·PC 1280.
import { test, expect } from '@playwright/test';
import { openHome } from './helpers/home-entry.mjs';

const DANGER = ['basket-menu-danger', 'feed-menu-danger', 'gt-menu-danger', 'lu-menu-danger', 'rb-menu-danger', 'diary-menu-danger', 'ql-menu-danger', 'task-inline-danger', 'ps3-record-danger', 'od-link-danger', 'basket-link-danger'];
// [이름, 상자 class, 단추 class] — role="group"은 공용 createAnchoredMenu 상자와 같다.
const BOXES = [
  ['공용 ⋯·우클릭 메뉴(basket-link-menu) 일반 단추', 'basket-link-menu', ''],
  ['공용 ⋯·우클릭 메뉴(basket-link-menu) 글자 단추(row-act)', 'basket-link-menu', 'row-act'],
  ['교섭 건 메뉴(basket-link-menu bg-row-menu)', 'basket-link-menu bg-row-menu', 'row-act'],
  ['폴더 안 메뉴(basket-link-menu lu-folder-menu)', 'basket-link-menu lu-folder-menu', ''],
];
for (const [label, width, touch] of [['PC 1280', 1280, false], ['폰 412', 412, true]]) {
  for (const scheme of ['light', 'dark']) {
    test.describe(`${label} ${scheme}`, () => {
      test.use({ hasTouch: touch, isMobile: touch });
      test('모든 메뉴 상자 × 지우기 클래스: 글자 경고색·구분선 직각', async ({ page }) => {
        await page.emulateMedia({ colorScheme: scheme });
        await page.setViewportSize({ width, height: 900 });
        const errors = [];
        page.on('pageerror', e => errors.push(e.message));
        await openHome(page);
        const rows = await page.evaluate(({ BOXES, DANGER }) => {
          const out = [];
          const probe = document.createElement('span'); probe.style.color = 'var(--kptu-danger)'; document.body.appendChild(probe);
          const danger = getComputedStyle(probe).color; probe.remove();
          for (const [name, boxCls, btnCls] of BOXES) for (const d of DANGER) {
            const box = document.createElement('div');
            box.className = boxCls; box.setAttribute('role', 'group'); box.style.cssText = 'position:fixed;left:8px;top:8px;visibility:hidden';
            box.innerHTML = `<button type="button" class="${btnCls}">열기</button><button type="button" class="${btnCls} ${d}">삭제</button>`;
            document.body.appendChild(box);
            const b = box.querySelector('button:last-child'), s = getComputedStyle(b);
            const hrBox = box.cloneNode(true); hrBox.querySelector('button:last-child').before(Object.assign(document.createElement('hr'), { className: 'lu-menu-sep' })); document.body.appendChild(hrBox);
            const hrTop = parseFloat(getComputedStyle(hrBox.querySelector('button:last-child')).borderTopWidth); hrBox.remove();
            out.push({ hrTop, name: `${name} · .${d}`, color: s.color, danger, top: parseFloat(s.borderTopWidth), tl: s.borderTopLeftRadius, tr: s.borderTopRightRadius, shadow: s.boxShadow });
            box.remove();
          }
          return out;
        }, { BOXES, DANGER });
        expect(rows.length).toBe(BOXES.length * DANGER.length);
        for (const r of rows) {
          expect(r.color, `${r.name} 글자색 = 경고색`).toBe(r.danger);
          expect(r.top, `${r.name} 위 구분선`).toBeGreaterThan(0);
          expect(r.hrTop, `${r.name} 앞에 <hr> 구분선이 있으면 선을 겹쳐 그리지 않는다`).toBe(0);
          expect([r.tl, r.tr], `${r.name} 구분선 위 모서리 직각`).toEqual(['0px', '0px']);
          expect(r.shadow, `${r.name} 안쪽 그림자 구분선 없음`).toBe('none');
        }
        expect(errors).toEqual([]);
      });
    });
  }
}
