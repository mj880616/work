// TG-방별보기(요청함 10/30 11:28, 사용자 결정 "OKAY"): 텔레그램 소식 위쪽 [날짜별 | 방별]. 방별은 방마다 한 줄(방 이름 · 마지막 날짜 · 소식 있는 날 수 / 최근 한 줄),
// 누르면 PC는 오른쪽 칸·폰은 다음 화면에 그 방의 날짜를 최근부터 이어서(날짜 머리·그날 요약·소식 줄, 원문은 접어 둠), 아래로 내리면 옛 날짜를 이어 불러온다.
// 고른 보기는 서버 화면 기억(view_prefs.tg_view), 새로고침 제자리는 주소(?by=room&room=…). 폴더·고정·방 메뉴가 방별에서도 같이 동작.
// 서버는 흉내(helpers/tg-room-day-server.mjs, view-prefs-server.mjs). 방·폴더 이름은 모두 지어낸 것. 시계는 2026-10-06 10:00(한국)으로 고정.
import {test,expect} from '@playwright/test';
import {openHome} from './helpers/home-entry.mjs';
import {installTgServer,telegramRows,F,T} from './helpers/tg-room-day-server.mjs';
import {installViewPrefsServer} from './helpers/view-prefs-server.mjs';
import {screenFind} from './helpers/screen-find.mjs';
import {clickView} from './helpers/shell-navigation.mjs';
const SB='https://xmlkxfjeagycwttklxjw.supabase.co';
const A6='room-a|2026-10-06',A5='room-a|2026-10-05',A0='room-a|2026-09-20';

async function fixture(page,{width=1440,prefs=null}={}){
 await page.setViewportSize({width,height:860});
 const items=telegramRows(),errors=[],writes=[];let server,saved;
 page.on('pageerror',e=>errors.push(e.message));page.on('console',e=>{if(e.type()==='error'&&!/Failed to load resource/.test(e.text()))errors.push(e.text());});
 const home=await openHome(page,{beforeLoad:async()=>{
  saved=await installViewPrefsServer(page,prefs);
  for(const path of ['app_tg_senders','app_tg_day_senders'])await page.route(u=>u.origin===SB&&u.pathname==='/rest/v1/'+path,r=>r.fulfill({json:[]}));
  server=await installTgServer(page,{items,writes,folders:[{id:F.work,name:'가상 업무'}],rooms:[{room_key:'room-b',room_label:'예시 간부방',folder_id:F.work}],roomPins:true});
 }});
 return {errors,writes,server,prefs:saved||home.prefs};
}
async function openTelegram(page,width){
 if(width!==884)await clickView(page,'telegram'); // NAV-파일·읽기합침 D: 내 프로필 메뉴 안 줄
 else{await page.waitForFunction(()=>!!window.KPTURouter?.go);await page.evaluate(()=>window.KPTURouter.go('telegram'));}
 await expect(page.locator('#telegramView')).toBeVisible();
 await expect(page.locator('#telegramView [data-tg-rd]').first()).toBeVisible();
}
const press=async(page,locator,width)=>{await expect(locator).toBeVisible();if(width<761)await locator.tap();else await locator.click();};
const roomKeys=view=>view.locator('#tgList [data-tg-roomrow]').evaluateAll(els=>els.map(e=>e.dataset.tgRoomrow));
const dayKeys=view=>view.locator('#tgDetail [data-tg-rday]').evaluateAll(els=>els.map(e=>e.dataset.tgRday));
// 아래로 내리기: 방 상세 끝의 [이전 날 더 보기]가 있으면 화면에 보이게 내린 뒤 그때의 날 목록.
const scrolledDayKeys=async(page,view)=>{await page.evaluate(()=>document.querySelector('#tgDetail [data-tg-rolder]')?.scrollIntoView({block:'end'}));return dayKeys(view);};

