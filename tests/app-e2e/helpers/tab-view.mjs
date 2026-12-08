// ORG-탭안보기메뉴(2026-11-29 사용자 결정, docs/design/approved/org-tab-view-menu.md): 조직 관리 [목록|전체 표]·사업 관리 [목록|달력|사진] 보기 고르기.
// PC(앱 틀 761px~)는 켜진 큰 탭을 다시 눌러 뜨는 작은 메뉴, 폰·폴드는 조직 관리 앱 머리 줄 제목 오른쪽 #soTeamTabs(V90-TB1), 사업 관리 [목록 ▾] 상자.
import { expect } from '@playwright/test';

const PANEL = { team: '#teamView', meetings: '#meetingsView' };
const TEAM_VALUE = { 목록: 'list', '전체 표': 'table', list: 'list', table: 'table' };
const REPORT_LABEL = { list: '목록', calendar: '달력', photo: '사진' };
const TEAM_LABEL = { list: '목록', table: '전체 표' };

export const isPcFrame = page => page.evaluate(() => matchMedia('(min-width:761px)').matches);

/** 큰 탭 안 보기 메뉴로 고른다(PC 전용). tab = 'team' | 'meetings', label = 메뉴 줄 글자. */
export async function pickFromTabMenu(page, tab, label) {
  const button = page.locator(`${PANEL[tab]} [data-orgbiz-tabs] [data-orgbiz-menu="${tab}"]`);
  await button.click();
  const menu = page.locator('#orgbizViewMenu');
  await expect(menu).toBeVisible();
  await menu.getByRole('menuitemradio', { name: label, exact: false }).filter({ hasText: new RegExp(`^✓?${label}$`) }).click();
  await expect(menu).toBeHidden();
}

/** 조직 관리 보기: 'list' | 'table'(또는 '목록' | '전체 표'). */
export async function pickTeamView(page, view) {
  const value = TEAM_VALUE[view] || view;
  if (await isPcFrame(page)) await pickFromTabMenu(page, 'team', TEAM_LABEL[value]);
  else await page.locator(`#soTeamTabs [data-so-view="${value}"]`).click();
}

/** 사업 관리 보기: 'list' | 'calendar' | 'photo'. */
export async function pickReportView(page, value) {
  if (await isPcFrame(page)) await pickFromTabMenu(page, 'meetings', REPORT_LABEL[value]);
  else await page.locator('#reportViewSelect').selectOption(value);
}

/** 사업 관리 보기를 글자로('목록'|'달력'|'사진'). PC는 큰 탭 안 메뉴, 폰·폴드는 [목록 ▾] 상자(칩 창 안이면 부르는 쪽이 먼저 연다). */
export async function pickReportViewLabel(page, label) {
  if (await isPcFrame(page)) await pickFromTabMenu(page, 'meetings', label);
  else await page.locator('#reportViewSelect').selectOption({ label });
}
