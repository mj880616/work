// V93-FM1(요청 #3871): 사업 보고 쓰기 창(#meetingModal)·고치기 면(#mrdEditor — PC는 오른쪽 칸에 붙음)의 '기본정보' 칸 배치와 고르기 칸 모양.
// - PC 1280: 회의명 고르기·연결할 곳·사업영역은 창 전체가 아니라 한 칸 폭(차수|짧은 이름 두 칸 줄과 같은 칸 선), 연결할 곳|사업영역은 나란하다.
// - 고르기 칸([연결할 곳]·[사업영역] 버튼)은 회의명 고르기 상자와 같은 모양(왼쪽 맞춤·보통 굵기·같은 글자 크기·같은 높이) — 오른쪽 칸에 붙어도 같다.
// - 칸 사이 위아래 간격은 하나.
// - 폰 412: 지금처럼 한 줄에 칸 하나.
// 이름·글은 모두 지어낸 값(filter-chip-fixture).
import {test,expect} from '@playwright/test';
import {baseState,mockApp,signIn} from './helpers/filter-chip-fixture.mjs';
import {testOrigin} from './helpers/test-origin.mjs';
import {openMeetingResult,mrdMenu} from './helpers/meeting-open.mjs';
import {addReport} from './helpers/report-add.mjs';

test.use({timezoneId:'Asia/Seoul'});

function state(){
  const s=baseState();
  s.meetings=[{id:'m-2',workspace_id:s.workspace.id,title:'합성 대응 회의',series_name:'합성 대응 회의',round_no:1,meeting_at:'2026-10-07T01:00:00Z',transcript_text:'합성 결과 글',activity_kind:'meeting',business_area_id:'top-a',next_plan:null,created_by:s.user.id,updated_at:'2026-10-07T01:00:00Z',location:'회의실'}];
  return s;
}
async function boot(page,width){
  await page.clock.setFixedTime(new Date('2026-10-09T03:00:00Z'));
  await page.setViewportSize({width,height:900});await mockApp(page,state());
  await signIn(page,testOrigin+'/app/?view=reports');await page.waitForFunction(()=>window.KPTUViewLoader?.isLoaded('meetings'));
}
// 두 입력 면의 칸 이름. 회의명 고르기 상자는 사업 보고 회의 칸에서 상자 하나(회의명 고르기 창 부품)다.
const FORMS={
  write:{root:'#meetingModal',name:'#meetingNameSelect',round:'#meetingRoundNo',short:'#meetingShortName',places:'#meetingPlaces',area:'#meetingAreaFields [data-biz-area-pick]'},
  edit:{root:'#mrdEditor',name:'#mrdEditNameSelect',round:'#mrdEditRound',short:'#mrdEditShortName',places:'#mrdEditPlaces',area:'#mrdEditArea [data-biz-area-pick]'},
};
async function openForm(page,kind){
  if(kind==='write'){await addReport(page);}
  else{await openMeetingResult(page,'m-2');await mrdMenu(page,'edit');}
  const f=FORMS[kind];
  await expect(page.locator(f.places)).toBeVisible();await expect(page.locator(f.area)).toBeVisible();await expect(page.locator(f.name)).toBeVisible();
  return f;
}
const box=(page,sel)=>page.locator(sel).evaluate(e=>{const r=e.getBoundingClientRect();return {x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height),b:Math.round(r.bottom)}});
const contentBox=(page,f)=>page.locator(`${f.root} fieldset.meeting-entry-section`).first().evaluate(e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);return {x:Math.round(r.x+parseFloat(s.paddingLeft)+parseFloat(s.borderLeftWidth)),w:Math.round(r.width-parseFloat(s.paddingLeft)-parseFloat(s.paddingRight)-parseFloat(s.borderLeftWidth)-parseFloat(s.borderRightWidth))}});
const LOOK=['text-align','font-weight','font-size','height','border-top-width','border-top-left-radius','padding-left','background-color','color'];
const look=(page,sel)=>page.locator(sel).evaluate((e,P)=>{const s=getComputedStyle(e);const o=Object.fromEntries(P.map(p=>[p,s.getPropertyValue(p)]));o['text-align']=o['text-align'].replace(/^start$/,'left');return o},LOOK);
// '기본정보' 묶음의 줄(보이는 바로 아래 칸, 사업영역 부품 안 칸 포함)마다 위·아래. 같은 줄(나란한 칸)은 하나로.
const rowGaps=(page,f)=>page.locator(`${f.root} fieldset.meeting-entry-section`).first().evaluate(fs=>{
  const items=[];for(const c of fs.children){if(c.tagName==='LEGEND')continue;const kids=c.matches('.biz-area-fields')?[...c.children]:[c];for(const k of kids){const r=k.getBoundingClientRect();if(r.height>0&&k.checkVisibility())items.push([Math.round(r.top),Math.round(r.bottom)])}}
  const rows=[];for(const [t,b] of items){const last=rows.at(-1);if(last&&t===last[0]){last[1]=Math.max(last[1],b);continue}rows.push([t,b])}
  return rows.slice(1).map((r,i)=>r[0]-rows[i][1]);
});