for(const width of [1440,884,412])test.describe(`방별 ${width}`,()=>{
 test.use({hasTouch:width<761});
 test(`[방별] → 방 한 줄 → 그 방의 날짜를 최근부터 이어서, 내리면 옛 날짜, [날짜별]은 그대로, 선택한 보기는 서버에 ${width}`,async({page})=>{
  const f=await fixture(page,{width});
  await openTelegram(page,width);
  const view=page.locator('#telegramView'),sw=view.locator('[data-tg-bysw]');
  await expect(sw.locator('button')).toHaveText(['날짜별','방별']);
  await expect(sw.locator('[data-tg-by="day"]')).toHaveAttribute('aria-pressed','true');
  await expect(view.locator('[data-tg-day]').first()).toBeVisible();
  await press(page,sw.locator('[data-tg-by="room"]'),width);
  await expect(sw.locator('[data-tg-by="room"]')).toHaveAttribute('aria-pressed','true');
  await expect.poll(()=>f.prefs.value?.tg_view).toBe('room');
  await expect(page).toHaveURL(/[?&]by=room(?:&|$)/);
  // 방마다 한 줄, 최근 소식 순. 날짜 머리 없이 방 이름 · 마지막 날짜 · 날 수 / 최근 한 줄.
  await expect(view.locator('[data-tg-day]')).toHaveCount(0);
  expect(await roomKeys(view)).toEqual(['room-a','-1001234567','room-b']);
  const a=view.locator('[data-tg-roomrow="room-a"]');
  await expect(a.locator('.feed-rn')).toContainText('가상지부 단톡');
  await expect(a.locator('[data-tg-roomday]')).toHaveText('10.06 (화) · 2일');
  await expect(a.locator('.feed-rl')).toHaveText('교섭 일정 연기와 자료 요청');
  // 방을 누르면 그 방의 날짜가 최근부터: 날짜 머리 · 그날 요약 · 소식 줄(원문은 접힘). 끝이 보이면 옛 날짜(9/20)를 이어 불러온다.
  await press(page,a.locator('[data-tg-roomopen]'),width);
  const detail=view.locator('#tgDetail');
  await expect(detail.locator('.feed-detail-name')).toHaveText('가상지부 단톡');
  await expect.poll(()=>scrolledDayKeys(page,view),{timeout:15000}).toEqual([A6,A5,A0]);
  await expect.poll(async()=>{await scrolledDayKeys(page,view);return detail.locator('[data-tg-rolder]').count();},{timeout:15000}).toBe(0);
  const d6=detail.locator(`[data-tg-rday="${A6}"]`);
  await expect(d6.locator('.feed-rday-head')).toHaveText('10. 6. (화)');
  await expect(d6.locator('[data-tg-daybox]')).toContainText('교섭이 다음 주 화요일로 미뤄졌다.');
  // S67-45: 날마다 요약만 이어서 보이고, 그날 소식 줄·원문은 접혀 있다(상자 오른쪽 위 작은 [소식 n]·[원문 n]).
  await expect(detail.locator('[data-tg-di]')).toHaveCount(0);
  await expect(detail.locator('[data-tg-raw]')).toHaveCount(0);
  await expect(d6.locator('[data-tg-rexp]')).toHaveText('소식 2');
  await expect(d6.locator('[data-tg-rraw]')).toHaveText('원문 5');
  await expect(d6.locator('[data-tg-rexp]')).toHaveAttribute('aria-expanded','false');
  // 요약이 없는 옛 날(9/20)은 '요약 없음' 상자에 소식 제목만, 소식 줄은 접힘.
  const d0=detail.locator(`[data-tg-rday="${A0}"]`);
  await expect(d0.locator('[data-tg-daybox] .feed-k')).toHaveText('요약 없음');
  await expect(d0.locator('[data-tg-daybox]')).toContainText('아주 옛 공지');
  await expect(page).toHaveURL(/[?&]room=room-a(?:&|$)/);
  // [소식 2] → 그날 소식 줄(원문은 아직 접힘) → 소식 줄을 누르면 원문.
  await press(page,d6.locator('[data-tg-rexp]'),width);
  await expect(d6.locator('[data-tg-di]')).toHaveCount(2);
  await expect(d6.locator('[data-tg-rexp]')).toHaveAttribute('aria-expanded','true');
  await expect(detail.locator('[data-tg-raw]')).toHaveCount(0);
  await expect(detail.locator(`[data-tg-rday="${A5}"] [data-tg-di]`)).toHaveCount(0);
  await press(page,d6.locator('[data-tg-open]').first(),width);
  await expect(d6.locator('[data-tg-raw]')).toBeVisible();
  // [원문 n] → 그날 소식 줄과 원문이 모두 펼쳐지고, 다시 누르면 원문만 접힌다. [소식 n]을 다시 누르면 그날이 접힌다.
  const d5=detail.locator(`[data-tg-rday="${A5}"]`);
  await press(page,d5.locator('[data-tg-rraw]'),width);
  await expect(d5.locator('[data-tg-raw]')).toHaveCount(1);
  await expect(d5.locator('[data-tg-raw]')).toContainText('기자회견 10. 8. 11시 확정');
  await press(page,d5.locator('[data-tg-rraw]'),width);
  await expect(d5.locator('[data-tg-raw]')).toHaveCount(0);
  await expect(d5.locator('[data-tg-di]')).toHaveCount(1);
  await press(page,d5.locator('[data-tg-rexp]'),width);
  await expect(d5.locator('[data-tg-di]')).toHaveCount(0);
  if(width>=761){
   // PC·폴드 펼침: 왼쪽 방 목록과 오른쪽 칸이 나란히(칸 폭 끌기 경계 있음).
   await expect(view.locator('#tgList')).toBeVisible();
   const lb=await view.locator('#tgList').boundingBox(),db=await detail.boundingBox();expect(db.x).toBeGreaterThan(lb.x+lb.width-2);
   await expect(view.locator('#tgSplit [role="separator"]')).toHaveCount(1);
   await expect(a).toHaveClass(/is-selected/);
  }else{
   // 폰: 다음 화면. 뒤로 가기는 방 목록으로.
   await expect(view.locator('#tgList')).toBeHidden();
   await page.goBack();
   await expect(view.locator('#tgList')).toBeVisible();await expect(detail).toBeHidden();
   await expect(page).not.toHaveURL(/[?&]room=/);
   expect(await roomKeys(view)).toEqual(['room-a','-1001234567','room-b']);
  }
  // [날짜별]로 돌아가면 날짜 아래 방 한 줄 그대로, 고른 보기는 서버에.
  await press(page,sw.locator('[data-tg-by="day"]'),width);
  await expect(view.locator('[data-tg-roomrow]')).toHaveCount(0);
  await expect(view.locator('[data-tg-day]').first()).toHaveText('10. 6. (화)');
  await expect(view.locator(`[data-tg-rd="${A6}"] [data-tg-rdopen]`)).toBeVisible();
  await expect.poll(()=>f.prefs.value?.tg_view).toBe('day');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  expect(f.errors).toEqual([]);
 });
});

