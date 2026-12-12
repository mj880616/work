import { appOrigin } from './helpers/test-origin.mjs';
import {test,expect} from '@playwright/test';
// ORN1 조직 폴더 번호(요청 #4251): 조직 관리 화면이 조직 목록을 읽을 때·순서를 저장할 때 조직 관리 순서(조직 id)를 서버 번호 맞추기 함수에 보내고,
// 폴더 이름이 바뀌었으면 드라이브 맞추기(workspace-drive drive-mirror auto)를 부탁한다. 화면 버튼은 없다. 가짜 서버(?numbers)는 부른 본문만 남긴다.
// 이름은 합성 값(가상가지부 등). 폰 412·PC 1280.
const base=`${appOrigin}/tests/app-e2e/suborganization-filters-canonical-fixture.html`;
const SHOTS=process.env.ORN1_SHOTS;
const rowOf=(page,name)=>page.locator('#soOrganizationList .so-row').filter({has:page.locator('.kptu-list-name',{hasText:new RegExp(`^${name}$`)})});
const gripOf=(page,name)=>rowOf(page,name).locator('[data-so-grip="org"]');
const groupCard=(page,name)=>page.locator(`#soOrganizationList .so-org-group[data-so-group="${name}"]`);
const calls=page=>page.evaluate(()=>structuredClone(window.__numberCalls||[]));
const lastOrder=async page=>{const c=await calls(page);return c.length?c[c.length-1].p_orgs:null};
const idOf=(page,name)=>page.evaluate(n=>window.__orgPosts.findIndex(p=>p.body.name===n)+1,name).then(i=>'org-made-'+i);
// 놓을 곳까지 끌기(org-groups-drag.spec.mjs와 같은 손가락 길).
async function dragTo(page,from,to){
  await from.scrollIntoViewIfNeeded();
  const a=await from.boundingBox();await page.mouse.move(a.x+a.width/2,a.y+a.height/2);await page.mouse.down();
  await page.mouse.move(a.x+a.width/2,a.y+a.height/2+12,{steps:3});
  const b=await to.boundingBox();await page.mouse.move(b.x+b.width/2,b.y+b.height/2,{steps:8});
  await page.mouse.up();
}
async function addOrg(page,name){
  await page.locator('#soTeamMore').click();await page.locator('#soTeamMenu').getByRole('button',{name:'새 담당조직'}).click();await page.locator('#soEditName').fill(name);await page.locator('#soSaveOrg').click();
  await expect(page.locator('#soEditModal')).toBeHidden();await expect(rowOf(page,name)).toHaveCount(1);
}

for(const width of [412,1280])test(`조직 관리 순서가 번호 맞추기로 가고, 더하기·순서 바꾸기를 따라가며, 폴더 이름이 바뀌면 드라이브 맞추기를 부탁 ${width}px`,async({page})=>{
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.setViewportSize({width,height:900});await page.goto(base+'?orgs=none&numbers');
  if(width<761)await page.addStyleTag({content:'body{padding-top:56px}'});
  // 조직이 없으면 부르지 않는다(보기만 해서는 쓰지 않음).
  await expect(page.locator('#soOrganizationList')).toBeVisible();await page.waitForTimeout(300);
  expect(await calls(page)).toEqual([]);
  // 조직을 더할 때마다 따라감(새 조직은 번호가 비어 있어 다시 맞춤, 묶음 없으면 가나다순). 내 작업공간만 보낸다.
  await addOrg(page,'가상다지부');
  await expect.poll(()=>calls(page)).toEqual([{p_workspace:'ws-1',p_orgs:[await idOf(page,'가상다지부')],p_renamed:null}]);
  for(const n of ['가상가지부','가상나지부'])await addOrg(page,n);
  const [ga,na,da]=await Promise.all(['가상가지부','가상나지부','가상다지부'].map(n=>idOf(page,n)));
  await expect.poll(()=>lastOrder(page)).toEqual([ga,na,da]);
  // 폴더 이름이 바뀌었다는 답이면 드라이브 맞추기를 부탁한다.
  await expect.poll(()=>page.evaluate(()=>(window.__driveCalls||[]).length)).toBeGreaterThan(0);
  expect(await page.evaluate(()=>window.__driveCalls[0])).toEqual({mode:'auto'});
  // 순서 바꾸기: 목록 구분을 만들고 '가상나지부'를 그 구분으로 끌면 그 순서로 다시 보낸다.
  await page.locator('#soTeamMore').click();
  await page.locator('#soTeamMenu').getByRole('button',{name:'목록 구분 만들기',exact:true}).click();
  await page.locator('#soGroupName').fill('가상묶음');await page.locator('#soSaveGroup').click();await expect(page.locator('#soGroupModal')).toBeHidden();
  await dragTo(page,gripOf(page,'가상나지부'),groupCard(page,'가상묶음').locator('.so-group-empty'));
  await expect.poll(()=>lastOrder(page)).toEqual([na,ga,da]);
  // 번호가 이미 이 순서와 같으면 다시 읽어도 부르지 않는다(보기만 해서는 쓰지 않음).
  const n=(await calls(page)).length;
  await addOrg(page,'가상라지부');
  await expect.poll(()=>calls(page).then(c=>c.length)).toBe(n+1);
  await page.evaluate(()=>window.dispatchEvent(new Event('kptu:suborganization-updated')));await page.waitForTimeout(300);
  expect((await calls(page)).length).toBe(n+1);
  // 화면 버튼은 없다(번호 붙이기 메뉴·단추 없음).
  await page.locator('#soTeamMore').click();
  await expect(page.locator('#soTeamMenu')).not.toContainText('번호');
  await page.keyboard.press('Escape');
  // 화면이 가로로 넘치지 않는다.
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  if(SHOTS)await page.screenshot({path:`${SHOTS}/org-numbers-${width}.png`,fullPage:true});
  expect(errors).toEqual([]);
});

test('보기만 하는 사람은 번호 맞추기를 부르지 않는다',async({page})=>{
  await page.setViewportSize({width:412,height:900});await page.goto(base+'?role=viewer&numbers');
  await expect(page.locator('#soOrganizationList')).toBeVisible();await page.waitForTimeout(400);
  expect(await calls(page)).toEqual([]);
});

test('함수가 아직 없는 서버(적용 전)에서는 조용히 건너뛰고 화면은 그대로',async({page})=>{
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.setViewportSize({width:1280,height:900});await page.goto(base+'?orgs=none');
  await addOrg(page,'가상가지부');
  await expect(rowOf(page,'가상가지부')).toHaveCount(1);
  expect(await page.evaluate(()=>(window.__driveCalls||[]).length)).toBe(0);
  expect(errors).toEqual([]);
});
