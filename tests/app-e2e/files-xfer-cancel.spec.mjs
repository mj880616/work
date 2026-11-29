import { test, expect } from '@playwright/test';
import { start, openFiles } from './helpers/files-server.mjs';
// FILES-전송취소(2026-11-29 사용자 요청 "멈춘거 그냥 취소하는 방법이 필요"): 전송 목록 멈춘·실패한 줄 [취소](확인 한 번, 되돌리기 없음),
// 머리 '멈춘 것 모두 취소'(멈춘·실패 줄만, 보내는 중 줄은 그대로), 다 취소하면 아래 전송 줄도 사라진다. 서버는 흉내(이름은 모두 가짜).
const root = page => page.locator('#filesRoot');
const edgeCalls = (server, action) => server.calls.filter(c => c.what === 'edge' && c.action === action);
const id = n => `b0000000-0000-4000-8000-${String(900 + n).padStart(12, '0')}`;
const job = (n, o) => ({ id: id(n), kind: 'copy', origin: 'cloud', src_source: 'od', src_id: 'OD!' + n, dest_source: 'gd', dest_parent: null, name: `가짜 파일 ${n}.pdf`,
  result_name: null, same_name: null, is_folder: false, size_bytes: 62000, big: false, status: 'paused', sent_bytes: 0, result_item_id: null, kept_original: false,
  error_code: null, created_at: `2026-10-06T01:00:0${n}Z`, finished_at: null, ...o });

