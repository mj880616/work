import { test, expect } from '@playwright/test';
import { boardFixture, nbNode } from './helpers/note-board-fixture.mjs';

// BOARD-글자8단계(요청 3642, 사용자 결정 2026-12-11 "1~8단계 12·기본·17·21·28·36·48·64px", standard-interactions.md B26). 이름·글은 지어낸 것.
// 막대 [가+]로 8단계(64px)까지 올라가고 거기서 멈춤, [가−]로 내려옴. 상자는 서버 칸(font), 노트 카드는 노트의 그 보드 자리(font)에 저장.
test.describe.configure({ timeout: 60000 });
const BID = 'bk121200';
const SEED = [{ id: 'B1', board_id: BID, body: '포스터 제목', x: 300, y: 380, kind: 'label', shape: 'plain', font: 4 }];
const bar = page => page.locator('[data-note-board] .nb-node-bar');
const px = l => l.evaluate(el => getComputedStyle(el).fontSize);

test('PC: 상자 [가+] 4 → 8단계(64px)에서 멈춤, [가−]로 내려옴, 서버에 저장 · 노트 카드도 8단계 (1280)', async ({ page }) => {
  const { errors, textRows, rows } = await boardFixture(page, 1280, { bid: BID, seed: SEED });
  const n = nbNode(page, '포스터 제목');
  await n.locator('.nb-tx').focus();
  await expect(bar(page)).toBeVisible();
  const up = bar(page).locator('[data-nb-font="1"]'), down = bar(page).locator('[data-nb-font="-1"]');
  const want = { 5: '28px', 6: '36px', 7: '48px', 8: '64px' };
  for (const f of [5, 6, 7, 8]) {
    await up.click();
    await expect.poll(() => textRows[0].font).toBe(f);
    await expect.poll(() => px(n)).toBe(want[f]);
  }
  await expect(up).toBeDisabled();
  await down.click();
  await expect.poll(() => textRows[0].font).toBe(7);
  // 큰 글자 상자도 글이 한 글자씩 꺾이지 않는다(글 길이만큼 늘어나는 폭이 글자 크기를 따름)
  const box = await n.boundingBox();
  expect(box.width).toBeGreaterThan(box.height);
  // 노트 카드: 같은 막대, 8단계까지(노트의 그 보드 자리에 저장)
  const card = page.locator('[data-note-board] [data-nb-card="n1"]');
  await card.locator('.nb-open').focus();
  await expect(bar(page)).toBeVisible();
  for (let i = 0; i < 6; i++) await up.click();
  await expect.poll(() => rows[0].metadata?.boards?.[BID]?.font).toBe(8);
  await expect(up).toBeDisabled();
  await expect.poll(() => px(card)).toBe('64px');
  expect(errors).toEqual([]);
});
