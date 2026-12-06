// S86-03 NOTE-첨부접기: 노트 첨부 목록은 열 때마다 접혀 있다. 줄을 눌러 보거나 크기·보임을 재는 시험은 먼저 펼친다.
export async function openNoteFiles(page) {
  const head = page.locator('[data-note-detail] [data-note-files-toggle]');
  await head.waitFor({state: 'visible'});
  if ((await head.getAttribute('aria-expanded')) !== 'true') await head.click();
  await page.locator('[data-note-detail] [data-note-files-list]').waitFor({state: 'visible'});
}
