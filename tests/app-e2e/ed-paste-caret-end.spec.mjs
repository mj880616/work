// NOTE-붙여넣기커서끝: 붙여넣은 뒤 커서는 붙인 글의 맨 끝에 있어야 한다(끝에서 몇 글자 앞이면 안 됨).
// 여러 문단·긴 글·한글·줄바꿈 섞인 글, 폰 412·PC 1280, 평문·서식 글·마크다운 글, 표·목록 안.
import {test, expect} from '@playwright/test';
import {appOrigin} from './helpers/test-origin.mjs';

const url = `${appOrigin}/tests/app-e2e/ed-editor-fixture.html`;
const LAST = '끝 문단이므로 여기서 마무리하는 것이 좋지 않을까 합니다.';
const MULTI = ['첫 문단입니다. 회의 결과를 정리했어요.', '둘째 문단: 일정은 다음 주로 미룹니다.', LAST];
const open = async (page, size) => {
  await page.setViewportSize(size);
  await page.goto(url);
  await expect(page.locator('body')).toHaveAttribute('data-ready', '1');
  const box = page.getByRole('textbox', {name: '본문'});
  await box.click();
  return box;
};
const paste = (page, data) => page.evaluate(d => {
  const t = new DataTransfer(); for (const [k, v] of Object.entries(d)) if (v) t.setData(k, v);
  document.querySelector('.ed-input').dispatchEvent(new ClipboardEvent('paste', {clipboardData: t, bubbles: true, cancelable: true}));
}, data);
// 커서가 접힌 채로, 오른쪽에 같은 문단의 글자가 남지 않는 자리인가(= 붙인 글의 끝). tail: 커서 뒤 같은 줄 글자.
const caret = page => page.evaluate(() => {
  const s = getSelection();
  if (!s.rangeCount || !s.isCollapsed) return {collapsed: false};
  const r = s.getRangeAt(0), block = (r.startContainer.nodeType === 3 ? r.startContainer.parentElement : r.startContainer).closest('p,li,td,th,h1,h2,h3,pre,div');
  const after = document.createRange(); after.setStart(r.startContainer, r.startOffset); after.selectNodeContents(block); after.setStart(r.startContainer, r.startOffset);
  const tail = after.toString(), before = (() => { const b = document.createRange(); b.selectNodeContents(block); b.setEnd(r.startContainer, r.startOffset); return b.toString(); })();
  return {collapsed: true, tail, before};
});
const wait = page => page.waitForTimeout(700); // 마크다운 변환(비동기)이 끝난 뒤

const SIZES = [{name: '폰 412', width: 412, height: 900}, {name: 'PC 1280', width: 1280, height: 900}];
for (const size of SIZES) {
  const html = `<meta charset='utf-8'><span style="white-space: pre-wrap;">${MULTI.join('\n\n')}</span>`;
  const cases = [
    {name: '서식 있는 여러 문단(채팅 답)', data: {'text/html': html, 'text/plain': MULTI.join('\n\n')}, last: LAST},
    {name: '평문 여러 문단', data: {'text/plain': MULTI.join('\n\n')}, last: LAST},
    {name: '평문 줄바꿈 한 번씩', data: {'text/plain': MULTI.join('\n')}, last: LAST},
    {name: '마크다운 글(제목·굵게)', data: {'text/plain': `## 제목\n\n**굵게** 문단\n\n${LAST}`}, last: LAST},
    {name: '마크다운 글 + 서식 복사본(폰)', data: {'text/html': `<p>## 제목</p><p>**굵게** 문단</p><p>${LAST}</p>`, 'text/plain': `## 제목\n\n**굵게** 문단\n\n${LAST}`}, last: LAST},
    {name: '문단 안 목록 글', data: {'text/plain': `- 하나\n- 둘\n- ${LAST}`}, last: LAST},
  ];
  for (const c of cases) {
    test(`붙여넣기 뒤 커서 맨 끝: ${size.name} · ${c.name}`, async ({page}) => {
      await open(page, size);
      await paste(page, c.data);
      await wait(page);
      const at = await caret(page);
      expect(at.collapsed).toBe(true);
      expect(at.tail).toBe('');
      expect(at.before.endsWith(c.last.replace(/^- /, ''))).toBe(true);
    });
  }
}

test('붙여넣기 뒤 커서 맨 끝: 앞뒤 글이 있는 문단 가운데에 붙이면 붙인 글 끝(뒤 글 앞)', async ({page}) => {
  await open(page, SIZES[0]);
  await page.keyboard.type('앞뒤');
  await page.keyboard.press('ArrowLeft');
  await paste(page, {'text/html': `<span style="white-space: pre-wrap;">하나\n\n둘</span>`, 'text/plain': '하나\n\n둘'});
  await wait(page);
  const at = await caret(page);
  expect(at.before).toBe('둘');
  expect(at.tail).toBe('뒤');
});

test('붙여넣기 뒤 커서 맨 끝: 붙인 뒤 이어서 치면 붙인 글 바로 뒤에 들어감', async ({page}) => {
  await open(page, SIZES[0]);
  await paste(page, {'text/plain': MULTI.join('\n\n')});
  await wait(page);
  await page.keyboard.type('X');
  expect(await page.evaluate(() => window.ed.getValue().doc.content.map(n => (n.content || []).map(c => c.text || '').join('')).filter(Boolean).pop())).toBe(LAST + 'X');
});

// 폰 키보드(삼성·Gboard) 클립보드 줄은 붙여넣기 이벤트 없이 글자 입력으로 들어온다.
for (const size of SIZES) {
  for (const [name, text] of [['여러 문단', MULTI.join('\n\n')], ['줄바꿈 한 번씩', MULTI.join('\n')], ['한 줄', LAST]]) {
    test(`붙여넣기 뒤 커서 맨 끝: ${size.name} · 키보드 클립보드 줄(이벤트 없이 글자로) · ${name}`, async ({page}) => {
      await open(page, size);
      await page.keyboard.insertText(text);
      await wait(page);
      const at = await caret(page);
      expect(at.collapsed).toBe(true);
      expect(at.tail).toBe('');
      expect(at.before.endsWith(LAST)).toBe(true);
    });
  }
}