test.describe('마우스 PC',()=>{test.use({hasTouch:false});
test('PC 1440: 서버에 방별이 기억돼 있으면 방별로 열리고, 폴더 거르기·방 메뉴(고정)·새로고침 제자리가 방별에서도 동작',async({page})=>{
 const f=await fixture(page,{width:1440,prefs:{tg_view:'room'}});
 await openTelegram(page,1440);
 const view=page.locator('#telegramView'),menu=page.locator('#tgRowMenu');
 await expect(view.locator('[data-tg-by="room"]')).toHaveAttribute('aria-pressed','true');
 expect(await roomKeys(view)).toEqual(['room-a','-1001234567','room-b']);
 // 폴더 칩: 그 폴더의 방만.
 await view.locator('.feed-chiprow').getByRole('button',{name:'가상 업무'}).click();
 expect(await roomKeys(view)).toEqual(['room-b']);
 await view.locator('.feed-chiprow [data-tg-folder=""]').click();
 // 방 줄 오른쪽 클릭: [고정][폴더로][보관](이 날 한 줄 삭제는 없음). 고정하면 맨 위 고정 칸에 📌.
 await view.locator('[data-tg-roomrow="room-b"] .feed-rl').click({button:'right'});
 await expect(menu.locator('button')).toHaveText(['고정','폴더로','보관']);
 await menu.getByRole('button',{name:'고정',exact:true}).click();
 await expect.poll(()=>f.writes.filter(w=>w.rpc==='app_feed_room_pin').map(w=>w.body)).toEqual([{p_room_key:'room-b',p_pinned:true}]);
 await expect(view.locator('[data-tg-pinrooms] [data-tg-roomrow="room-b"] [data-tg-pinned] svg')).toHaveCount(1);
 expect(await roomKeys(view)).toEqual(['room-b','room-a','-1001234567']);
 // 방을 열고 새로고침해도 방별·그 방 그대로(주소), 보기 고르기는 다시 저장하지 않는다.
 await view.locator('[data-tg-roomrow="room-b"] [data-tg-roomopen]').click();
 await expect.poll(()=>scrolledDayKeys(page,view),{timeout:15000}).toEqual(['room-b|2026-10-06','room-b|2026-10-03']);
 await expect(page).toHaveURL(/[?&]by=room&room=room-b(?:&|$)|[?&]room=room-b&by=room(?:&|$)/);
 const patches=f.prefs.patches.length;
 await page.reload();await expect(page.locator('#appView')).toHaveClass(/kptu-ui-ready/);
 await expect(page.locator('#telegramView')).toBeVisible();
 await expect(view.locator('#tgDetail .feed-detail-name')).toHaveText('예시 간부방');
 await expect.poll(()=>scrolledDayKeys(page,view),{timeout:15000}).toEqual(['room-b|2026-10-06','room-b|2026-10-03']);
 await expect(view.locator('[data-tg-by="room"]')).toHaveAttribute('aria-pressed','true');
 expect(f.prefs.patches.slice(patches).filter(p=>p&&'tg_view' in p&&p.tg_view!=='room')).toEqual([]);
 expect(f.errors).toEqual([]);
});
});

