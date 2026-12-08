// V91-BR2(이슈 3763, 사용자 2026-12-08 10:44 "주간 보고 2. 1) 요약 진행 상황 칸에서 묶음 사이 빈 줄·묶음 제목 굵게가 안 됨 → 서식을 자유롭게"):
// 2. 1) 사업요약표 진행 칸 = 노트와 같은 편집기 작은 모양(app/cell-doc-edit.js). 칸 안 Enter = 줄바꿈(두 번 = 빈 줄), 굵게 = PC Ctrl+B·폰 서식 줄 [굵게],
// 저장 = 칸을 떠날 때(바깥 누름), Esc = 버리기. 저장한 빈 줄·굵게는 표 보기에서도, 다시 열어도 그대로(칸 글 = 줄·빈 줄·**굵게**, app/cell-format.mjs).
// PC 1280 마우스·폰 412 터치. 서버는 가짜, 이름·글은 모두 합성 값. 시계 2026-11-17(화). (한글 파일 쪽은 tests/cell-format.test.mjs·journal.spec.mjs)
import {test,expect} from '@playwright/test';
import {baseState,mockApp,signIn} from './helpers/filter-chip-fixture.mjs';
import {testOrigin} from './helpers/test-origin.mjs';
import {installBusinessNowServer} from './helpers/business-now-server.mjs';
import {docOf,docInput,expectDocOpen,expectDocValue} from './helpers/cell-doc.mjs';

test.use({timezoneId:'Asia/Seoul'});
const SB='https://xmlkxfjeagycwttklxjw.supabase.co',NOW='2026-11-17T01:00:00Z',W='2026-11-16';
const EMPTY='산자부 대응';
const WANT='**합성 묶음 가**\n- 하나\n\n**합성 묶음 나**\n- 둘';

async function open(page,width){
  const s=baseState();
  await page.setViewportSize({width,height:900});
  await page.clock.setFixedTime(new Date(NOW));
  await mockApp(page,s);
  await page.route(`${SB}/rest/v1/app_weekly_exec_requests**`,route=>route.fulfill({status:200,contentType:'application/json',body:'[]'}));
  const db=await installBusinessNowServer(page,{});
  await signIn(page,testOrigin+'/app/?view=reports');await page.waitForFunction(()=>window.KPTUViewLoader?.isLoaded('meetings'));
  const box=page.locator('#meetingsView #bizWeekBox');
  await expect(box).toBeVisible();
  if(await box.evaluate(el=>el.tagName==='DETAILS'&&!el.open))await box.locator(':scope > summary').click();
  await expect(box.locator('.biz-sum-table')).toBeVisible();
  await expect.poll(()=>db.fills.length).toBe(1); // 처음 채우기가 끝나 표가 다시 그려진 뒤에 누른다
  return {box,db};
}
const rowOf=(box,name)=>box.locator('.biz-sum-table tbody tr',{has:box.page().locator('td:nth-child(1), td:nth-child(2)',{hasText:name})}).first();
const press=async cell=>{const inner=cell.locator('.biz-hand-line, .biz-now-empty').first(),hit=(await inner.count())?inner:cell;await hit.scrollIntoViewIfNeeded();await hit.click()};

