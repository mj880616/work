// NOTE-코드칸줄바꿈: 노트 코드 칸(.ed-code)은 칸 폭에서 줄바꿈하고(가로 스크롤 없음), 복사한 글의 줄은 원문 그대로이며,
// 줄 맨 앞 ``` 입력은 바로 코드 칸을 만든다. 같은 칸을 쓰는 편집기·읽기(renderDoc)·공유 페이지(ed-doc.css)·마크다운 읽기(.md-body)를 함께 지킨다. 합성 데이터.
import {test, expect} from '@playwright/test';
import {appOrigin} from './helpers/test-origin.mjs';

const fixture = `${appOrigin}/tests/app-e2e/ed-editor-fixture.html`;
const LONG = '가짜코드_' + 'abcdefghij'.repeat(30);
const LINES = ['첫째 줄', LONG, '', '넷째 줄'];
const docOf = () => ({v: 'ed1', doc: {type: 'doc', content: [{type: 'code_block', content: [{type: 'text', text: LINES.join('\n')}]}]}});
const open = async (page, query) => {
  await page.goto(`${fixture}?${query}`);
  await expect(page.locator('body')).toHaveAttribute('data-ready', '1');
};
// 칸이 가로로 넘치지 않고(스크롤 폭 = 보이는 폭) 긴 줄이 여러 화면 줄로 접힌다.
const expectWrapped = async pre => {
  const m = await pre.evaluate(el => ({sw: el.scrollWidth, cw: el.clientWidth, h: el.getBoundingClientRect().height, lh: parseFloat(getComputedStyle(el).lineHeight)}));
  expect(m.sw).toBeLessThanOrEqual(m.cw);
  expect(m.h).toBeGreaterThan(m.lh * 5); // 원문 4줄보다 많은 화면 줄 = 긴 줄이 접힘
};
// 칸 글을 모두 골라 복사할 때 나오는 글(브라우저 선택 글)의 줄 수.
const copiedLines = pre => pre.evaluate(el => {
  const r = document.createRange(); r.selectNodeContents(el);
  const s = getSelection(); s.removeAllRanges(); s.addRange(r);
  return s.toString().replace(/\n+$/, '').split('\n');
});

for (const [name, viewport] of [['PC 1280', {width: 1280, height: 800}], ['폰 412', {width: 412, height: 800}]]) {
  test.describe(name, () => {
    test.use({viewport});

    test('편집기 코드 칸: 긴 줄은 칸 폭에서 접히고 복사하면 원문 줄 그대로', async ({page}) => {
      await open(page, `doc=${encodeURIComponent(JSON.stringify(docOf()))}`);
      const pre = page.locator('.ProseMirror pre.ed-code');
      await expectWrapped(pre);
      expect(await copiedLines(pre)).toEqual(LINES);
    });

    test('읽기 화면·공유 페이지 코드 칸(renderDoc + ed-doc.css): 접히고 줄 수 그대로', async ({page}) => {
      await open(page, `doc=${encodeURIComponent(JSON.stringify(docOf()))}`);
      await page.evaluate(() => window.renderOut());
      const pre = page.locator('#out pre.ed-code');
      await expectWrapped(pre);
      expect(await copiedLines(pre)).toEqual(LINES);
    });

    test('마크다운 읽기(.md-body pre): 접히고 줄 수 그대로', async ({page}) => {
      await open(page, 'x=1');
      await page.addStyleTag({url: '/app/markdown-view.css'});
      await page.evaluate(text => {
        const d = document.createElement('div'); d.className = 'md-body'; d.id = 'mdbox'; d.style.maxWidth = '600px';
        const pre = document.createElement('pre'), code = document.createElement('code'); code.textContent = text; pre.append(code); d.append(pre);
        document.body.append(d);
      }, LINES.join('\n'));
      const pre = page.locator('#mdbox pre');
      await expectWrapped(pre);
      expect(await copiedLines(pre)).toEqual(LINES);
    });

    test('줄 맨 앞 ``` 입력 → 바로 코드 칸, 이어 쓴 글이 칸 안에 들어간다', async ({page}) => {
      await open(page, 'shortcuts=1');
      await page.getByRole('textbox', {name: '본문'}).click();
      await page.keyboard.type('```');
      await expect(page.locator('.ProseMirror pre.ed-code')).toHaveCount(1);
      await page.keyboard.type('x = 1');
      await expect(page.locator('.ProseMirror pre.ed-code')).toHaveText('x = 1');
    });
  });
}
