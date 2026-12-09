import {test, expect} from '@playwright/test';
import {openHome} from './helpers/home-entry.mjs';
import {edWin, edWinText} from './helpers/note-editor.mjs';
// DUP1 B(요청 #3969): 새 노트 쓰기 창에 긴 본문을 쓰고 파일 2개를 [첨부]하면(같은 자료 안내에서 [그래도 업로드]) 창 아래 첨부 칸이
// 44px로 눌려 '파일당 100MiB까지'가 본문 끝 위에, 첨부 줄 두 개가 서로·[첨부]·[저장] 단추 위에 겹쳐 그려졌다.
// 원인: 창(세로 flex) 아래 첨부 칸이 줄어들 수 있는 칸(flex-shrink 1)인데 최소 높이를 44px로 직접 정해 내용 높이 아래로 눌렸다.
// 지킴: 첨부 줄이 여러 개여도 서로·단추와 겹치지 않고, 첨부 칸은 본문 칸 아래에서 시작한다(본문 끝이 첨부 칸에 가리지 않음).
test.use({hasTouch: true});
const PDF = Buffer.alloc(4096, 1);
const DOC = '55555555-5555-4555-8555-555555555555';

async function fixture(page, width) {
  await page.setViewportSize({width, height: width > 760 ? 900 : 800});
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await openHome(page);
  // 같은 이름·크기 자료 하나가 내 작업공간 자료실에 있다(첫 파일만).
  await page.route('**/rest/v1/app_documents?**', r => {
    const url = decodeURIComponent(r.request().url());
    if (!url.includes('file_name=in.')) return r.fallback();
    const ws = /workspace_id=eq\.([^&]+)/.exec(url)?.[1];
    return r.fulfill({json: url.includes('"가 자료.pdf"') && ws ? [{id: DOC, title: '가 자료', file_name: '가 자료.pdf', file_size: PDF.length, file_id: 'drive_doc_a', mime_type: 'application/pdf', created_at: '2026-12-01T01:00:00Z'}] : []});
  });
  await page.route('**/rest/v1/app_library_folder_items?**', r => r.fulfill({json: []}));
  await page.route('**/rest/v1/app_library_folders?**', r => r.fulfill({json: []}));
  await page.route('**/rest/v1/app_task_attachments?**', r => r.fulfill({json: []}));
  await page.evaluate(async () => { const {openNoteWindow} = await import('/app/note-window.js'); openNoteWindow({title: '새 노트'}); });
  await expect(edWin(page)).toBeVisible();
  return {errors};
}
const overlap = (a, b) => a.x < b.x + b.width - 0.5 && b.x < a.x + a.width - 0.5 && a.y < b.y + b.height - 0.5 && b.y < a.y + a.height - 0.5;

for (const width of [412, 1280]) test(`새 노트 쓰기 창: 첨부 2개 + 긴 본문에서 첨부 칸이 겹치지 않음 ${width}`, async ({page}) => {
  const {errors} = await fixture(page, width);
  const w = edWin(page);
  await edWinText(page).click();
  await page.keyboard.insertText(Array.from({length: 60}, (_, i) => `본문 ${i + 1}째 줄`).join('\n'));
  await w.locator('#edwNoteAttach').setInputFiles([
    {name: '가 자료.pdf', mimeType: 'application/pdf', buffer: PDF},
    {name: '나 자료.pdf', mimeType: 'application/pdf', buffer: Buffer.alloc(8192, 2)},
  ]);
  const ask = page.locator('.kptu-ask.same-file-ask');
  await expect(ask).toBeVisible();
  await ask.getByRole('button', {name: '그래도 업로드'}).click();
  await expect(ask).toHaveCount(0);
  const rows = w.locator('[data-edw-attach] [data-basket-file]');
  await expect(rows).toHaveCount(2);
  // 자판이 닫힌 상태(폰에서 [저장] 줄이 보이는 상태)에서 잰다.
  await page.evaluate(() => document.activeElement?.blur?.());
  await expect(w.locator('[data-edw-save]')).toBeVisible();
  const box = sel => w.locator(sel).first().boundingBox();
  const [r1, r2, clip, save, hint, body, foot] = await Promise.all([
    rows.nth(0).boundingBox(), rows.nth(1).boundingBox(), box('[data-basket-clip]'), box('[data-edw-save]'),
    box('[data-basket-hint]'), box('.ed-window-body'), box('.ed-window-foot'),
  ]);
  expect(overlap(r1, r2)).toBe(false);
  for (const r of [r1, r2]) { expect(overlap(r, clip)).toBe(false); expect(overlap(r, save)).toBe(false); }
  expect(overlap(hint, body)).toBe(false);
  // 첨부 칸은 본문 칸이 끝난 곳에서 시작하고, 첨부 칸 안 것(안내·줄)이 그 칸 밖(위 본문·아래 [저장] 줄)으로 넘치지 않는다.
  expect(foot.y).toBeGreaterThanOrEqual(body.y + body.height - 1);
  for (const r of [hint, r1, r2, clip]) { expect(r.y).toBeGreaterThanOrEqual(foot.y - 1); expect(r.y + r.height).toBeLessThanOrEqual(foot.y + foot.height + 1); }
  expect(save.y).toBeGreaterThanOrEqual(foot.y + foot.height - 1);
  // 본문 칸은 끝까지 내려 볼 수 있다(마지막 줄이 본문 칸 안에 보임).
  const last = w.locator('.ed-window-body .ProseMirror').getByText('본문 60째 줄');
  await last.scrollIntoViewIfNeeded();
  const lb = await last.boundingBox();
  expect(lb.y + lb.height).toBeLessThanOrEqual(body.y + body.height + 1);
  expect(errors).toEqual([]);
});
