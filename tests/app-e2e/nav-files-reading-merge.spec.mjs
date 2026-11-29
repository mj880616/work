import { test, expect } from '@playwright/test';
import { openHome } from './helpers/home-entry.mjs';

// NAV-파일·읽기합침(2026-11-28 19:54·19:55, 2026-11-29 07:21·07:22 사용자 결정):
// - 메뉴 [파일] 한 칸, 그 아래 하위 줄 [업무 자료](옛 자료실). 메뉴 [읽기] 한 칸, 그 아래 [읽을 거리][저장한 글][아스날].
// - PC는 왼쪽 메뉴 칸 아래 하위 줄(일정 아래 달력·할 일·하루 기록과 같은 부품), 폰은 그 화면 맨 위 하위 탭 줄(공용 보기 바꾸기).
// - 통화·텔레그램 소식은 메뉴 칸이 아니라 내 프로필(계정) 메뉴 안 줄. 운영자 기능(읽을 거리·아스날·통화·텔레그램)은 서버 기능 목록에 있을 때만 줄이 있다.
// - 화면 내용·주소는 그대로이고 들어가는 길과 이름만 바뀌었다. 옛 주소·저장된 메뉴 구성(옛 칸)은 새 자리로 이어진다. 가짜 서버·합성 자료만 쓴다(openHome).

const SHEET = '#mobileMenu .mobile-menu-panel nav[aria-label="더 보기"]';
const PANEL = { files: '#filesView', library: '#libraryView', outside: '#outsideView', reading: '#readingView', arsenal: '#arsenalView', calls: '#callsView', telegram: '#telegramView' };
const GONE = ['자료실', '저장한 글', '읽을 거리', '아스날', '통화', '텔레그램 소식'];
const view = page => page.evaluate(() => window.KPTURouter?.current);
const texts = async loc => (await loc.allTextContents()).map(t => t.trim());
const pcHead = (page, id) => page.locator(`#appView > .app-nav .nav-btn[data-menu-id="${id}"]`);
const pcSubs = (page, id) => page.locator(`#appView > .app-nav [data-nav-sub="${id}"] .nav-sub-btn`);
const strip = (page, v) => page.locator(`${PANEL[v]} [data-menu-sub-tabs]`);
// FILES-머리한줄: [파일]·[업무 자료] 탭 줄은 좁으면 짧은 이름('업무'·'브리핑')을 보이고 읽기 이름은 긴 이름 — 이름은 읽기 이름으로 본다(글꼴 폭에 따라 다름).
const tabNames = loc => loc.locator('button').evaluateAll(xs => xs.map(x => x.getAttribute('aria-label') || x.textContent.trim()));

async function expectView(page, v) {
  await expect.poll(() => view(page), { timeout: 15000 }).toBe(v);
  await expect(page.locator(PANEL[v])).toBeVisible();
}
async function menuNames(page, width) {
  if (width > 760) return texts(page.locator('#appView > .app-nav .nav-btn'));
  const bar = await texts(page.locator('#appView .mobile-tabs > button'));
  await page.locator('#mobileMenuTab').click();
  const sheet = await texts(page.locator(`${SHEET} button`));
  await page.keyboard.press('Escape');
  await expect(page.locator('#mobileMenu')).toBeHidden();
  return [...bar, ...sheet];
}
async function openMenuItem(page, width, id) {
  if (width > 760) { await pcHead(page, id).click(); return; }
  const inBar = page.locator(`#appView .mobile-tabs > button[data-menu-id="${id}"]`);
  if (await inBar.count()) { await inBar.click(); return; }
  await page.locator('#mobileMenuTab').click();
  await page.locator(`${SHEET} button[data-menu-id="${id}"]`).click();
}