for(const [kind,width,touch] of [['PC 마우스',1280,false],['폰 터치',412,true]])test.describe(kind,()=>{
  test.use({hasTouch:touch});
  test(`${width}px: 표 칸 Enter 줄바꿈·빈 줄·굵게 → 바깥 누름 저장 → 표 보기·다시 열기 그대로, Esc 는 버림 (${kind})`,async({page})=>{
    const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
    const {box,db}=await open(page,width);
    const row=rowOf(box,EMPTY);
    await press(row.locator('[data-bp-cell="progress"]'));
    await expectDocOpen(row);
    // 작은 서식 줄(노트와 같은 단추 줄)이 칸 위에 있다. 칸 글자에 남지 않는 서식(글자색·표 등)은 단추가 없다.
    await expect(docOf(row).locator('.ed-tools')).toBeVisible();
    await expect(docOf(row).locator('.ed-tools [data-ed-cmd="color"],.ed-tools [data-ed-cmd="table"],.ed-tools [data-ed-cmd="highlight"]')).toHaveCount(0);
    // 굵게: 폰은 서식 줄 [굵게], PC는 처음 묶음 제목을 서식 줄 [굵게]로, 다음 묶음 제목을 Ctrl+B로.
    let n=0;
    const bold=async()=>{
      n++;
      if(width>760&&n>2)return page.keyboard.press('Control+b');
      const b=docOf(row).locator('.ed-tools [data-ed-cmd="strong"]');
      await expect(b).toBeVisible();
      await b.click();
    };
    await bold();await page.keyboard.type('합성 묶음 가');await bold();
    await page.keyboard.press('Enter');await page.keyboard.type('- 하나');
    await page.keyboard.press('Enter');await page.keyboard.press('Enter'); // 빈 줄(Enter 는 저장이 아니다)
    await bold();await page.keyboard.type('합성 묶음 나');await bold();
    await page.keyboard.press('Enter');await page.keyboard.type('- 둘');
    await expectDocValue(row,WANT);
    await expect(docInput(row).locator('strong')).toHaveText(['합성 묶음 가','합성 묶음 나']);
    expect(db.writes.filter(w=>w.space_id==='child-a2')).toEqual([]); // 아직 저장 안 함
    // 바깥 누름 = 저장(서버 지금 상황 칸 글자에 서식 표기 그대로).
    await box.locator('.biz-sum-table thead th').first().click();
    await expect(box.locator('[data-bp-status]')).toHaveText('저장했어요.');
    await expect(docOf(row)).toHaveCount(0);
    expect(db.writes.at(-1)).toMatchObject({space_id:'child-a2',week_start:W,body:WANT});
    // 표 보기: 굵은 묶음 제목 두 줄과 그 사이 빈 줄(한 줄 높이).
    const lines=row.locator('[data-bp-box="progress"] .biz-hand-line');
    await expect(lines).toHaveCount(5);
    await expect(row.locator('[data-bp-box="progress"] .biz-hand-line strong')).toHaveText(['합성 묶음 가','합성 묶음 나']);
    const gap=row.locator('.cell-gap');
    await expect(gap).toHaveCount(1);
    expect(await lines.nth(2).evaluate(el=>el.classList.contains('cell-gap'))).toBe(true);
    expect((await gap.boundingBox()).height).toBeGreaterThan(8);
    expect(await row.locator('.biz-hand-line strong').first().evaluate(el=>Number(getComputedStyle(el).fontWeight))).toBeGreaterThanOrEqual(600);
    await expect(row.locator('[data-bp-box="progress"]')).not.toContainText('**');
    // 다시 열면 같은 글·같은 굵게. 고치다 Esc = 버림(저장 요청 없음).
    await press(row.locator('[data-bp-cell="progress"]'));
    await expectDocOpen(row);
    await expectDocValue(row,WANT);
    await expect(docInput(row).locator('strong')).toHaveText(['합성 묶음 가','합성 묶음 나']);
    await expect(docInput(row).locator('p')).toHaveCount(5);
    const writes=db.writes.length;
    await page.keyboard.type(' 버릴 글');
    await docInput(row).press('Escape');
    await expect(docOf(row)).toHaveCount(0);
    expect(db.writes.length).toBe(writes);
    await expect(row.locator('[data-bp-box="progress"]')).not.toContainText('버릴 글');
    await expect(row.locator('[data-bp-box="progress"] .biz-hand-line strong')).toHaveText(['합성 묶음 가','합성 묶음 나']);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth<=1)).toBe(true);
    await page.screenshot({path:test.info().outputPath(`cell-format-${width}.png`)});
    expect(errors).toEqual([]);
  });
});
