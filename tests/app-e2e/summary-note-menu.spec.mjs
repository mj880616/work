// V93-FT1(2026-12-09 사용자 결정): 메뉴 [파일] › [자료 요약] 줄은 없고 옛 주소(?view=brief)는 [파일] 화면이다. 그 전(SUMMARY-자료요약노트 ③): 옛 [브리핑 룸] 화면은 없다 — 메뉴 [파일] › [자료 요약]·옛 주소(?view=brief)는 노트의 '자료 요약' 폴더로 간다.
// 같은 자리 점검: 요약 노트 위 '원문' 줄이 상위 노트 줄·글·하위 노트 목록과 겹치지 않는다. 합성 자료만. 폰 412·PC 1280.
import { test, expect } from '@playwright/test';
import { openHome } from './helpers/home-entry.mjs';
import { chooseBasketKind, openForget } from './helpers/basket-kind.mjs';
import { pickBasketView } from './helpers/forget-view.mjs';
const SB = 'https://xmlkxfjeagycwttklxjw.supabase.co';
const F = 'c1000000-0000-4000-8000-000000000001', D = 'c1000000-0000-4000-8000-0000000000d1';
const P = 'c1000000-0000-4000-8000-000000000011', S = 'c1000000-0000-4000-8000-000000000012', K = 'c1000000-0000-4000-8000-000000000013';
const folders = [{id: F, parent_id: null, name: '자료 요약', sort_order: -1, created_at: '2026-12-03T00:00:00Z', color: null}];
const mk = (id, title, extra = {}) => ({id, kind: 'note', title, raw_text: `${title} 본문`, occurred_at: '2026-12-03T01:00:00Z', updated_at: '2026-12-03T01:00:00Z', ai_export_allowed: true, attachments: [], metadata: {}, ...extra});
const notes = [
  mk(P, '예시 상위 노트'),
  mk(S, '요약 · 예시 자료', {parent_note_id: P, metadata: {summary: {doc: D, by: 'user', name: '예시 자료'}}}),
  mk(K, '예시 하위 노트', {parent_note_id: S}),
  mk('c1000000-0000-4000-8000-000000000014', '자료 요약 폴더 안 노트', {metadata: {folder_id: F, summary: {doc: D, by: 'user', name: '다른 자료'}}})
];

async function fixture(page) {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await openHome(page, {});
  await page.route(SB + '/rest/v1/app_note_folders**', r => r.request().method() === 'GET' ? r.fulfill({json: folders}) : r.fulfill({status: 403, json: {}}));
  await page.route(SB + '/rest/v1/app_notes**', r => r.request().method() === 'GET' ? r.fulfill({json: new URL(r.request().url()).searchParams.get('kind') === 'eq.note' ? notes : []}) : r.fulfill({status: 403, json: {}}));
  await page.route(SB + '/rest/v1/app_record_links?**', r => new URL(r.request().url()).searchParams.has('note_id') ? r.fulfill({json: []}) : r.fallback());
  await page.route(SB + '/rest/v1/app_documents?**', r => r.fulfill({json: [{id: D}]}));
  return errors;
}

for (const [name, size] of [['PC 1280', {width: 1280, height: 800}], ['폰 412', {width: 412, height: 800}]]) {
  test.describe(name, () => {
    test.use({viewport: size});

    test('V93-FT1: 라우터 brief = [파일] 화면(옛 브리핑·자료 요약 화면은 없다) · 노트의 자료 요약 폴더는 노트 주소로 그대로 열린다', async ({page}) => {
      const errors = await fixture(page);
      await page.evaluate(() => window.KPTURouter.go('brief'));
      await expect.poll(() => page.evaluate(() => window.KPTURouter.current)).toBe('files');
      await expect(page.locator('#briefView')).toHaveCount(0);
      const at = new URL(page.url());
      at.search = `?view=basket&pane=note&folder=${F}`;
      await page.goto(at.href);
      await expect(page.locator('#basketView')).toBeVisible();
      await expect(page.locator('#basketView')).toHaveAttribute('data-kind', 'note');
      await expect.poll(() => page.evaluate(() => window.KPTURouter.current)).toBe('basket');
      await expect.poll(() => page.evaluate(() => new URLSearchParams(location.search).get('folder'))).toBe(F);
      await expect(page.locator('#briefView')).toHaveCount(0);
      await expect(page.locator('[data-note-row="c1000000-0000-4000-8000-000000000014"]').first()).toBeVisible(); // 폴더 안 요약 노트 줄
      expect(errors).toEqual([]);
    });

    test('요약 노트의 원자료 줄·상위 노트 줄·하위 노트 블록이 서로 겹치지 않고 위에서 아래로 놓인다', async ({page}) => {
      const errors = await fixture(page);
      await openForget(page);
      await pickBasketView(page, 'unclassified');
      await chooseBasketKind(page, 'note');
      await page.locator(`[data-note-row="${P}"]`).click();
      await page.locator('[data-note-read] .ed-subnote', {hasText: '요약 · 예시 자료'}).click(); // NTB2: 하위 노트는 본문 블록
      const detail = page.locator('[data-note-detail]');
      await expect(detail.locator('[data-note-source-line]')).toContainText('예시 자료');
      const box = async sel => { const b = await detail.locator(sel).first().boundingBox(); expect(b, sel).not.toBeNull(); return b; };
      const crumb = await box('[data-note-crumb]'), source = await box('[data-note-summary-source]'), text = await box('[data-basket-read-text]'), subs = await box('[data-note-subs]');
      const bottom = b => b.y + b.height;
      // 순서: 상위 노트 줄 → 원자료 줄 → 글 → 하위 노트 블록(NTB2: 본문 바로 아래) → 정보 줄, 어느 둘도 겹치지 않는다(SUMMARY-원자료줄: 원자료 줄은 글 위).
      const meta = await box('[data-note-meta]');
      expect(bottom(crumb)).toBeLessThanOrEqual(source.y + 1);
      expect(bottom(source)).toBeLessThanOrEqual(text.y + 1);
      expect(bottom(text)).toBeLessThanOrEqual(subs.y + 1);
      expect(bottom(subs)).toBeLessThanOrEqual(meta.y + 1);
      await expect(detail.locator('[data-note-subs] .ed-subnote')).toHaveText(['예시 하위 노트']);
      await expect(detail.locator('[data-note-meta] [data-note-source-line]')).toHaveCount(0);
      expect(errors).toEqual([]);
    });
  });
}
