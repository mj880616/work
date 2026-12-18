import {test,expect} from '@playwright/test';
import {openHome} from './helpers/home-entry.mjs';
// HOME-급한것(요청 #4510, 고른 안 docs/design/approved/home-urgent.md A①·B①·C①·D①): 홈 맨 위 '급한 것' 한 줄.
// 모의 자료만(openHome, 오늘 = 2026-10-06 10:00): 기한 지난 할 일 1(3일 지남)·오늘 마감 1·진행 중인 일정 1, 원장 기한 지난 약속은 숫자만 모의로 준다.
const SB='https://xmlkxfjeagycwttklxjw.supabase.co';
const ledger=(rows,gate)=>page=>page.route(SB+'/rest/v1/app_ledger_records**',async route=>{if(gate)await gate;return route.fulfill({json:rows});});
for(const width of [412,1280])test(`홈 맨 위 급한 것 한 줄 · 스크롤 없이 · 누르면 펼침 · n일 지남 ${width}`,async({page},info)=>{
 await page.setViewportSize({width,height:width===412?900:800});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await openHome(page,{beforeLoad:()=>ledger([{id:'p1'},{id:'p2'}])(page)});
 const urgent=page.locator('#homeView [data-journal-urgent]'),toggle=urgent.locator('[data-journal-urgent-toggle]'),list=urgent.locator('[data-journal-urgent-list]');
 await expect(toggle).toHaveText('지남 1 · 오늘 마감 1 · 약속 지남 2 · 다음 10:00 오전 일정 (지금)');
 // 새 카드가 아니라 한 줄: 높이가 한 줄 기준(32px 안팎)이고, 첫 화면(스크롤 없이) 안에 있다.
 const box=await toggle.boundingBox();
 expect(box.height).toBeLessThan(44);expect(box.y+box.height).toBeLessThan(width===412?900:800);
 // 폰 412에서도 한 줄이 가로로 넘치지 않는다(제목만 말줄임).
 expect(await toggle.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
 await expect(list).toBeHidden();await expect(toggle).toHaveAttribute('aria-expanded','false');
 await toggle.click();
 await expect(list).toBeVisible();await expect(toggle).toHaveAttribute('aria-expanded','true');
 const over=list.locator('[data-journal-urgent-item="over"]');
 await expect(over).toContainText('지연 항목');await expect(over.locator('[data-journal-urgent-late]')).toHaveText('3일 지남');
 await expect(list.locator('[data-journal-urgent-item="due"]')).toContainText('오늘 항목');
 await expect(list.locator('[data-journal-urgent-item="promise"]')).toHaveText('기한 지난 약속 2건');
 await expect(list.locator('[data-journal-urgent-item="event"]')).toContainText('오전 일정');
 await page.screenshot({path:info.outputPath(`home-urgent-open-${width}.png`)});
 await toggle.click();await expect(list).toBeHidden();
 expect(errors).toEqual([]);
});
test('홈 급한 것: 받는 중에도 같은 높이 자리 · 다 받은 뒤 한 번에(숫자가 바뀌며 깜박이지 않음)',async({page})=>{
 await page.setViewportSize({width:412,height:900});
 let open;const gate=new Promise(r=>{open=r;});
 const heights=[],texts=[];
 await openHome(page,{beforeLoad:()=>ledger([{id:'p1'}],gate)(page)});
 const urgent=page.locator('#homeView [data-journal-urgent]');
 // 원장 숫자가 아직 안 왔다: 같은 높이의 빈 줄 자리, 숫자 글자는 없다.
 await expect(urgent.locator('[data-journal-urgent-wait]')).toBeVisible();
 heights.push((await urgent.boundingBox()).height);texts.push(await urgent.innerText());
 expect(texts[0].trim()).toBe('');
 open();
 await expect(urgent.locator('[data-journal-urgent-toggle]')).toHaveText(/약속 지남 1/);
 heights.push((await urgent.boundingBox()).height);
 expect(Math.abs(heights[1]-heights[0])).toBeLessThanOrEqual(1);
});
test('홈 급한 것: 원장 숫자를 못 받아도 그 칸만 빠지고 나머지 줄은 그대로',async({page})=>{
 await page.setViewportSize({width:412,height:900});
 await openHome(page,{beforeLoad:()=>page.route(SB+'/rest/v1/app_ledger_records**',route=>route.fulfill({status:500,json:{message:'x'}}))});
 await expect(page.locator('#homeView [data-journal-urgent-toggle]')).toHaveText('지남 1 · 오늘 마감 1 · 다음 10:00 오전 일정 (지금)');
});
test('홈 급한 것: 다른 날을 보면 줄이 없다',async({page})=>{
 await page.setViewportSize({width:412,height:900});
 await openHome(page,{beforeLoad:()=>ledger([])(page),query:'?day=2026-10-05'});
 await expect(page.locator('#homeView [data-journal-urgent]')).toBeHidden();
});
