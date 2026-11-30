import { test, expect } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { start, openFiles, setFilesView, enterRow } from './helpers/files-server.mjs';
import { installViewPrefsServer } from './helpers/view-prefs-server.mjs';
// FILES-폴드한줄(S73-120, 사용자 요청 "두 칸 보기 제목줄의 폴더 모양 흰 큰 네모는 왜 있나 / 한 칸·두 칸 보기도 한 줄화" → CC 시안 → "ㄱ"):
// - 폴드 펼침 폭(600~1099)의 [파일] 머리는 PC 한 줄 머리(FILES-머리한줄)와 같은 부품·같은 차례로 한 줄
//   (폰 틀 600~760은 맨 앞에 [파일][업무 자료][브리핑 룸] 탭). 한 줄에 안 들어갈 때만 옛 두 줄(menu-sub-tabs.js 넷째 단계).
// - 위치 길은 눌러 자르지 않는다: 위치 길까지 다 들어갈 때만 한 줄(폴더를 옮기면 다시 잰다).
// - 두 칸 칸 머리의 칸 폴더 나무 단추(fx-pdrop)는 흰 네모가 아니라 다른 머리 단추(보기 단추)와 같은 크기·바탕의 작은 아이콘 단추. 기능은 그대로.
// 가짜 서버·합성 자료만 쓴다.
const SHOTS = process.env.FILES_FOLD_SHOTS || '';
const shot = async (page, name) => { if (SHOTS) { mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: `${SHOTS}/${name}.png` }); } };

// 한 줄 재기: 보이는 자식(단추·위치 길·정렬)의 세로 가운데가 모두 같은 줄인가, 줄 높이, 넘침.
const lineOf = (page, sel) => page.evaluate(sel => [...document.querySelectorAll(sel)].filter(el => el.getClientRects().length).map(el => {
  const kids = [...el.children].filter(k => k.getClientRects().length && getComputedStyle(k).display !== 'contents')
    .concat([...el.querySelectorAll(':scope > .fx-psrc-wrap > .fx-psrc')]);
  const mids = kids.map(k => { const r = k.getBoundingClientRect(); return r.top + r.height / 2; });
  const r = el.getBoundingClientRect();
  return { n: kids.length, spread: Math.round(Math.max(...mids) - Math.min(...mids)), h: Math.round(r.height), right: Math.round(Math.max(...kids.map(k => k.getBoundingClientRect().right)) - r.right) };
}), sel);
const box = (page, sel) => page.evaluate(sel => {
  const el = document.querySelector(sel), r = el.getBoundingClientRect(), cs = getComputedStyle(el);
  return { w: Math.round(r.width), h: Math.round(r.height), bg: cs.backgroundColor, border: cs.borderTopWidth };
}, sel);