for (const width of [412, 690, 1280]) test(`${width}: 메뉴 [파일](하위 업무 자료)·[읽기](하위 읽을 거리·저장한 글·아스날), 옛 칸 이름 없음`, async ({ page }) => {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.setViewportSize({ width, height: width > 760 ? 900 : 860 });
  await openHome(page, { menuLayout: null });
  const names = await menuNames(page, width);
  expect(names.filter(t => t === '파일')).toHaveLength(1);
  expect(names.filter(t => t === '읽기')).toHaveLength(1);
  for (const gone of GONE) expect(names, `메뉴 칸에 '${gone}' 없음`).not.toContain(gone);
  if (width > 760) {
    await expect(pcSubs(page, 'files')).toHaveText(['업무 자료', '브리핑 룸']); // NAV-파일안브리핑
    await expect(pcSubs(page, 'read')).toHaveText(['읽을 거리', '저장한 글', '아스날']);
    // 하위 줄 모양은 [일정] 아래 줄과 같은 부품(.nav-sub-btn).
    await expect(page.locator('#appView > .app-nav [data-nav-sub="read"]')).toHaveClass(/nav-sub/);
  } else {
    await expect(page.locator('#appView .mobile-tabs > button')).toHaveText(['홈', '노트', '일정', '파일', '사진', '메뉴']);
  }
  // [파일] → 파일 화면, 하위 [업무 자료] → 업무 자료 화면(옛 자료실).
  await openMenuItem(page, width, 'files');
  await expectView(page, 'files');
  await expect(page).toHaveURL(/[?&]view=files(?:&|$)/);
  if (width > 760) {
    await expect(pcHead(page, 'files')).toHaveClass(/active/);
    await pcSubs(page, 'files').filter({ hasText: '업무 자료' }).click();
  } else {
    await expect.poll(() => tabNames(strip(page, 'files'))).toEqual(['파일', '업무 자료', '브리핑 룸']); // NAV-파일안브리핑
    await expect(strip(page, 'files').locator('button').first()).toHaveAttribute('aria-pressed', 'true');
    await strip(page, 'files').locator('[data-view="library"]').click();
  }
  await expectView(page, 'library');
  await expect(page).toHaveURL(/[?&]view=library(?:&|$)/);
  if (width > 760) {
    await expect(pcHead(page, 'files')).toHaveClass(/active/);
    await expect(pcSubs(page, 'files').first()).toHaveAttribute('aria-current', 'page');
    await expect(page.locator('[data-topline-where]')).toHaveText(/파일\s*업무 자료/);
  } else {
    await expect.poll(() => tabNames(strip(page, 'library'))).toEqual(['파일', '업무 자료', '브리핑 룸']);
    await expect(strip(page, 'library').locator('[data-view="library"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#appView .mobile-tabs > button[data-menu-id="files"]')).toHaveAttribute('aria-current', 'page');
    await expect(page.locator('#appView > .mobile-shell-header [data-mobile-view-name]')).toHaveText('업무 자료'); // 머리줄은 그 화면 이름(찾기 칸 '업무 자료에서 찾기'와 같게)
  }
  // [읽기] → 첫 하위 [읽을 거리], 그 다음 [저장한 글]·[아스날].
  await openMenuItem(page, width, 'read');
  await expectView(page, 'outside');
  for (const next of ['reading', 'arsenal']) {
    if (width > 760) await page.locator(`#appView > .app-nav [data-nav-sub="read"] [data-view="${next}"]`).click();
    else {
      await expect(strip(page, await view(page)).locator('button')).toHaveText(['읽을 거리', '저장한 글', '아스날']);
      await strip(page, await view(page)).locator(`[data-view="${next}"]`).click();
    }
    await expectView(page, next);
    if (width > 760) await expect(pcHead(page, 'read')).toHaveClass(/active/);
  }
  // 뒤로가기 = 이전 하위 화면.
  await page.goBack();
  await expectView(page, 'reading');
  await page.goBack();
  await expectView(page, 'outside');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});

for (const width of [412, 1280]) test(`${width}: 통화·텔레그램 소식은 내 프로필 메뉴 안 줄(내 프로필 바로 아래), 누르면 그 화면`, async ({ page }) => {
  await page.setViewportSize({ width, height: width > 760 ? 900 : 860 });
  await openHome(page, { menuLayout: null });
  for (const target of ['calls', 'telegram']) {
    let rows;
    if (width > 760) {
      await page.locator('#appView>.app-topline [data-account-open]').click();
      rows = page.locator('.account-panel:not([hidden]) .account-action:visible');
    } else {
      await page.locator('#mobileMenuTab').click();
      rows = page.locator('#mobileAccountGroup .account-action:visible');
    }
    const names = await texts(rows);
    expect(names.slice(0, 3)).toEqual(['내 프로필', '통화', '텔레그램 소식']);
    await rows.filter({ hasText: target === 'calls' ? /^통화$/ : '텔레그램 소식' }).click();
    await expectView(page, target);
    await expect(page).toHaveURL(new RegExp(`[?&]view=${target}(?:&|$)`));
  }
});

for (const width of [412, 1280]) test(`${width}: 운영자 기능이 없는 계정 — [읽기]는 저장한 글을 열고 하위 줄은 저장한 글만, 내 프로필에 통화·텔레그램 없음`, async ({ page }) => {
  await page.setViewportSize({ width, height: width > 760 ? 900 : 860 });
  await openHome(page, { menuLayout: null, features: [] });
  const names = await menuNames(page, width);
  expect(names.filter(t => t === '읽기')).toHaveLength(1);
  for (const gone of GONE) expect(names).not.toContain(gone);
  if (width > 760) {
    await expect(pcSubs(page, 'read')).toHaveText(['저장한 글']);
    await expect(pcSubs(page, 'files')).toHaveText(['업무 자료', '브리핑 룸']);
  }
  await openMenuItem(page, width, 'read');
  await expectView(page, 'reading');
  // 하위 화면이 하나뿐이면 폰 하위 탭 줄도 없다.
  if (width <= 760) await expect(strip(page, 'reading')).toHaveCount(0);
  if (width > 760) {
    await page.locator('#appView>.app-topline [data-account-open]').click();
    await expect(page.locator('.account-panel:not([hidden]) .account-action').first()).toBeVisible();
    await expect(page.locator('.account-panel [data-account-view]')).toHaveCount(0);
  } else {
    await page.locator('#mobileMenuTab').click();
    await expect(page.locator('#mobileAccountGroup [data-account-view]')).toHaveCount(0);
  }
});

