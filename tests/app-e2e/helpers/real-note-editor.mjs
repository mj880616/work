import {expect} from '@playwright/test';
import {openHome} from './home-entry.mjs';
import {chooseBasketKind} from './basket-kind.mjs';
import {noteMenuAction} from './note-menu.mjs';
import {noteField} from './note-editor.mjs';
// 실제 앱 CSS 전부를 불러온 채로 노트 편집기를 연다(V88-UI2 ③).
// ed-editor-fixture.html은 편집기 CSS만 불러서, 정리함의 공용 단추 규칙(ui-standard.css 등 #id 규칙)이 .ed-* 규칙을 이기는 것을 못 잡았다.
// 편집기 모양(테두리·높이·배경)을 지키는 시험은 이 열기 방법으로 돌린다. 합성 노트 1개만 쓴다.
const SB = 'https://xmlkxfjeagycwttklxjw.supabase.co';
const NOTE = {id: 'n-real', workspace_id: 'w', kind: 'note', title: '합성 노트', raw_text: '첫째 줄\n\n둘째 줄\n\n셋째 줄', occurred_at: '2026-10-05T01:00:00Z', created_at: '2026-10-05T01:00:00Z', updated_at: '2026-10-16T01:00:00Z', archived_at: null, ai_export_allowed: true, attachments: [], metadata: {}};
export async function openRealNoteEditor(page, width) {
  await page.setViewportSize({width, height: 900});
  await openHome(page);
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_notes', r => {
    const q = new URL(r.request().url()).searchParams;
    if (r.request().method() !== 'GET') return r.fulfill({status: 500, json: {}});
    if (q.get('metadata')) return r.fulfill({json: []});
    const hit = (!q.get('kind') || q.get('kind') === 'eq.note') && (!q.get('id') || q.get('id') === 'eq.' + NOTE.id);
    return r.fulfill({json: hit ? [NOTE] : []});
  });
  await page.route(SB + '/rest/v1/app_record_links?**', r => r.fulfill({json: []}));
  await page.evaluate(() => window.KPTURouter.go('basket'));
  await chooseBasketKind(page, 'note');
  await page.locator('[data-note-host] [data-note-row]').filter({hasText: '합성 노트'}).click();
  await noteMenuAction(page, 'data-note-edit');
  const field = noteField(page);
  await expect(field).toBeVisible();
  await field.click();
  return field;
}
export const edBar = page => page.locator('[data-note-detail] .ed-bar');