for (const width of [700, 900]) test.describe(`폴드 ${width}`, () => {
  test.use({ viewport: { width, height: 900 } });
  test(`[파일] 한 칸·두 칸 머리 한 줄 · 칸 폴더 나무 단추는 보기 단추와 같은 작은 아이콘`, async ({ page }) => {
    test.setTimeout(90000);
    const { errors } = await start(page, width);
    await installViewPrefsServer(page);
    await page.reload();
    await openFiles(page, width);
    const root = page.locator('#filesRoot');
    await expect(root.locator('[data-fx-row="od:OD!1"]')).toBeVisible();
    // 한 칸: 머리 한 줄(폰 틀은 탭 + 위치 길 + 정렬 + [새 폴더][업로드] + 저장소 그림 + 보기 단추).
    await expect.poll(async () => (await lineOf(page, '#filesRoot .fx-top'))[0].spread).toBeLessThanOrEqual(2);
    const one = (await lineOf(page, '#filesRoot .fx-top'))[0];
    expect(one.h).toBeLessThanOrEqual(48);
    expect(one.right).toBeLessThanOrEqual(1);
    if (width <= 760) await expect(root.locator('.fx-top > [data-menu-sub-tabs]')).toBeVisible();
    await expect(root.locator('.fx-top > .fx-crumb')).toBeVisible();
    await shot(page, `${width}-one`);

    // 두 칸: 머리(탭·◫·[새 폴더][업로드]·저장소 그림·보기 단추) 한 줄, 칸 머리 둘도 한 줄.
    await setFilesView(page, 'two');
    await expect(root).toHaveAttribute('data-fx-two', 'fold');
    await expect(root.locator('[data-fx-pane-i="1"] .fx-ptop')).toBeVisible();
    await expect.poll(async () => (await lineOf(page, '#filesRoot .fx-top'))[0].spread).toBeLessThanOrEqual(2);
    expect((await lineOf(page, '#filesRoot .fx-top'))[0].h).toBeLessThanOrEqual(48);
    for (const p of await lineOf(page, '#filesRoot .fx-ptop')) { expect(p.spread).toBeLessThanOrEqual(2); expect(p.h).toBeLessThanOrEqual(36); }
    // 칸 폴더 나무 단추 = 보기 단추와 같은 크기·바탕(흰 네모·테두리 없음), 칸 이름 바로 앞.
    await page.mouse.move(width - 4, 880); // 방금 누른 보기 단추에 마우스가 머물러 hover 바탕이 섞이지 않게
    const view = await box(page, '#filesRoot .fx-top [data-fx-view]');
    const drop = await box(page, '#filesRoot [data-fx-pane-i="0"] [data-fx-pdrop]');
    expect(drop).toEqual(view);
    expect(await root.locator('[data-fx-pane-i="0"] [data-fx-pdrop] + .fx-psrc-wrap').count()).toBe(1);
    await shot(page, `${width}-two`);
    // 기능은 그대로: 누르면 그 칸 위로 폴더 나무, 다시 누르면 닫힘.
    const pd = root.locator('[data-fx-pane-i="0"] [data-fx-pdrop]');
    await pd.click();
    await expect(pd).toHaveAttribute('aria-expanded', 'true');
    await expect(root.locator('[data-fx-pane-i="0"] [data-fx-ptree]')).toBeVisible();
    await root.locator('[data-fx-pane-i="0"] [data-fx-pdrop]').click();
    await expect(root.locator('[data-fx-pane-i="0"] [data-fx-ptree]')).toBeHidden();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    expect(errors).toEqual([]);
  });
});

// 좁은 폰 틀 폴드(600·673): 위치 길은 눌러 자르지 않는다 — 다 들어가면 한 줄, 아니면 옛 두 줄(탭 · 저장소 그림 · 보기 단추 / 위치 길 · 정렬 · [새 폴더][업로드]).
// 폴더를 옮겨 위치 길이 길어지면 그 자리에서 다시 재어 두 줄이 된다(보기 단추는 늘 탭 줄, 지금 폴더 이름은 잘리지 않음).
const headState = page => page.evaluate(() => {
  const q = s => document.querySelector(s), r = el => el.getBoundingClientRect(), mid = b => b.top + b.height / 2;
  const tabs = r(q('#filesRoot .fx-top > [data-menu-sub-tabs]')), view = r(q('#filesRoot .fx-top [data-fx-view]')), crumb = q('#filesRoot .fx-top > .fx-crumb');
  const now = crumb.querySelector('.fx-crumb-now');
  return { viewOnTabs: Math.abs(mid(view) - mid(tabs)) <= 2, crumbOnTabs: Math.abs(mid(r(crumb)) - mid(tabs)) <= 2,
    cut: crumb.scrollWidth > crumb.clientWidth + 1 || (now ? now.scrollWidth > now.clientWidth + 1 : false),
    overflow: document.documentElement.scrollWidth - innerWidth };
});
for (const width of [600, 673]) test.describe(`폴드 ${width}`, () => {
  test.use({ viewport: { width, height: 900 } });
  test('위치 길 안 잘림 · 다 들어가면 한 줄, 폴더를 옮기면 다시 재어 두 줄', async ({ page }) => {
    test.setTimeout(90000);
    const { errors } = await start(page, width);
    await installViewPrefsServer(page);
    await page.reload();
    await openFiles(page, width);
    const root = page.locator('#filesRoot');
    await expect(root.locator('[data-fx-row="od:OD!1"]')).toBeVisible();
    const top = await headState(page);
    expect(top).toMatchObject({ viewOnTabs: true, crumbOnTabs: true, cut: false });
    expect(top.overflow).toBeLessThanOrEqual(0);
    await shot(page, `${width}-root`);
    await enterRow(page, root.locator('[data-fx-row="od:OD!1"]'));
    await expect(root.locator('.fx-top .fx-crumb-now')).toHaveText('가짜 문서함');
    const deep = await headState(page);
    expect(deep).toMatchObject({ viewOnTabs: true, crumbOnTabs: false, cut: false });
    expect(deep.overflow).toBeLessThanOrEqual(0);
    await shot(page, `${width}-folder`);
    expect(errors).toEqual([]);
  });
});
