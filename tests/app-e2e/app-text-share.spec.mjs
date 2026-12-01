import { test, expect } from '@playwright/test';
import { openSavedDoc, openNewsDoc, READ_ID } from './helpers/doc-view.mjs';
import { noticeText } from './helpers/small-notice.mjs';
// S73-138 폰 앱 글자 공유: 폰 앱 화면(WebView)에는 기기 공유 창(navigator.share)이 없다.
// 앱 0.5.37+(다리 out:state v2)는 [공유] → 앱 다리 out:text:{"title","text"} → 안드로이드 공유 창. 옛 앱(v1)은 지금처럼 복사 + '복사했어요'.
// 다리는 흉내(KPTUAppShell — 받은 글만 적어 둠). 글·주소는 모두 예시. 서버로 새로 보내는 요청 없음.
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; wv) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0 Mobile Safari/537.36 KPTUAndroid/0.5.37';
test.use({ userAgent: ANDROID });
async function fakeBridge(page, v) {
  await page.addInitScript(ver => {
    window.__copied = []; window.__bridge = [];
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async t => { window.__copied.push(t); }, write: async () => {} } });
    Object.defineProperty(navigator, 'share', { configurable: true, writable: true, value: undefined });
    const listeners = [];
    const say = data => setTimeout(() => listeners.forEach(fn => fn({ data })), 0);
    window.KPTUAppShell = {
      postMessage(m) {
        m = String(m);
        if (!m.startsWith('out:')) return;
        window.__bridge.push(m);
        if (m === 'out:hello') say(`out:state:{"v":${ver}}`);
        else if (m.startsWith('out:text:')) say('out:sent:{"ok":true,"error":""}');
      },
      addEventListener(type, fn) { if (type === 'message') listeners.push(fn); },
    };
  }, v);
}
// 저장한 글을 연 뒤 늦게 오는 다시 그리기(본문 받기·'읽음' 저장)가 끝난 뒤 ⋯를 연다(share-article.spec.mjs와 같은 까닭).
async function savedSettled(page, detail) {
  await expect(page.locator(`#readingView .rd-row[data-rd-open="${READ_ID}"]`)).not.toHaveClass(/is-unread/);
  await expect(detail.locator('[data-rd-prose] p').first()).toBeVisible();
}
const texts = page => page.evaluate(() => window.__bridge.filter(m => m.startsWith('out:text:')).map(m => JSON.parse(m.slice('out:text:'.length))));

test('폰 앱(새 판) 390: 저장한 글 ⋯ [공유] → 앱 공유 창(제목 + 원래 주소), 복사하지 않음', async ({ page }) => {
  test.setTimeout(60000);
  await fakeBridge(page, 2);
  const { errors, detail } = await openSavedDoc(page, 390, { title: '예시 기사 하나' });
  await savedSettled(page, detail);
  await detail.locator('[data-rd-head-more]').click();
  await page.locator('#rdRowMenu').getByRole('button', { name: '공유' }).click();
  await expect.poll(() => texts(page)).toEqual([{ title: '예시 기사 하나', text: '예시 기사 하나\nhttps://example.com/a' }]);
  expect(await page.evaluate(() => window.__copied)).toEqual([]);
  expect(errors).toEqual([]);
});

test('폰 앱(새 판) 390: 읽을 거리 원문 ⋯ [공유] → 앱 공유 창', async ({ page }) => {
  test.setTimeout(60000);
  await fakeBridge(page, 2);
  const { errors, detail } = await openNewsDoc(page, 390);
  const url = await detail.locator('.ds-doc-top a.nd-site').getAttribute('href');
  await detail.locator('[data-nd-ob-more]').first().click();
  await page.locator('#ndObMenu').getByRole('button', { name: '공유' }).click();
  await expect.poll(async () => (await texts(page)).length).toBe(1);
  const [t] = await texts(page);
  expect(t.text.endsWith('\n' + url)).toBe(true);
  expect(await page.evaluate(() => window.__copied)).toEqual([]);
  expect(errors).toEqual([]);
});

test('폰 앱(옛 판 v1) 390: [공유]는 지금처럼 복사 + 알림(앱 다리로 글을 보내지 않음)', async ({ page }) => {
  test.setTimeout(60000);
  await fakeBridge(page, 1);
  const { errors, detail } = await openSavedDoc(page, 390, { title: '예시 기사 하나' });
  await savedSettled(page, detail);
  await detail.locator('[data-rd-head-more]').click();
  await page.locator('#rdRowMenu').getByRole('button', { name: '공유' }).click();
  await expect.poll(() => page.evaluate(() => window.__copied.at(-1))).toBe('예시 기사 하나\nhttps://example.com/a');
  expect(await noticeText(page)).toBe('복사했어요');
  expect(await texts(page)).toEqual([]);
  expect(errors).toEqual([]);
});
