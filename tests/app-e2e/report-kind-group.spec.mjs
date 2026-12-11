// NTK1(요청 #4081, docs/design/report-kind-group.md 4절): 사업 보고 영역 폴더를 열면 노트를 종류 묶음(정기 회의·산하조직·교섭·협의·투쟁·행동·국회·정책·기타)으로
// 보인다. 묶음 머리 = 이름 + 개수(누르면 접기·펴기), 안은 최신(회의 일시) 위, 정기 회의 묶음은 회의 이름 묶음 노트(펼치면 회차). 보통 노트는 묶음 위.
// 노트 줄 메뉴(PC 우클릭·Shift+F10, 폰 ⋯) [종류 바꾸기…] → 고르면 사람 값으로 저장(report_group_by 'user')하고 그 묶음으로 옮겨 보인다. 묶음 노트는 회차 모두를 함께 바꾼다.
// 가짜 서버(합성 노트·가짜 이름만). 폰 412·PC 1280.
import {test, expect} from '@playwright/test';
import {openHome} from './helpers/home-entry.mjs';
import {chooseBasketKind} from './helpers/basket-kind.mjs';
import { openNoteFolderMenu } from './helpers/note-row-menu.mjs';

const SB = 'https://xmlkxfjeagycwttklxjw.supabase.co';
const F = 'c7000000-0000-4000-8000-0000000000f1', ROOT = 'c7000000-0000-4000-8000-0000000000f0';
const id = n => `c7000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const mid = n => `c7100000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const SERIES = id(1), R1 = id(2), R2 = id(3), BR = id(4), BR2 = id(5), NEG = id(6), PEND = id(7), PLAIN = id(8);
const note = (nid, title, at, extra = {}) => ({id: nid, workspace_id: 'w', kind: 'note', title, raw_text: `${title} 본문`, occurred_at: at, created_at: at, updated_at: at,
  archived_at: null, ai_export_allowed: true, attachments: [], metadata: {folder_id: F, folder: '가상 사업'}, parent_note_id: null, record_kind: null, record_ref: null, deleted_at: null, tags: [], doc: null, ...extra});
const meeting = (n, at, group, by, also = null) => ({id: mid(n), meeting_at: at, report_group: group, report_group_by: by, report_group_why: null, report_group_also: also});

async function fixture(page, width) {
  await page.setViewportSize({width, height: 900});
  const errors = [], patches = [];
  page.on('pageerror', e => errors.push(e.message));
  await openHome(page);
  const notes = [
    note(PLAIN, '영역 메모', '2026-12-08T01:00:00Z'),
    note(SERIES, '가상지부 운영위원회', '2026-12-09T01:00:00Z', {record_kind: 'report_series'}),
    note(R1, '11.03 가상지부 운영위원회', '2026-11-03T01:00:00Z', {record_kind: 'report', record_ref: mid(1), parent_note_id: SERIES}),
    note(R2, '12.09 가상지부 운영위원회', '2026-12-09T01:00:00Z', {record_kind: 'report', record_ref: mid(2), parent_note_id: SERIES}),
    note(BR, '가상지회 정기총회', '2026-12-07T01:00:00Z', {record_kind: 'report', record_ref: mid(3)}),
    note(BR2, '가상지회 간담회', '2026-11-30T01:00:00Z', {record_kind: 'report', record_ref: mid(4)}),
    note(NEG, '가상부처 담당관 면담', '2026-12-05T01:00:00Z', {record_kind: 'report', record_ref: mid(5)}),
    note(PEND, '가상 위원회 의견 모임', '2026-12-03T01:00:00Z', {record_kind: 'report', record_ref: mid(6)}),
  ];
  const meetings = [meeting(1, '2026-11-03T01:00:00Z', 'regular', 'series'), meeting(2, '2026-12-09T01:00:00Z', 'regular', 'series', ['branch']),
    meeting(3, '2026-12-07T01:00:00Z', 'branch', 'word'), meeting(4, '2026-11-30T01:00:00Z', 'branch', 'word'),
    meeting(5, '2026-12-05T01:00:00Z', 'negotiation', 'word', ['policy']), meeting(6, '2026-12-03T01:00:00Z', null, null)];
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_notes', r => {
    const req = r.request(), q = new URL(req.url()).searchParams;
    const pick = x => (!q.get('kind') || 'eq.' + x.kind === q.get('kind')) && (!q.get('id') || 'eq.' + x.id === q.get('id'));
    return req.method() === 'GET' ? r.fulfill({json: notes.filter(pick).map(x => structuredClone(x))}) : r.fulfill({status: 500, json: {}});
  });
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_note_folders', r => r.request().method() === 'GET'
    ? r.fulfill({json: [{id: ROOT, workspace_id: 'w', parent_id: null, name: '사업 보고', sort_order: 1024, created_at: '2026-10-01T00:00:00Z'},
      {id: F, workspace_id: 'w', parent_id: ROOT, name: '가상 사업', sort_order: 1024, created_at: '2026-10-01T00:00:00Z'}]}) : r.fulfill({status: 500, json: {}}));
  await page.route(SB + '/rest/v1/app_record_links?**', r => (new URL(r.request().url()).searchParams.has('note_id') ? r.fulfill({json: []}) : r.fallback()));
  // 종류 읽기(report-group-data.js)·[종류 바꾸기] 저장. 운영 트리거처럼 사람 값이면 이유를 지운다.
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_meetings', r => {
    const req = r.request(), q = new URL(req.url()).searchParams;
    if (!String(q.get('select') || '').includes('report_group')) return r.fallback();
    if (req.method() === 'GET') return r.fulfill({json: meetings.map(x => structuredClone(x))});
    if (req.method() === 'PATCH') {
      const ids = (q.get('id') || '').replace(/^in\.\(|\)$/g, '').split(','), body = req.postDataJSON();
      patches.push({ids: [...ids].sort(), body});
      const hit = meetings.filter(m => ids.includes(m.id));
      for (const m of hit) Object.assign(m, body, {report_group_why: null}, body.report_group_by === null ? {report_group: m.id === mid(6) ? null : 'branch', report_group_by: m.id === mid(6) ? null : 'word'} : {});
      return r.fulfill({json: hit.map(x => structuredClone(x))});
    }
    return r.fulfill({status: 500, json: {}});
  });
  // NTK1 ③: 규칙으로 못 정한 보고가 있으면 화면이 서버 AI에 kind 하나만 한 번 맡긴다(기다리지 않음, 지금 화면은 그대로).
  const ai = [];
  await page.route(SB + '/functions/v1/ai-assist', r => { ai.push(r.request().postDataJSON()); return r.fulfill({json: {ok: true, kind: 'report_group', saved: 1}}); });
  await page.evaluate(() => window.KPTURouter.go('basket'));
  await chooseBasketKind(page, 'note');
  await expect(page.locator('[data-nx-count]')).toHaveText(`노트 · ${notes.length}`);
  return {patches, errors, ai};
}
const rowsBox = page => page.locator('[data-note-rows]');
// 목록 모양: 묶음 머리 '[이름 개수]', 노트 줄은 노트 id 뒤 4자리.
const shape = page => rowsBox(page).locator('[data-nx-rgroup], [data-nx-note]').evaluateAll(els => els.map(el => el.dataset.nxRgroup
  ? `[${el.querySelector('.nx-rgroup-name').textContent} ${el.querySelector('.nx-rgroup-n').textContent}${el.getAttribute('aria-expanded') === 'true' ? '' : ' 접힘'}]`
  : el.dataset.nxNote.slice(-4)));
