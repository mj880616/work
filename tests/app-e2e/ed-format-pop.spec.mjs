// NOTE-노트편집기PC ②(2026-12-01 사용자 승인 "A 좋음", 문서 docs/design/approved/note-editor-pc.md 2절): 서식 창 — 글자를 고르면(끌기·Shift+화살표)
// 고른 글 바로 위에 [B I U S | 형광펜 글자색 | 링크 서식 지우기] 한 줄. 키보드 Ctrl+/ → ←→ → Enter → Esc. 단축키 Ctrl+Shift+S·H. PC 1280만(폰은 범위 밖). 합성 데이터만.
import {test, expect} from '@playwright/test';
import {appOrigin} from './helpers/test-origin.mjs';

const url = `${appOrigin}/tests/app-e2e/ed-editor-fixture.html`;
const p = text => ({type: 'paragraph', attrs: {style: 'body2'}, content: [{type: 'text', text}]});
const doc = (...c) => ({v: 'ed1', doc: {type: 'doc', content: c}});
const open = async (page, d = doc(p('가나다 라마바 사아자'))) => {
  await page.goto(`${url}?doc=${encodeURIComponent(JSON.stringify(d))}`);
  await expect(page.locator('body')).toHaveAttribute('data-ready', '1');
  await page.locator('.ed-input p').first().click();
};
const pop = page => page.getByRole('toolbar', {name: '글자 서식'});
const marks = page => page.evaluate(() => { const out = []; window.ed.view.state.doc.descendants(n => { if (n.isText) out.push([n.text, n.marks.map(m => m.type.name + (m.attrs.color ? ':' + m.attrs.color : ''))]); }); return out; });
// 글 앞 세 글자를 Shift+화살표로 고른다.
const pick3 = async page => { await page.keyboard.press('Home'); await page.keyboard.press('Shift+ArrowRight'); await page.keyboard.press('Shift+ArrowRight'); await page.keyboard.press('Shift+ArrowRight'); };

test.describe('PC 1280', () => {
  test.use({viewport: {width: 1280, height: 800}});

  test('Shift+화살표로 고르면 고른 글 위에 서식 창이 뜨고, 단추는 B I U S | 형광펜 글자색 | 링크 서식 지우기', async ({page}) => {
    await open(page);
    await expect(pop(page)).toBeHidden(); // 고른 글이 없으면 없다
    await pick3(page);
    await expect(pop(page)).toBeVisible();
    await expect(pop(page).locator('button')).toHaveText(['B', 'I', 'U', 'S', '형광펜', '글자색', '링크', '서식 지우기']);
    await expect(pop(page).locator('.ed-fmtpop-sep')).toHaveCount(2);
    const [r, line] = await Promise.all([pop(page).boundingBox(), page.locator('.ed-input p').first().boundingBox()]);
    expect(r.y + r.height).toBeLessThanOrEqual(line.y + 2); // 고른 글(첫 줄) 위
    await page.keyboard.press('ArrowRight'); // 고른 글을 풀면 사라짐
    await expect(pop(page)).toBeHidden();
  });

  test('마우스로 끌어 고르면 뜨고, 굵게를 누르면 고른 글이 굵어지며 단추가 눌린 모양', async ({page}) => {
    await open(page);
    const b = await page.locator('.ed-input p').first().boundingBox();
    await page.mouse.move(b.x + 2, b.y + b.height / 2); await page.mouse.down(); await page.mouse.move(b.x + 70, b.y + b.height / 2, {steps: 6}); await page.mouse.up();
    await expect(pop(page)).toBeVisible();
    await pop(page).getByRole('button', {name: '굵게'}).click();
    expect((await marks(page)).some(([, m]) => m.includes('strong'))).toBe(true);
    await expect(pop(page).getByRole('button', {name: '굵게'})).toHaveAttribute('aria-pressed', 'true');
    await pop(page).getByRole('button', {name: '서식 지우기'}).click();
    expect((await marks(page)).every(([, m]) => !m.length)).toBe(true);
  });

  test('형광펜은 그 자리에서 4색 + 없음 한 줄, 고르면 적용', async ({page}) => {
    await open(page);
    await pick3(page);
    await pop(page).getByRole('button', {name: '형광펜'}).click();
    await expect(pop(page).locator('.ed-fmt-swatch')).toHaveCount(4);
    await expect(pop(page).getByRole('button', {name: '형광펜 없음'})).toBeVisible();
    await pop(page).getByRole('button', {name: '형광펜 분홍'}).click();
    expect((await marks(page))[0][1]).toEqual(['highlight:pink']);
    await expect(pop(page).locator('.ed-fmt-swatch')).toHaveCount(0); // 적용하면 단추 줄로
    await pop(page).getByRole('button', {name: '글자색'}).click();
    await expect(pop(page).locator('.ed-fmt-swatch')).toHaveCount(6);
  });

  test('키보드: Ctrl+/ 로 들어가 ←→ 이동 · Enter 적용 · Esc 글로 돌아옴', async ({page}) => {
    await open(page);
    await pick3(page);
    await page.keyboard.press('Control+/');
    await expect(pop(page).getByRole('button', {name: '굵게'})).toBeFocused();
    await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowRight'); // 밑줄
    await page.keyboard.press('Enter');
    expect((await marks(page))[0][1]).toEqual(['underline']);
    await expect(pop(page).getByRole('button', {name: '밑줄'})).toBeFocused(); // 적용해도 창에 남는다
    for (let i = 0; i < 2; i++) await page.keyboard.press('ArrowRight'); // 형광펜
    await page.keyboard.press('Enter'); // 색 한 줄로
    await expect(pop(page).locator('.ed-fmt-swatch')).toHaveCount(4);
    await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowRight'); // ‹ 다음 = 노랑(0번째는 ‹ 단추) → 초록
    await page.keyboard.press('Enter');
    expect((await marks(page))[0][1]).toEqual(['underline', 'highlight:green']);
    await page.keyboard.press('Escape'); // 글로 돌아옴
    await expect(page.locator('.ed-input')).toBeFocused();
    await expect(pop(page)).toBeHidden();
  });

  test('단축키: Ctrl+Shift+S 취소선, Ctrl+Shift+H 형광펜(노랑, 다시 누르면 없앰)', async ({page}) => {
    await open(page);
    await pick3(page);
    await page.keyboard.press('Control+Shift+S');
    expect((await marks(page))[0][1]).toEqual(['strike']);
    await page.keyboard.press('Control+Shift+H');
    expect((await marks(page))[0][1]).toEqual(['strike', 'highlight:yellow']);
    await page.keyboard.press('Control+Shift+H');
    expect((await marks(page))[0][1]).toEqual(['strike']);
    await page.keyboard.press('Control+B'); await page.keyboard.press('Control+I');
    expect((await marks(page))[0][1]).toEqual(expect.arrayContaining(['strong', 'em']));
  });

  test('코드 칸 안·빈칸만 고른 것·폰 크기에서는 서식 창이 없다', async ({page}) => {
    await open(page, doc({type: 'code_block', content: [{type: 'text', text: 'abc def'}]}));
    await page.keyboard.press('Control+A');
    await expect(pop(page)).toBeHidden();
    await open(page);
    await page.setViewportSize({width: 412, height: 800});
    await pick3(page);
    await expect(pop(page)).toBeHidden();
  });
});
