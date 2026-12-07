// NOTE-노트편집기PC ①(2026-12-01 사용자 승인 "A 좋음", 문서 docs/design/approved/note-editor-pc.md 1절): '/' 목록 — 한글 조합 중에도 늘 같게 열리고
// ↑↓·Enter·Esc가 목록에서 동작, 띄어쓰기 뒤에서도 열리되 숫자 사이 '/'(12/1)에서는 안 열림, 한 줄 목록 모양. 합성 데이터만.
// 한글 조합은 CDP Input.imeSetComposition으로 흉내 낸다(compositionstart·update가 실제로 나간다).
import {test, expect} from '@playwright/test';
import {appOrigin} from './helpers/test-origin.mjs';

const url = `${appOrigin}/tests/app-e2e/ed-editor-fixture.html`;
const open = async page => {
  await page.goto(`${url}?slash=1`);
  await expect(page.locator('body')).toHaveAttribute('data-ready', '1');
  await page.getByRole('textbox', {name: '본문'}).click();
};
const list = page => page.locator('.ed-slash[aria-label="넣을 블록"]');
const types = page => page.evaluate(() => window.ed.getValue().doc.content.map(n => n.type));
const compose = async (page, text) => (await page.context().newCDPSession(page)).send('Input.imeSetComposition', {text, selectionStart: text.length, selectionEnd: text.length});

test.describe('PC 1280', () => {
  test.use({viewport: {width: 1280, height: 800}});

  test('한글 조합 중 /ㅍ → /표: 목록이 닫히지 않고 표 하나로 좁혀지며, 조합 중 Enter는 줄바꿈이 아니라 표 넣기', async ({page}) => {
    await open(page);
    await page.keyboard.type('/');
    await expect(list(page)).toBeVisible();
    await compose(page, 'ㅍ');
    await expect(list(page)).toBeVisible();
    await expect(list(page).getByRole('option')).toHaveText([/표/]);
    await compose(page, '표');
    await expect(list(page).getByRole('option')).toHaveText([/표/]);
    expect(await page.evaluate(() => window.ed.view.composing)).toBe(true);
    await page.keyboard.press('ArrowDown'); // 한 줄뿐이라 제자리, 줄바꿈·입력기로 새지 않는다
    await expect(list(page)).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(list(page)).toBeHidden();
    await expect.poll(() => types(page)).toEqual(['table', 'paragraph']);
  });

  test('한글 조합 중 ↑↓로 고르고 Esc는 목록만 닫는다(글자 /표는 그대로)', async ({page}) => {
    await open(page);
    await page.keyboard.type('/');
    await compose(page, '제');
    await expect(list(page).getByRole('option')).toHaveText([/제목 1/, /제목 2/, /제목 3/]);
    await page.keyboard.press('ArrowDown');
    await expect(list(page).locator('.is-active')).toContainText('제목 2');
    await page.keyboard.press('ArrowUp'); await page.keyboard.press('ArrowUp');
    await expect(list(page).locator('.is-active')).toContainText('제목 3');
    await page.keyboard.press('Escape');
    await expect(list(page)).toBeHidden();
    expect(await page.evaluate(() => window.ed.view.state.doc.textContent)).toBe('/제');
  });

  test('영문: /table → Enter, 처음 목록에서 ↓로 내려 Enter(표)', async ({page}) => {
    await open(page);
    await page.keyboard.type('/table');
    await page.keyboard.press('Enter');
    await expect.poll(() => types(page)).toEqual(['table', 'paragraph']);
    await open(page);
    await page.keyboard.type('/');
    for (let i = 0; i < 11; i++) await page.keyboard.press('ArrowDown'); // 글 묶음 9줄 + 구분선 + 세로 구분선 → 표
    await expect(list(page).locator('.is-active')).toContainText('표');
    await page.keyboard.press('Enter');
    await expect.poll(() => types(page)).toEqual(['table', 'paragraph']);
  });

  test('열리는 자리: 빈 줄·띄어쓰기 뒤 / 는 열리고, 12/1 처럼 글자 사이 / 는 열리지 않는다', async ({page}) => {
    await open(page);
    await page.keyboard.type('12/');
    await expect(list(page)).toBeHidden();
    await page.keyboard.type('1');
    await expect(list(page)).toBeHidden();
    await page.keyboard.type(' 회의 /');
    await expect(list(page)).toBeVisible();
    await page.keyboard.type('인용');
    await page.keyboard.press('Enter');
    // 줄 앞 글자 '12/1 회의 '는 그대로, 그 줄이 인용 블록이 된다.
    await expect.poll(() => page.evaluate(() => { const c = window.ed.getValue().doc.content[0]; return c.type + ':' + JSON.stringify(c).includes('12/1 회의'); })).toBe('blockquote:true');
  });

  test('모양: 칸 테두리 없는 한 줄 목록, 묶음 글·넣기, 오른쪽 회색 기호, 맨 아래 안내 한 줄, 고른 줄만 바탕', async ({page}) => {
    await open(page);
    await page.keyboard.type('/');
    const box = list(page);
    await expect(box.locator('.ed-slash-group')).toHaveText(['글', '넣기']);
    await expect(box.locator('.ed-slash-help')).toHaveText('↑↓ 이동 · Enter 넣기 · Esc 닫기');
    const first = box.getByRole('option').first();
    await expect(first.locator('svg')).toHaveCount(1);
    expect(await first.evaluate(b => getComputedStyle(b).borderTopWidth)).toBe('0px');
    await expect(box.getByRole('option', {name: /제목 2/}).locator('.ed-slash-hint')).toHaveText('##');
    const bg = el => el.evaluate(b => getComputedStyle(b).backgroundColor);
    expect(await bg(first)).not.toBe(await bg(box.getByRole('option').nth(1))); // 고른 줄만 강조
  });
});
