import { test, expect } from '@playwright/test';
import { openHome } from './helpers/home-entry.mjs';
import { chooseBasketKind } from './helpers/basket-kind.mjs';

// V92-NT1 (요청 #3801): PC 노트 [폴더] 보기에서 '최근'을 누르면 오른쪽 칸에 5개로 묶지 않고 노트를 다 보인다(긴 목록은 칸 안에서 스크롤).
// 폰·좁은 화면(761 미만)은 지금 그대로 — 상자에 5개 + [더보기]. 노트 40개·폴더 1개는 가짜 자료다.
test.use({ hasTouch: true });
const SB = 'https://xmlkxfjeagycwttklxjw.supabase.co';
const COUNT = 40;
async function fixture(page, width) {
  await page.setViewportSize({ width, height: 900 });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await openHome(page);
  const rows = Array.from({ length: COUNT }, (_, i) => {
    const at = new Date(Date.UTC(2026, 9, 1, 0, 0, 0) + i * 3600e3).toISOString();
    return { id: `n${i + 1}`, workspace_id: 'w', kind: 'note', title: `가짜 노트 ${i + 1}`, raw_text: `가짜 노트 ${i + 1} 본문`, occurred_at: at, created_at: at, updated_at: at, archived_at: null, ai_export_allowed: true, attachments: [], metadata: i % 2 ? { folder: '회의' } : {} };
  });
  const folders = [{ id: '00000000-0000-4000-8000-000000000001', workspace_id: 'w', parent_id: null, name: '회의', sort_order: 1024, created_at: '2026-10-01T00:00:00Z' }];
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_notes', r => {
    const q = new URL(r.request().url()).searchParams;
    if (r.request().method() !== 'GET') return r.fulfill({ status: 500, json: {} });
    const pick = x => (!q.get('kind') || 'eq.' + x.kind === q.get('kind')) && (!q.get('id') || 'eq.' + x.id === q.get('id'));
    return r.fulfill({ json: rows.filter(pick).slice(Number(q.get('offset') || 0)).map(x => structuredClone(x)) });
  });
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_note_folders', r => r.request().method() === 'GET' ? r.fulfill({ json: structuredClone(folders) }) : r.fulfill({ status: 500, json: {} }));
  await page.route(SB + '/rest/v1/app_record_links?**', r => { const q = new URL(r.request().url()).searchParams; return q.has('note_id') ? r.fulfill({ json: [] }) : r.fallback(); });
  await page.evaluate(() => window.KPTURouter.go('basket'));
  await chooseBasketKind(page, 'note');
  await expect(page.locator('[data-nx-count]')).toHaveText(`노트 · ${COUNT}`);
  return { errors };
}

for (const width of [1280, 884]) test(`PC·폴드 펼침 ${width}: 최근 오른쪽 칸에 5개로 묶지 않고 노트 ${COUNT}개를 다 보인다`, async ({ page }) => {
  const f = await fixture(page, width);
  await expect(page.locator('[data-nx-tree] [data-nx-recent-item]')).toHaveClass(/ft-current/);
  await expect(page.locator('[data-nx-here]')).toHaveText(`최근 · ${COUNT}`);
  await expect(page.locator('#noteRows [data-note-row]')).toHaveCount(COUNT);
  // 가장 최근에 고친 노트가 맨 위(수정한 날 순).
  await expect(page.locator('#noteRows [data-note-row]').first()).toHaveAttribute('data-note-row', `n${COUNT}`);
  expect(f.errors).toEqual([]);
});

test(`폰 412: 최근은 지금 그대로 — 상자에 5개 + [더보기](누르면 15개)`, async ({ page }) => {
  const f = await fixture(page, 412);
  await expect(page.locator('[data-nx-recent] [data-note-row]')).toHaveCount(5);
  await expect(page.locator('#noteRows [data-note-row]')).toHaveCount(0);
  await page.locator('[data-nx-recent-more]').tap();
  await expect(page.locator('[data-nx-recent] [data-note-row]')).toHaveCount(15);
  expect(f.errors).toEqual([]);
});