async function openArea(page) {
  if ((page.viewportSize()?.width || 0) > 760) {
    await page.locator(`[data-nx-tree] [data-nx-folder="${ROOT}"] [data-nx-tog]`).click();
    await page.locator(`[data-nx-tree] [data-nx-folder="${F}"] .ft-main`).click();
  } else {
    await rowsBox(page).locator(`[data-nx-folder="${ROOT}"] .ft-main`).click(); // 폰: 이름 누르기 = 그 자리 펼치기
    await openNoteFolderMenu(page, F, { root: '#noteRows', menu: false });
    await page.locator('#noteDocMenu [data-nx-enter]').click();
  }
}

// 노트 줄 메뉴 열기(기준표 C11, input-kind.mjs rowDotsShown): PC 1280 마우스는 줄 끝 ⋯가 없으니 줄 우클릭(via='key'면 줄 초점 + Shift+F10),
// 폰은 줄 끝 ⋯를 누른다. 어느 길이든 같은 #noteDocMenu가 열린다.
async function openRowMenu(page, noteId, via = 'mouse') {
  const row = rowsBox(page).locator(`[data-nx-note="${noteId}"]`);
  if ((page.viewportSize()?.width || 0) > 760) {
    await expect(row.locator('[data-note-row-more]'), 'PC 마우스 줄에는 ⋯가 없다').toHaveCount(0);
    if (via === 'key') { await row.locator('[data-note-row]').focus(); await page.keyboard.press('Shift+F10'); }
    else await row.locator('[data-note-row]').click({button: 'right', position: {x: 12, y: 8}});
  } else await row.locator('[data-note-row-more]').click();
  await expect(page.locator('#noteDocMenu [data-nx-report-kind]')).toBeVisible();
}

