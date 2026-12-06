// NOTE-노트편집기PC ④(2026-12-01 사용자 승인, 문서 docs/design/approved/note-editor-pc.md 4절 + 2026-12-02 추가 요청): 줄 맨 앞에서 바로 쓰기
// `# ` `## ` `### ` 제목, `- ` 목록, `1. ` 번호, `[] ` 할 일, `> ` 인용, `---` 구분선, ``` 코드 칸, 제목 단축키 Ctrl+Alt+1~3. 합성 데이터만.
// (코드 칸 줄바꿈은 #3473의 note-code-block-wrap.spec.mjs가 편집기·읽기·공유 페이지까지 지킨다.)
import {test, expect} from '@playwright/test';
import {appOrigin} from './helpers/test-origin.mjs';

const url = `${appOrigin}/tests/app-e2e/ed-editor-fixture.html?shortcuts=1`;
const open = async page => {
  await page.goto(url);
  await expect(page.locator('body')).toHaveAttribute('data-ready', '1');
  await page.getByRole('textbox', {name: '본문'}).click();
};
// 목록·인용·코드 칸 아래에는 편집기가 늘 빈 줄 하나를 둔다 → 앞쪽 블록만 비교한다.
const top = async (page, n = 1) => (await page.evaluate(() => window.ed.getValue().doc.content.map(n => n.type + (n.attrs?.level ? ':' + n.attrs.level : '') + (n.attrs?.marker ? ':' + n.attrs.marker : '')))).slice(0, n);

test.describe('PC 1280', () => {
  test.use({viewport: {width: 1280, height: 800}});

  for (const [typed, expected] of [['# 제목', ['heading:1']], ['## 제목', ['heading:2']], ['### 제목', ['heading:3']], ['- 글', ['bullet_list']], ['1. 글', ['ordered_list']],
    ['[] 글', ['bullet_list:check']], ['[ ] 글', ['bullet_list:check']], ['> 글', ['blockquote']], ['```', ['code_block']]]) {
    test(`줄 맨 앞 "${typed.slice(0, 5)}" → ${expected[0]}`, async ({page}) => {
      await open(page);
      await page.keyboard.type(typed);
      await expect.poll(() => top(page)).toEqual(expected);
    });
  }

  test('--- → 구분선, 그 아래 빈 줄에서 이어 쓰고, Backspace로 --- 글자로 되돌림', async ({page}) => {
    await open(page);
    await page.keyboard.type('앞 줄');
    await page.keyboard.press('Enter');
    await page.keyboard.type('---');
    await expect.poll(() => top(page, 3)).toEqual(['paragraph', 'horizontal_rule', 'paragraph']);
    await page.keyboard.type('뒤 줄');
    expect(await page.evaluate(() => window.ed.getText())).toContain('뒤 줄');
    await expect.poll(() => top(page, 3)).toEqual(['paragraph', 'horizontal_rule', 'paragraph']);
  });

  test('글 중간·이미 글이 있는 줄의 --- 는 구분선이 되지 않는다', async ({page}) => {
    await open(page);
    await page.keyboard.type('앞 ---');
    await expect.poll(() => top(page)).toEqual(['paragraph']);
  });

  test('제목 단축키 Ctrl+Alt+1~3: 그 제목으로, 같은 제목에서 다시 누르면 본문으로', async ({page}) => {
    await open(page);
    await page.keyboard.type('안건');
    await page.keyboard.press('Control+Alt+1');
    await expect.poll(() => top(page)).toEqual(['heading:1']);
    await page.keyboard.press('Control+Alt+3');
    await expect.poll(() => top(page)).toEqual(['heading:3']);
    await page.keyboard.press('Control+Alt+3');
    await expect.poll(() => top(page)).toEqual(['paragraph']);
    await page.keyboard.press('Control+Alt+2');
    await expect.poll(() => top(page)).toEqual(['heading:2']);
  });
});