for (const [query, v, group] of [
  ['?view=library', 'library', 'files'],
  ['?view=media', 'library', 'files'],
  ['?view=files', 'files', 'files'],
  ['?view=news', 'outside', 'read'],
  ['?view=outside', 'outside', 'read'],
  ['?view=reading', 'reading', 'read'],
  ['?view=arsenal', 'arsenal', 'read'],
  ['?view=calls', 'calls', null],
  ['?view=telegram', 'telegram', null],
]) test(`옛 주소 ${query} → 새 자리(${group || '내 프로필 줄'})에서 그 화면`, async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openHome(page, { menuLayout: null, query });
  await expectView(page, v);
  if (group) await expect(pcHead(page, group)).toHaveClass(/active/);
  else await expect(page.locator('#appView > .app-nav .nav-btn.active')).toHaveCount(0);
  await page.reload();
  await expect(page.locator('#appView')).toHaveClass(/kptu-ui-ready/, { timeout: 20000 });
  await expectView(page, v);
});

test('저장된 메뉴 구성의 옛 칸은 합쳐 먼저 나온 자리를 지키고, 통화·텔레그램 칸은 빠진다(하단바 포함)', async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 860 });
  await openHome(page, { menuLayout: { bar: ['home', 'library', 'calls', 'reading', 'telegram'], rest: ['note', 'files', 'outside', 'basket', 'bottom', 'arsenal', 'photos'] } });
  const bar = page.locator('#appView .mobile-tabs > button');
  await expect(bar).toHaveText(['홈', '파일', '읽기', '메뉴']);
  await page.locator('#mobileMenuTab').click();
  const sheet = page.locator(`${SHEET} > :is(button,[data-menu-tail-line])`);
  const items = await sheet.evaluateAll(list => list.map(el => el.matches('[data-menu-tail-line]') ? 'LINE' : el.textContent.trim()));
  expect(items.slice(0, 2)).toEqual(['노트', '잊지 말기']);
  expect(items).toContain('LINE');
  expect(items[items.indexOf('LINE') + 1]).toBe('사진');
  for (const gone of GONE) expect(items).not.toContain(gone);
  expect(items.filter(t => t === '파일' || t === '읽기')).toEqual([]);
  await page.keyboard.press('Escape');
  // 하단바 [읽기] 칸: 읽을 거리·저장한 글 어느 쪽이든 그 칸이 켜진다.
  await bar.nth(2).click();
  await expectView(page, 'outside');
  await expect(bar.nth(2)).toHaveAttribute('aria-current', 'page');
  await strip(page, 'outside').locator('[data-view="reading"]').click();
  await expectView(page, 'reading');
  await expect(bar.nth(2)).toHaveAttribute('aria-current', 'page');
});

for (const features of [[], ['arsenal', 'calls', 'files', 'outside', 'telegram']]) test(`처음 열 때 한 번에 최종 모양: 메뉴 칸 수·하위 줄 수가 보인 뒤 바뀌지 않는다(기능 ${features.length ? '운영자' : '없음'})`, async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.addInitScript(() => {
    const seen = window.__menuSeen = [];
    const note = () => {
      const app = document.querySelector('#appView');
      if (!app || app.classList.contains('hidden') || !app.classList.contains('kptu-ui-ready')) return;
      const nav = app.querySelector('.app-nav'), sheet = document.querySelector('#mobileMenu nav[aria-label="더 보기"]');
      seen.push([nav?.querySelectorAll('.nav-btn[data-view],.nav-btn[data-basket-kind-nav]').length, nav?.querySelectorAll('[data-nav-sub="read"] .nav-sub-btn').length, nav?.querySelector('[data-menu-id="read"]')?.dataset.view, sheet?.children.length].join(':'));
    };
    new MutationObserver(note).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'data-view'] });
  });
  await openHome(page, { menuLayout: null, features });
  await expect(page.locator('#appView')).toHaveClass(/kptu-ui-ready/);
  await page.waitForTimeout(800);
  const seen = await page.evaluate(() => [...new Set(window.__menuSeen)]);
  expect(seen).toHaveLength(1);
  expect(seen[0]).toBe(features.length ? '8:3:outside:3' : '8:1:reading:3'); // NAV-파일안브리핑: 브리핑 룸 칸 없음(메뉴 칸 8, [메뉴] 창 3)
});