// TG-보기바꿈높이같게(요청함 11/08 00:26): [날짜별]↔[방별]을 바꿔도 목록 위 머리 줄 높이가 같아 첫 방 줄이 같은 높이에서 시작하고,
// 방 줄도 같은 세 줄 부품(방 이름 / 한 줄 요약 / 작은 줄)이라 줄 높이가 같다. 방별 머리 줄은 글자 없는 빈 줄.
// 줄·머리 줄 자리는 한 순간에 함께 잰다(V92-STAB2): 화면은 #tgList를 그대로 두고 안쪽만 다시 그린다(늦게 오는 재료가 오면 한 번 더).
// 줄을 먼저 찾아 두고 따로 재면 그 사이 다시 그려져 문서에서 떨어진 옛 줄이 자리 0으로 잡혔다(사실: 날짜별 줄이 모두 y 0·높이 0, 머리 줄은 170).
const snap=(view,headSel)=>view.locator('#tgList').evaluate((box,headSel)=>{const b=e=>{const r=e.getBoundingClientRect();return {y:Math.round(r.top),h:Math.round(r.height)};};const h=box.querySelector(headSel);return {rows:[...box.querySelectorAll('.feed-feed [data-tg-rd]')].map(b),head:h&&b(h)};},headSel);
for(const width of [1440,884,412])test.describe(`보기 바꿈 높이 ${width}`,()=>{
 test.use({hasTouch:width<761});
 test(`[날짜별]↔[방별]: 첫 줄 위치·줄 높이 같음, 방별 머리 줄은 빈 줄 ${width}`,async({page})=>{
  const f=await fixture(page,{width});
  await openTelegram(page,width);
  const view=page.locator('#telegramView'),sw=view.locator('[data-tg-bysw]');
  await expect(view.locator('[data-tg-day]').first()).toBeVisible();
  const {rows:day,head:dayHead}=await snap(view,'[data-tg-day]');
  await press(page,sw.locator('[data-tg-by="room"]'),width);
  await expect(view.locator('[data-tg-roomrow]').first()).toBeVisible();
  const head=view.locator('[data-tg-roomhead]');
  await expect(head).toHaveCount(1);
  expect((await head.textContent()).trim()).toBe('');
  const {rows:room,head:hb}=await snap(view,'[data-tg-roomhead]');
  expect(Math.abs(hb.y-dayHead.y)).toBeLessThanOrEqual(1);
  expect(Math.abs(hb.h-dayHead.h)).toBeLessThanOrEqual(1);
  expect(Math.abs(room[0].y-day[0].y)).toBeLessThanOrEqual(1);
  // 줄 높이: 두 보기의 모든 줄이 같은 높이(내용만 다름). 방별 날짜·날 수는 작은 줄(.feed-ft) 자리.
  const hs=[...new Set([...day,...room].map(r=>r.h))];
  expect(Math.max(...hs)-Math.min(...hs)).toBeLessThanOrEqual(1);
  await expect(view.locator('[data-tg-roomrow="room-a"] .feed-ft [data-tg-roomday]')).toHaveText('10.06 (화) · 2일');
  await expect(view.locator('[data-tg-roomrow="room-a"] .feed-rn [data-tg-roomday]')).toHaveCount(0);
  // 돌아가도 같은 자리.
  await press(page,sw.locator('[data-tg-by="day"]'),width);
  await expect(view.locator('[data-tg-day]').first()).toBeVisible();
  await expect(view.locator('[data-tg-roomhead]')).toHaveCount(0);
  expect(Math.abs((await snap(view,'[data-tg-day]')).rows[0].y-day[0].y)).toBeLessThanOrEqual(1);
  expect(f.errors).toEqual([]);
 });
});