for (const width of [1280, 412]) {
  test.describe(`NTK1 영역 폴더 종류 묶음 — ${width}`, () => {
    // ⋯ 판정은 폭이 아니라 입력 방식(input-kind.mjs): PC 1280 = 마우스, 폰 412 = 손가락.
    test.use({hasTouch: width <= 760, isMobile: false});
    test('영역 폴더를 열면 보통 노트 위, 종류 묶음(빈 묶음 없음)·개수·최신 위, 정기 회의는 묶음 노트 → 펼치면 회차, 태그는 작게', async ({page}) => {
      const f = await fixture(page, width);
      await openArea(page);
      await expect.poll(() => shape(page)).toEqual(['0008', '[정기 회의 1묶음 · 2]', '0001', '[산하조직 2]', '0004', '0005', '[교섭·협의 1]', '0006', '[기타 1]', '0007']);
      await expect(rowsBox(page).locator(`[data-nx-note="${NEG}"] .nx-rg-also`)).toHaveText(/국회·정책/);
      // 묶음 노트를 펼치면 회차(지금 하위 노트 펼치기 그대로).
      await rowsBox(page).locator(`[data-nx-note="${SERIES}"] [data-nx-sub-tog]`).click();
      await expect.poll(() => shape(page)).toEqual(['0008', '[정기 회의 1묶음 · 2]', '0001', '0003', '0002', '[산하조직 2]', '0004', '0005', '[교섭·협의 1]', '0006', '[기타 1]', '0007']);
      // 머리 줄을 누르면 접기(키보드로도), 다시 누르면 펴기. 초점은 그 머리 줄에 남는다.
      const head = rowsBox(page).locator('[data-nx-rgroup="branch"]');
      await head.click();
      await expect(rowsBox(page).locator('[data-nx-rgroup="branch"]')).toHaveAttribute('aria-expanded', 'false');
      await expect(rowsBox(page).locator(`[data-nx-note="${BR}"]`)).toHaveCount(0);
      await expect(rowsBox(page).locator('[data-nx-rgroup="branch"]')).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(rowsBox(page).locator(`[data-nx-note="${BR}"]`)).toBeVisible();
      // 새 px 없이 목록 줄 기준 글자(머리 줄은 meta 크기).
      const size = await head.evaluate(el => [getComputedStyle(el).fontSize, getComputedStyle(document.documentElement).getPropertyValue('--ds-text-meta').trim()]);
      expect(size[0]).toBe(size[1]);
      expect(f.ai.filter(b => b.kind === 'report_group')).toEqual([{kind: 'report_group'}]); // 한 번만, kind만
      expect(f.errors).toEqual([]);
    });

    test('줄 메뉴(PC 우클릭·Shift+F10 / 폰 ⋯) [종류 바꾸기…]: 고르면 사람 값으로 저장하고 그 묶음으로 옮겨 보인다, 사람 값이면 [자동으로 되돌리기]', async ({page}) => {
      const f = await fixture(page, width);
      await openArea(page);
      await expect.poll(() => shape(page)).toContain('[기타 1]');
      await openRowMenu(page, PEND);
      await page.locator('#noteDocMenu [data-nx-report-kind]').click();
      const menu = page.locator('#noteDocMenu');
      await expect(menu.locator('[data-nx-report-kind-set]')).toHaveText(['정기 회의', '산하조직', '교섭·협의', '투쟁·행동', '국회·정책', '기타'].map(x => new RegExp(x)));
      await expect(menu.locator('.nx-rk-why')).toHaveText('아직 정하는 중');
      await expect(menu.locator('[data-nx-report-kind-set="auto"]')).toHaveCount(0);
      await menu.locator('[data-nx-report-kind-set="policy"]').click();
      await expect.poll(() => f.patches).toEqual([{ids: [mid(6)], body: {report_group: 'policy', report_group_by: 'user'}}]);
      await expect.poll(() => shape(page)).toEqual(['0008', '[정기 회의 1묶음 · 2]', '0001', '[산하조직 2]', '0004', '0005', '[교섭·협의 1]', '0006', '[국회·정책 1]', '0007']);
      // 사람 값이면 ✓와 [자동으로 되돌리기].
      await openRowMenu(page, PEND, 'key'); // PC는 키보드 길(Shift+F10)로도 같은 메뉴
      await page.locator('#noteDocMenu [data-nx-report-kind]').click();
      await expect(menu.locator('[data-nx-report-kind-set="policy"]')).toHaveAttribute('aria-checked', 'true');
      await menu.locator('[data-nx-report-kind-set="auto"]').click();
      await expect.poll(() => f.patches.at(-1)).toEqual({ids: [mid(6)], body: {report_group: null, report_group_by: null}});
      await expect.poll(() => shape(page)).toContain('[기타 1]');
      // 묶음 노트는 회차 모두를 함께.
      await openRowMenu(page, SERIES);
      await page.locator('#noteDocMenu [data-nx-report-kind]').click();
      await expect(menu.locator('.nx-rk-why')).toHaveText('자동: 같은 회의 이름 2회 이상');
      await menu.locator('[data-nx-report-kind-set="action"]').click();
      await expect.poll(() => f.patches.at(-1)).toEqual({ids: [mid(1), mid(2)].sort(), body: {report_group: 'action', report_group_by: 'user'}});
      await expect.poll(() => shape(page)).toEqual(['0008', '[산하조직 2]', '0004', '0005', '[교섭·협의 1]', '0006', '[투쟁·행동 2]', '0001', '[기타 1]', '0007']);
      expect(f.errors).toEqual([]);
    });
  });
}