for(const kind of ['write','edit']){
  test(`PC 1280 ${kind==='write'?'쓰기 창':'고치기(오른쪽 칸)'}: 회의명·연결할 곳·사업영역은 한 칸 폭(두 칸 격자), 고르기 칸 모양 하나, 위아래 간격 하나`,async({page})=>{
    await boot(page,1280);const f=await openForm(page,kind);
    const all=await contentBox(page,f),round=await box(page,f.round),short=await box(page,f.short);
    const name=await box(page,f.name),places=await box(page,f.places),area=await box(page,f.area);
    // 두 칸 격자: 왼쪽 칸 = 차수 칸, 오른쪽 칸 = 짧은 이름 칸. 세 고르기 칸은 창 전체보다 좁다.
    expect(round.w).toBeLessThan(all.w*0.6);
    for(const [label,b] of [['회의명',name],['연결할 곳',places],['사업영역',area]]){
      expect(b.w,label+' 폭').toBeLessThan(all.w*0.6);
      expect(Math.abs(b.w-round.w),label+' 폭 = 한 칸').toBeLessThanOrEqual(1);
    }
    expect(Math.abs(name.x-round.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(places.x-round.x)).toBeLessThanOrEqual(1);
    // 연결할 곳 | 사업영역 나란히(같은 줄, 사업영역은 오른쪽 칸 선).
    expect(Math.abs(area.y-places.y)).toBeLessThanOrEqual(1);
    expect(Math.abs(area.x-short.x)).toBeLessThanOrEqual(1);
    // 고르기 칸 모양 하나: [연결할 곳]·[사업영역] 버튼 = 회의명 고르기 상자(글 왼쪽·보통 굵기·같은 글자 크기·같은 높이·선·모서리).
    const want=await look(page,f.name);
    for(const sel of [f.places,f.area]){
      const got=await look(page,sel);
      for(const p of ['text-align','font-weight','font-size','height','border-top-width','border-top-left-radius'])expect(got[p],`${sel} ${p}`).toBe(want[p]);
    }
    // 위아래 간격 하나(줄 사이가 모두 같다).
    const gaps=await rowGaps(page,f);
    expect(gaps.length).toBeGreaterThan(4);
    expect(new Set(gaps).size,`줄 사이 간격 ${gaps.join(',')}`).toBe(1);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
  });

  test(`폰 412 ${kind==='write'?'쓰기 창':'고치기 창'}: 지금처럼 한 줄에 칸 하나, 고르기 칸 모양 하나`,async({page})=>{
    await boot(page,412);const f=await openForm(page,kind);
    const all=await contentBox(page,f),order=[];
    for(const sel of [f.name,f.round,f.short,f.places,f.area]){
      const b=await box(page,sel);order.push(b.y);
      expect(Math.abs(b.w-all.w),sel+' 줄 전체').toBeLessThanOrEqual(1);
      expect(Math.abs(b.x-all.x),sel+' 왼쪽').toBeLessThanOrEqual(1);
    }
    for(let i=1;i<order.length;i++)expect(order[i]).toBeGreaterThan(order[i-1]);
    const want=await look(page,f.name);
    for(const sel of [f.places,f.area]){const got=await look(page,sel);for(const p of ['text-align','font-weight','font-size','height'])expect(got[p],`${sel} ${p}`).toBe(want[p]);}
    const gaps=await rowGaps(page,f);expect(new Set(gaps).size,`줄 사이 간격 ${gaps.join(',')}`).toBe(1);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
  });
}

// 같은 고르기 버튼(.field-btn)은 창이 떠 있든(쓰기 창) 화면 칸에 붙어 있든(PC 고치기 오른쪽 칸) 계산된 모양이 같다.
test('PC 1280: 오른쪽 칸에 붙은 고치기 면의 고르기 버튼 = 떠 있는 쓰기 창의 고르기 버튼',async({page})=>{
  await boot(page,1280);
  await openForm(page,'edit');
  const docked=await look(page,FORMS.edit.places),dockedArea=await look(page,FORMS.edit.area);
  await page.locator('#mrdCancelEdit').click();
  await openForm(page,'write');
  const floating=await look(page,FORMS.write.places);
  expect(docked).toEqual(floating);expect(dockedArea).toEqual(floating);
});