// S67-45 TG-방상세요약먼저(요청함 11/20 21:33): 방 상세 찾기(S70-57부터 찾을 글자는 맨 위 칸 '텔레그램 소식에서 찾기', 방 안 칸은 없음) — 그 방 소식의 원문·요약·제목을 서버(소유자 읽기 표)에서 찾고,
// 찾은 줄을 누르면 그날을 펼쳐 그 소식 원문으로 옮긴다. 옛 날(불러온 14일 밖)이면 그날까지 이어 불러온다. 캡처는 KPTU_SHOTS가 있을 때만.
const SHOTS45=process.env.KPTU_SHOTS?'docs/design/screens/s67-45/':'';
for(const width of [1440,412])test.describe(`방 상세 찾기 ${width}`,()=>{
 test.use({hasTouch:width<761});
 test(`찾기 → 찾은 소식 → 그날 펼치고 원문으로, 옛 날도, 없으면 한 줄 ${width}`,async({page})=>{
  const f=await fixture(page,{width,prefs:{tg_view:'room'}}),finds=[];
  page.on('request',r=>{const u=new URL(r.url());if(u.pathname==='/rest/v1/app_feed_items'&&u.searchParams.get('or'))finds.push(Object.fromEntries(u.searchParams));});
  await openTelegram(page,width);
  const view=page.locator('#telegramView'),detail=view.locator('#tgDetail');
  await press(page,view.locator('[data-tg-roomrow="room-a"] [data-tg-roomopen]'),width);
  await expect(detail.locator(`[data-tg-rday="${A6}"] [data-tg-daybox]`)).toContainText('교섭이 다음 주 화요일로 미뤄졌다.');
  if(SHOTS45)await page.screenshot({path:`${SHOTS45}room-days-${width}.png`});
  await expect(detail.locator('input')).toHaveCount(0);
  const input=await screenFind(page);
  await expect(input).toHaveAttribute('placeholder','텔레그램 소식에서 찾기');
  // 원문에만 있는 글자.
  await input.fill('두 시로');await input.press('Enter');
  const found=detail.locator('[data-tg-found] [data-tg-found-go]');
  await expect(found).toHaveCount(1);
  await expect(found.first()).toContainText('10.06 (화) 09:31');
  await expect(found.first()).toContainText('다음 주 화요일 두 시로 잡혔어요');
  expect(finds.at(-1).room_key).toBe('eq.room-a');expect(finds.at(-1).source).toBe('eq.telegram');expect(finds.at(-1).hidden_at).toBe('is.null');
  expect(finds.at(-1).or).toBe('(raw_text.ilike."*두 시로*",summary.ilike."*두 시로*",title.ilike."*두 시로*")');
  await press(page,found.first(),width);
  const hit=detail.locator(`[data-tg-di="${T.a1}"]`);
  await expect(hit).toHaveClass(/is-found/);
  await expect(hit.locator('[data-tg-raw]')).toContainText('다음 주 화요일 두 시로 잡혔어요');
  await expect(detail.locator(`[data-tg-rday="${A6}"] [data-tg-rexp]`)).toHaveAttribute('aria-expanded','true');
  await expect(hit.locator('[data-tg-open]')).toBeFocused();
  await expect(hit).toBeInViewport();
  if(SHOTS45)await page.screenshot({path:`${SHOTS45}room-find-${width}.png`});
  // 옛 날(9/20)의 원문.
  await input.fill('옛 공지');await input.press('Enter');
  await expect(found).toHaveCount(1);
  await press(page,found.first(),width);
  const old=detail.locator(`[data-tg-di="${T.aOld}"]`);
  await expect(old.locator('[data-tg-raw]')).toContainText('옛 공지',{timeout:15000});
  await expect(old).toBeInViewport();
  // 없는 글자는 한 줄, 칸을 비우면 닫힌다.
  await input.fill('없는 글자');await input.press('Enter');
  await expect(detail.locator('[data-tg-find-status]')).toHaveText('찾은 소식 없음');
  await input.fill('');
  await expect(detail.locator('[data-tg-find-status]')).toHaveCount(0);
  await expect(input).toHaveValue('');
  if(width<761){await page.goBack();await expect(view.locator('#tgList')).toBeVisible();await expect(detail).toBeHidden();}
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  expect(f.errors).toEqual([]);
 });
});
