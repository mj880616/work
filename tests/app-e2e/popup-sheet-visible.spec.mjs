// POPUP125(요청 #4684): 근거 번호·관련 기록·기록 메모가 여는 공용 기록 창(record-sheet.js)이 상태 줄·상단 막대·하단바에 가리지 않는다.
// 규칙(재발 방지 점검표 RC4-01·RC4-17): 창 위 끝이 화면 안·위 막대 아래, 아래 끝이 하단바 위, 닫기 단추가 실제로 눌리는 자리(맨 위 요소)에 있고, 글이 길면 창 안에서 스크롤.
import {test,expect} from '@playwright/test';
import {makeState,fixture,openOrg,upd,U1} from '../org-now-e2e-fixture.mjs';
test.use({hasTouch:true,timezoneId:'Asia/Seoul'});
const LONG='합성 긴 기록 글입니다. '.repeat(260);
// 공용 창 표: 같은 창 부품을 쓰는 길마다 한 줄(이름·창 선택자·닫기 선택자). 새 길이 생기면 여기에 더한다.
export const SHEETS=[{name:'기록 창(근거 번호)',sheet:'#kptuRecordSheet',card:'[data-record-sheet-card]',close:'[data-record-sheet-close]'}];
const SIZES=[{w:412,h:860},{w:412,h:560},{w:412,h:420},{w:344,h:640,fold:'접힘'},{w:1280,h:800}];
for(const s of SIZES)for(const sh of SHEETS){
  test(`${s.w}×${s.h}${s.fold?' '+s.fold:''}: ${sh.name}은 위·아래·닫기 단추가 가리지 않는다`,async({page})=>{
    const st=makeState({updates:[upd(U1,'2026-10-05',LONG),upd('c0000000-0000-4000-8000-000000000002','2026-10-02','합성 협의')]});
    const {errors}=await fixture(page,s.w,st);
    await page.setViewportSize({width:s.w,height:s.h});
    await openOrg(page);
    const ref=page.locator('#wdNow [data-now-state] [data-now-ref]');
    await (s.w<761?ref.tap():ref.click());
    const card=page.locator(`${sh.sheet} ${sh.card}`);await expect(card).toBeVisible();
    await card.evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished)));
    const m=await page.evaluate(({sheet,card,close})=>{
      const c=document.querySelector(sheet+' '+card).getBoundingClientRect(),b=document.querySelector(sheet+' '+close).getBoundingClientRect();
      const vv=window.visualViewport,vh=vv?vv.height:innerHeight;
      const tab=document.querySelector('.kptu-mobile-tabs,#mobileTabs,[data-mobile-tabs]');
      const tabTop=tab&&tab.getClientRects().length?tab.getBoundingClientRect().top:vh;
      const bar=document.querySelector('.topbar,#topbar,header.kptu-topbar');
      const barBottom=bar&&getComputedStyle(bar).position!=='static'&&bar.getClientRects().length?bar.getBoundingClientRect().bottom:0;
      const hit=document.elementFromPoint(b.left+b.width/2,b.top+b.height/2);
      const body=document.querySelector(sheet+' [data-record-sheet-body]');
      return {top:c.top,bottom:c.bottom,vh,tabTop,barBottom,closeOk:!!hit&&hit.closest(close)!==null,closeTop:b.top,closeBottom:b.bottom,scrolls:body.scrollHeight>body.clientHeight,bodyOverflow:getComputedStyle(body).overflowY};
    },sh);
    expect(m.top,'창 위 끝이 화면 안').toBeGreaterThanOrEqual(0);
    expect(m.top,'창 위 끝이 위 막대 아래').toBeGreaterThanOrEqual(m.barBottom-1);
    expect(m.bottom,'창 아래 끝이 하단바 위').toBeLessThanOrEqual(m.tabTop+1);
    expect(m.closeOk,'닫기 단추가 맨 위(눌림)').toBe(true);
    expect(m.scrolls,'긴 글은 창 안에서 스크롤').toBe(true);
    expect(errors).toEqual([]);
  });
}