for (const width of [412, 1280]) {
  test(`${width}: 멈춘 줄 [취소] → 확인 한 번 → 줄 빠짐·이어 올리기 자리 닫힘, '멈춘 것 모두 취소'는 멈춘·실패 줄만, 다 취소하면 전송 줄 사라짐`, async ({ page }) => {
    test.setTimeout(90000);
    const { errors, server } = await start(page, width);
    server.jobsHold = true;
    const slot = 'https://upload.example.test/slot/901';
    server.slots[slot] = { bytes: 0, size: 62000, puts: 0 };
    server.jobs.push(
      job(1, { origin: 'device', src_source: 'dev', src_id: null, name: '가짜 붙여넣은 그림.png', _slot: slot }),
      job(2, {}),
      job(3, { status: 'failed', error_code: 'no_space' }),
      job(4, { status: 'running', sent_bytes: 1000 }));
    await page.reload();
    await openFiles(page, width);
    const strip = root(page).locator('[data-fx-xfer]');
    await expect(strip).toBeVisible();
    await strip.locator('[data-fx-jobs-open]').click();
    const jobs = root(page).locator('[data-fx-jobs]');
    await expect(jobs.locator('.fx-job')).toHaveCount(4);
    const line = n => jobs.locator(`[data-fx-job="${id(n)}"]`);
    // 줄 끝 자리(.row-acts): 클라우드 사이 줄은 [이어 하기]/[다시] 다음에 빨간 글자 [취소]. 보내는 중 줄은 [멈춤]만.
    // 기기 줄(멈춤)은 [취소]만 — [이어 업로드]·'같은 파일을 다시 선택' 안내·파일 선택 창 길은 없앰(2026-11-29 사용자 "걍 없애").
    await expect(line(1).locator('.row-acts button')).toHaveText(['취소']);
    await expect(line(1).locator('[data-fx-job-act]')).toHaveCount(0);
    await expect(line(1)).not.toContainText('이어 업로드');
    await expect(line(1)).not.toContainText('다시 선택');
    await expect(root(page).locator('[data-fx-refile]')).toHaveCount(0);
    let chooser = false;
    page.on('filechooser', () => { chooser = true; });
    await line(1).locator('.fx-job-t').click();
    await expect(line(2).locator('.row-acts button')).toHaveText(['이어 하기', '취소']);
    await expect(line(3).locator('.row-acts button')).toHaveText(['다시', '취소']);
    await expect(line(4).locator('.row-acts button')).toHaveText(['멈춤']);
    await expect(line(1).locator('[data-fx-job-cancel]')).toHaveClass(/is-danger/);
    await expect(line(1).locator('[data-fx-job-cancel]')).toHaveAttribute('aria-label', "'가짜 붙여넣은 그림.png' 전송 취소");
    await expect(jobs.locator('.fx-jobs-h button')).toHaveText(['모두 멈춤', '멈춘 것 모두 취소', '✕']);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const box = await line(1).boundingBox(), btn = await line(1).locator('[data-fx-job-cancel]').boundingBox();
    expect(btn.x + btn.width).toBeLessThanOrEqual(box.x + box.width + 1);
    expect(btn.y).toBeGreaterThanOrEqual(box.y - 1);
    // 한 줄 [취소]: 확인 한 번(되돌리기 없음). [닫기]면 아무 일 없음.
    await line(1).locator('[data-fx-job-cancel]').click();
    const ask = page.locator('.kptu-ask');
    await expect(ask.locator('.kptu-ask-text')).toHaveText("'가짜 붙여넣은 그림.png' 전송을 취소할까요?");
    await expect(ask.locator('.kptu-ask-note')).toHaveText('이미 보낸 파일은 그대로 두고, 남은 전송만 끝내요');
    await ask.getByRole('button', { name: '닫기' }).click();
    await expect(ask).toHaveCount(0);
    expect(edgeCalls(server, 'job_cancel')).toHaveLength(0);
    await line(1).locator('[data-fx-job-cancel]').click();
    await ask.getByRole('button', { name: '전송 취소' }).click();
    await expect(line(1)).toHaveCount(0);
    expect(edgeCalls(server, 'job_cancel')[0].body).toEqual({ action: 'job_cancel', confirm: true, ids: [id(1)] });
    expect(server.slotsClosed).toEqual([slot]);
    expect(server.slots[slot]).toBeUndefined();
    await expect(page.locator('.kptu-undo, [data-undo]')).toHaveCount(0);
    expect(chooser, '기기 줄을 눌러도 취소해도 파일 선택 창은 열리지 않는다').toBe(false);
    // 다시 받아 와도(서버 목록) 취소한 줄은 없다.
    await expect.poll(() => edgeCalls(server, 'job_list').length).toBeGreaterThan(1);
    await expect(line(1)).toHaveCount(0);
    // 멈춘 것 모두 취소: 멈춘·실패 줄(2·3)만 — 보내는 중 줄(4)은 그대로.
    await jobs.locator('[data-fx-jobs-cancel]').click();
    await expect(ask.locator('.kptu-ask-text')).toHaveText('멈춘 전송 2개를 모두 취소할까요?');
    await ask.getByRole('button', { name: '전송 취소' }).click();
    await expect(jobs.locator('.fx-job')).toHaveCount(1);
    await expect(line(4).locator('.row-acts button')).toHaveText(['멈춤']);
    expect(edgeCalls(server, 'job_cancel')[1].body.ids.slice().sort()).toEqual([id(2), id(3)]);
    expect(server.jobs.find(j => j.id === id(4)).status).toBe('running');
    await expect(jobs.locator('[data-fx-jobs-cancel]')).toHaveCount(0);
    // 남은 줄도 멈춰 → 아래 전송 줄 'n개 멈춤 · [다시]' → 모두 취소하면 전송 줄이 사라진다.
    await line(4).locator('[data-fx-job-act="pause"]').click();
    await expect(line(4).locator('.row-acts button')).toHaveText(['이어 하기', '취소']);
    await jobs.locator('[data-fx-jobs-close]').click();
    await expect(strip.locator('b')).toHaveText('1개 멈춤');
    await expect(strip.locator('[data-fx-xfer-retry]')).toBeVisible();
    await strip.locator('[data-fx-jobs-open]').click();
    await jobs.locator('[data-fx-jobs-cancel]').click();
    await ask.getByRole('button', { name: '전송 취소' }).click();
    await expect(jobs.locator('.fx-job')).toHaveCount(0);
    await jobs.locator('[data-fx-jobs-close]').click();
    await expect(strip).toBeHidden();
    // 새로 고침해도 전송 줄은 다시 생기지 않는다(서버가 끝냈다).
    await page.reload();
    await openFiles(page, width);
    await expect.poll(() => edgeCalls(server, 'job_list').length).toBeGreaterThan(3);
    await expect(root(page).locator('[data-fx-xfer]')).toBeHidden();
    expect(errors).toEqual([]);
  });
}
