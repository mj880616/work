import { test, expect } from '@playwright/test';
import { boardFixture, nbEditor, nbNode, SB } from './helpers/note-board-fixture.mjs';

// 흔들림 이슈 4076 원인: 보드를 연 직후 상자 목록을 아직 읽는 중에 [+ 상자]를 누르면 입력칸 없이 버려졌다.
// 이제는 다 읽은 뒤 그 [+ 상자]가 그대로 열린다(붙여넣기와 같은 기다림). 상자 목록 답을 일부러 늦춰 재현한다. 이름·글은 지어낸 것.
test.describe.configure({ timeout: 60000 });
const BID = 'bk121500';

test('PC: 상자 목록을 읽는 중에 누른 [+ 상자]도 다 읽은 뒤 입력칸이 열린다 (1280)', async ({ page }) => {
  const { errors, textCalls } = await boardFixture(page, 1280, { bid: BID, open: false });
  let release; const gate = new Promise(r => { release = r; });
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_note_board_texts', async r => {
    if (r.request().method() === 'GET') await gate; // 첫 읽기를 붙잡아 둔다
    return r.fallback();
  });
  await page.locator('[data-read-bar-item="board"]:visible').click();
  await expect(page.locator('[data-note-board] [data-nb-card]')).toHaveCount(1);
  await page.locator('[data-nb-add-text]').click();
  await expect(nbEditor(page)).toHaveCount(0); // 아직 읽는 중
  release();
  await expect(nbEditor(page)).toBeFocused();
  await page.keyboard.type('열자마자'); await page.keyboard.press('Enter');
  await expect(nbNode(page, '열자마자')).toHaveCount(1);
  await expect.poll(() => textCalls.filter(c => c.method === 'POST').length).toBe(1);
  expect(errors).toEqual([]);
});
