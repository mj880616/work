// V90-BR1F(검증 판정 '남은 문제 1'): 편집기·서식 보기(.ed-doc) 안의 굵게(strong·b)는 화면 기준 굵기 규칙(ui-standard.css 굵기 400·500)이 아니라
// 편집기 자체 굵기(굵게 = 700)를 따른다. 규칙 한 곳(:not(.ed-doc *))에서 풀리는지 사업 보고 작은 칸·보기 화면·노트 화면 편집기에서 본다.
// 편집기 밖 화면 제목(의도된 500)은 그대로. 실제 앱 CSS 전부로 PC 1280, 가짜 서버만 쓴다(합성 자료).
import {test, expect} from '@playwright/test';
import {signInWithSession} from './helpers/session-login.mjs';
import {openMeetingResult} from './helpers/meeting-open.mjs';
import {openRealNoteEditor} from './helpers/real-note-editor.mjs';

const BASE = process.env.APP_E2E_ORIGIN || 'http://127.0.0.1:8123';
const SB = 'https://xmlkxfjeagycwttklxjw.supabase.co';
const MEETING = {id: 'meeting-1', workspace_id: 'ws', title: '합성 운영 회의', series_name: '합성 운영 회의', meeting_at: '2026-10-10T10:00:00Z', transcript_text: '합성 원문 첫 줄', notes: '', transcript_doc: null, notes_doc: null, created_by: 'owner', updated_at: '2026-10-10T10:00:00Z'};
const BOLD = '<p><strong>합성 굵게</strong> 보통 <b>합성 비</b></p>';
const weights = (loc, sel) => loc.locator(sel).evaluateAll(els => els.map(e => +getComputedStyle(e).fontWeight));
const paste = (locator, html) => locator.evaluate((el, html) => { el.focus(); const dt = new DataTransfer(); dt.setData('text/html', html); dt.setData('text/plain', ''); el.dispatchEvent(new ClipboardEvent('paste', {clipboardData: dt, bubbles: true, cancelable: true})); }, html);

async function bootMeeting(page) {
  await page.setViewportSize({width: 1280, height: 900});
  const state = {meeting: {...MEETING}, errors: []};
  page.on('pageerror', e => state.errors.push(e.message));
  await page.route(`${SB}/**`, async route => {
    const req = route.request(), path = new URL(req.url()).pathname;
    const ok = data => route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(data)});
    if (path === '/auth/v1/token') return ok({access_token: 'test-access', refresh_token: 'test-refresh', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: {id: 'owner'}});
    if (path === '/auth/v1/user') return ok({id: 'owner', email: 'owner@example.org'});
    if (path === '/rest/v1/app_workspace_members') return ok([{workspace_id: 'ws', user_id: 'owner', role: 'owner', workspace: {id: 'ws', name: '테스트'}}]);
    if (path === '/rest/v1/app_workspaces') return ok([{id: 'ws', name: '테스트'}]);
    if (path === '/rest/v1/app_meetings') {
      if (req.method() === 'PATCH') Object.assign(state.meeting, req.postDataJSON(), {updated_at: new Date().toISOString()});
      return ok([state.meeting]);
    }
    if (path === '/functions/v1/google-calendar') return ok({connected: false, enabled: false, selected: [], calendars: [], events: []});
    if (path === '/functions/v1/google-tasks') return ok({tasks: []});
    if (path.startsWith('/rest/v1/rpc/')) return ok(null);
    return ok([]);
  });
  await page.goto(`${BASE}/app/login/?return=${encodeURIComponent(BASE + '/app/?view=meetings')}`);
  await signInWithSession(page, 'owner@example.org');
  await expect(page.locator('#appView')).toHaveClass(/kptu-ui-ready/, {timeout: 15000});
  return state;
}

test('PC 1280: 사업 보고 작은 칸·보기 화면의 굵게는 700, 화면 제목은 그대로 500', async ({page}) => {
  const state = await bootMeeting(page);
  // 편집기 밖 화면 제목(의도된 굵기)은 그대로.
  const outside = await weights(page, '#meetingsView h2:visible');
  expect(outside.length).toBeGreaterThan(0);
  for (const w of outside) expect(w, '편집기 밖 화면 제목').toBe(500);
  await openMeetingResult(page, 'meeting-1');
  const modal = page.locator('#meetingRoundDetailModal');
  await modal.locator('#mrdMore').click();
  await modal.locator('#mrdMoreMenu [data-mrd-more="edit"]').click();
  const input = modal.locator('.record-doc[data-record-doc="mrdEditTranscript"] .ed-input');
  await expect(input).toBeVisible();
  await paste(input, BOLD);
  await expect(input.locator('strong').first()).toHaveText('합성 굵게');
  const small = await weights(input, 'strong, b');
  expect(small.length).toBeGreaterThanOrEqual(2);
  for (const w of small) expect(w, '작은 칸 안 굵게').toBeGreaterThanOrEqual(700);
  await modal.locator('#mrdSaveEdit').click();
  await expect(modal.locator('#mrdEditor')).toBeHidden();
  const view = modal.locator('#mrdResult');
  await expect(view.locator('strong').first()).toHaveText('합성 굵게');
  for (const w of await weights(view, 'strong, b')) expect(w, '보기 화면 안 굵게').toBeGreaterThanOrEqual(700);
  // 창 안 화면 제목(편집기 밖)은 그대로 500.
  for (const w of await weights(modal, '.modal-head h2:visible')) expect(w, '창 제목').toBe(500);
  expect(state.errors).toEqual([]);
});

test('PC 1280: 노트 화면 편집기의 굵게는 700, 노트 화면 제목은 그대로 500', async ({page}) => {
  const field = await openRealNoteEditor(page, 1280);
  await paste(field, BOLD);
  await expect(field.locator('strong').first()).toHaveText('합성 굵게');
  const inEditor = await weights(field, 'strong, b');
  expect(inEditor.length).toBeGreaterThanOrEqual(2);
  for (const w of inEditor) expect(w, '노트 편집기 안 굵게').toBeGreaterThanOrEqual(700);
  for (const w of await weights(page, '#basketView .basket-head h2:visible')) expect(w, '노트 화면 제목').toBe(500);
});
