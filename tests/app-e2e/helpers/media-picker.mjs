// V91-MD1 ② 매체 고르기 창은 두 칸(C안): 왼쪽 묶음 줄을 누르면 오른쪽에 그 묶음 매체가 열린다(고르지 않음).
// 묶음 전체는 오른쪽 맨 위 '「묶음」 전체 보기'(data-lu-move-folder = 묶음 id), 매체 하나는 오른쪽 그 줄. 전체 글·사회운동 전체·언론 전체 줄(t:)은 왼쪽에서 바로 고른다.
import { expect } from '@playwright/test';

export const mediaPicker = page => page.locator('#nwMediaPicker');

// 왼쪽 묶음 줄을 눌러 오른쪽 칸을 연다(이미 열려 있어도 같은 결과).
export async function openPane(page, groupId) {
  await mediaPicker(page).locator(`[data-lu-move-pane="${groupId}"]`).click();
  await expect(mediaPicker(page).locator(`[data-lu-move-pane="${groupId}"]`)).toHaveAttribute('aria-expanded', 'true');
}

// 묶음 칸을 열고 오른쪽 줄 하나(itemId = 묶음 id면 '전체 보기', 아니면 매체 줄 id)를 누른다.
export async function pickMedia(page, groupId, itemId) {
  await openPane(page, groupId);
  await mediaPicker(page).locator(`.lu-move-right [data-lu-move-folder="${itemId}"]`).click();
}

// 왼쪽·오른쪽 줄의 이름만(개수·'선택됨' 꼬리표·첫 글자 네모 제외).
export const leftNames = page => mediaPicker(page).locator('.lu-move-left .lu-move-name');
export const rightNames = page => mediaPicker(page).locator('.lu-move-right .lu-move-name');
