// V91-BR3(이슈 3799·3800, 사용자 2026-12-08 15:06):
// ① "사업보고 내용 편집할 때 노트 편집줄(서식)은 고정해서 보이게" — 사업 보고 글 칸(작은 창·PC 오른쪽 칸·큰 창)과 같은 부품을 쓰는 주간 보고 표 칸에서
//    긴 글을 내려도 서식 줄이 창 제목 줄(PC 표 칸은 화면 맨 위 줄) 바로 아래에 붙어 보이고, 실제로 눌린다(가려지지 않음). 폰은 자판이 열려 화면이 줄어도 같다.
//    원인: 두 칸이 서식 띠를 top:0으로 덮어써 창 제목 줄(같은 스크롤 칸 맨 위에 붙음)·PC 맨 위 줄 뒤로 들어갔다. 이제 띠 자리는 ed-doc.css 한 곳 + 창 안이면
//    편집기가 창 제목 줄의 붙는 자리 + 높이를 --ed-stick-top으로 적는다(ed-editor.js followWindowHead).
// ② "버튼 크기 다른 거 수정" — PC 사업 보고 오른쪽 칸 머리 끝 [취소][저장]([녹음]은 V93-RM1 2026-12-09 사용자 결정으로 삭제)이 같은 높이·글자 크기·굵기·모서리·여백, 테두리 없음(창 아래 버튼 줄 가족 .head-btns).
// PC 1280 마우스, 폰 412(CDP 실제 터치). 서버는 가짜, 글·이름은 모두 합성 값.
import {test,expect} from '@playwright/test';
import {signInWithSession} from './helpers/session-login.mjs';
import {openMeetingResult} from './helpers/meeting-open.mjs';
import {finger} from './helpers/finger.mjs';
import {addReport} from './helpers/report-add.mjs';
import {baseState,mockApp,signIn} from './helpers/filter-chip-fixture.mjs';
import {testOrigin} from './helpers/test-origin.mjs';
import {installBusinessNowServer} from './helpers/business-now-server.mjs';
import {docOf,setDocValue} from './helpers/cell-doc.mjs';

const BASE=process.env.APP_E2E_ORIGIN||'http://127.0.0.1:8123';
const SB='https://xmlkxfjeagycwttklxjw.supabase.co';
const LONG=Array.from({length:80},(_,i)=>`합성 줄 ${i+1}`).join('\n');
const MEETING={id:'meeting-1',workspace_id:'ws',title:'합성 운영 회의',series_name:'합성 운영 회의',meeting_at:'2026-10-10T10:00:00Z',transcript_text:LONG,notes:'',transcript_doc:null,notes_doc:null,created_by:'owner',updated_at:'2026-10-10T10:00:00Z'};

async function boot(page,width){
  await page.setViewportSize({width,height:900});
  if(width<=760)await finger(page);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route(`${SB}/**`,async route=>{
    const req=route.request(),path=new URL(req.url()).pathname;
    const ok=data=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(data)});
    if(path==='/auth/v1/token')return ok({access_token:'test-access',refresh_token:'test-refresh',expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600,user:{id:'owner'}});
    if(path==='/auth/v1/user')return ok({id:'owner',email:'owner@example.org'});
    if(path==='/rest/v1/app_workspace_members')return ok([{workspace_id:'ws',user_id:'owner',role:'owner',workspace:{id:'ws',name:'테스트'}}]);
    if(path==='/rest/v1/app_workspaces')return ok([{id:'ws',name:'테스트'}]);
    if(path==='/rest/v1/app_meetings')return ok(req.method()==='GET'?[MEETING]:[]);
    if(path==='/functions/v1/google-calendar')return ok({connected:false,enabled:false,selected:[],calendars:[],events:[]});
    if(path==='/functions/v1/google-tasks')return ok({tasks:[]});
    if(path.startsWith('/rest/v1/rpc/'))return ok(null);
    return ok([]);
  });
  await page.goto(`${BASE}/app/login/?return=${encodeURIComponent(BASE+'/app/?view=meetings')}`);
  await signInWithSession(page,'owner@example.org');
  await expect(page.locator('#appView')).toHaveClass(/kptu-ui-ready/,{timeout:15000});
  return errors;
}
// 폰: CDP 실제 터치. PC: 마우스.
async function press(page,locator,phone){
  await locator.scrollIntoViewIfNeeded();
  if(!phone){await locator.click();return}
  const b=await locator.boundingBox(),cdp=await page.context().newCDPSession(page),p=[{x:b.x+b.width/2,y:b.y+b.height/2,id:0}];
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:p});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await cdp.detach();
}
async function openEdit(page,phone){
  await openMeetingResult(page,'meeting-1');
  const modal=page.locator('#meetingRoundDetailModal');
  await press(page,modal.locator('#mrdMore'),phone);
  await press(page,modal.locator('#mrdMoreMenu [data-mrd-more="edit"]'),phone);
  await expect(modal.locator('#mrdEditor')).toBeVisible();
  return modal;
}
// 편집기(host) 글 한가운데가 스크롤 칸 맨 위에 오도록 그 편집기를 품은 스크롤 칸을 내린 뒤, 서식 띠가 위에 붙는 것(cover: 위에 붙은 창 제목 줄 또는
// 화면 맨 위 줄 — 그 아래 끝)의 바로 아래에 있고, 서식 줄 점을 누르면 실제로 서식 줄이 받는지(가려지지 않음) 본다.
async function expectBandUnder(host,coverSelector){
  const r=await host.evaluate((el,coverSelector)=>{
    const band=el.querySelector('.ed-stick'),bar=band.querySelector('.ed-bar');
    const scroller=(()=>{for(let n=band.parentElement;n;n=n.parentElement){const s=getComputedStyle(n).overflowY;if(/(auto|scroll)/.test(s)&&n.scrollHeight>n.clientHeight+1)return n}return document.scrollingElement})();
    const hr=el.getBoundingClientRect(),sr=scroller===document.scrollingElement?{top:0}:scroller.getBoundingClientRect();
    const before=scroller.scrollTop;
    scroller.scrollTop+=Math.round(hr.top+hr.height/2-sr.top);
    const moved=scroller.scrollTop-before;
    const cover=document.querySelector(coverSelector)?.getBoundingClientRect(),b=bar.getBoundingClientRect(),h=el.getBoundingClientRect();
    const hit=document.elementFromPoint(b.left+Math.min(40,b.width/2),b.top+b.height/2);
    const vv=window.visualViewport;
    return {moved,coverBottom:cover?cover.bottom:null,bandTop:band.getBoundingClientRect().top,barBottom:b.bottom,hostTop:h.top,hostBottom:h.bottom,barShown:!!hit&&bar.contains(hit),viewH:vv?vv.height:innerHeight};
  },coverSelector);
  expect(r.moved).toBeGreaterThan(200);           // 글을 실제로 내렸다
  expect(r.hostTop).toBeLessThan(r.bandTop-100);  // 편집기 머리는 이미 위로 지나갔다(띠가 붙어 있어야 하는 자리)
  expect(r.barShown).toBe(true);                  // 서식 줄이 보이고 눌린다(제목 줄·맨 위 줄 뒤로 들어가지 않음)
  expect(Math.abs(r.bandTop-r.coverBottom)).toBeLessThanOrEqual(1.5); // 위에 붙은 줄 바로 아래
  expect(r.barBottom).toBeLessThan(r.viewH);
  return r;
}

for(const [name,width] of [['PC',1280],['폰',412]]){
  const phone=width<=760;
  test(`${name} ${width}: 사업 보고 고치기 결과 원문 칸 — 긴 글을 내려도 서식 줄이 창 제목 줄 바로 아래에 붙어 보인다`,async({page})=>{
    const errors=await boot(page,width);
    const modal=await openEdit(page,phone);
    const small=modal.locator('.record-doc[data-record-doc="mrdEditTranscript"]');
    await expect(small).toHaveAttribute('data-record-doc-ready','1');
    await expectBandUnder(small,'#meetingRoundDetailModal .modal-head');
    if(phone){
      // 자판이 열린 폰(interactive-widget=resizes-content: 화면 높이가 줄어든다)에서 글 칸에 쓰는 중에도 같다.
      await small.locator('.ed-input').evaluate(el=>el.focus({preventScroll:true}));
      await expect(small.locator('.ed-input')).toBeFocused();
      await page.setViewportSize({width,height:520});
      await expect.poll(()=>page.evaluate(()=>document.body.classList.contains('kptu-mobile-keyboard'))).toBe(true);
      await expectBandUnder(small,'#meetingRoundDetailModal .modal-head');
    }
    // 큰 창(⤢)도 같은 띠: 창 안 글을 내려도 서식 줄이 창 맨 위(머리 줄 아래)에 남는다.
    if(phone)await page.setViewportSize({width,height:900});
    await press(page,modal.locator('.record-big-head').filter({has:page.locator('#mrdEditTextLabel')}).locator('.record-big-write'),phone);
    const win=page.locator('#edWindow');
    await expect(win.locator('.ed-input')).toBeVisible();
    await expectBandUnder(win.locator('.ed-window-body .ed-editor'),'#edWindow .ed-window-head');
    expect(errors).toEqual([]);
  });
}

test('폰 412: 새 사업 보고 작은 창 결과 원문 칸 — 긴 글을 내려도 서식 줄이 창 제목 줄 바로 아래에 붙는다',async({page})=>{
  const errors=await boot(page,412);
  await addReport(page);
  const modal=page.locator('#meetingModal'),small=modal.locator('.record-doc[data-record-doc="meetingTranscript"]');
  await expect(small).toHaveAttribute('data-record-doc-ready','1');
  await modal.locator('#meetingTranscript').evaluate((el,v)=>{el.value=v},LONG);
  await expect(small.locator('.ed-input')).toContainText('합성 줄 80');
  await expectBandUnder(small,'#meetingModal .modal-head');
  expect(errors).toEqual([]);
});

test('PC 1280: 사업 보고 오른쪽 칸 머리 끝 글자 단추는 [취소][저장]뿐이고([녹음] 없음 — V93-RM1), 같은 높이·글자·모양(테두리 없음)',async({page})=>{
  const errors=await boot(page,1280);
  const modal=await openEdit(page,false);
  const head=modal.locator('.modal-head .head-btns');
  const buttons=['#mrdCancelEdit','#mrdSaveEdit'].map(s=>head.locator(s));
  for(const b of buttons)await expect(b).toBeVisible();
  // 2026-12-09 사용자 결정 '녹음 기능 전체 삭제': 머리 끝 글자 단추(아이콘 ⋯·× 제외)는 [취소][저장] 둘, 이 순서.
  await expect(page.locator('#mrdRecordBtn')).toHaveCount(0);
  expect(await head.evaluate(el=>[...el.querySelectorAll('button')].filter(b=>b.getClientRects().length&&!b.classList.contains('icon-btn')).map(b=>b.id))).toEqual(['mrdCancelEdit','mrdSaveEdit']);
  // 글 칸에 초점이 있으면 [저장] 앞에 ↵ 안내가 붙어도 높이는 그대로다.
  await modal.locator('.record-doc[data-record-doc="mrdEditTranscript"] .ed-input').click();
  const looks=await Promise.all(buttons.map(b=>b.evaluate(el=>{const cs=getComputedStyle(el),r=el.getBoundingClientRect();
    return {h:Math.round(r.height*10)/10,mid:Math.round((r.top+r.height/2)*10)/10,font:cs.fontSize,weight:cs.fontWeight,radius:cs.borderRadius,border:cs.borderTopWidth,pad:cs.paddingLeft+' '+cs.paddingRight}})));
  const want=await page.evaluate(()=>{const p=document.createElement('div');p.style.height='var(--ds-compact-height-sm)';document.querySelector('#appView').append(p);const h=p.getBoundingClientRect().height;p.remove();return h});
  for(const l of looks){
    expect(l.h).toBe(want);
    expect({font:l.font,weight:l.weight,radius:l.radius,border:l.border,pad:l.pad,mid:l.mid}).toEqual({font:looks[0].font,weight:looks[0].weight,radius:looks[0].radius,border:'0px',pad:looks[0].pad,mid:looks[0].mid});
  }
  // 저장만 채움(주 동작), 취소는 바탕 없는 글자.
  const bg=await Promise.all(buttons.map(b=>b.evaluate(el=>getComputedStyle(el).backgroundColor)));
  expect(bg[1]).not.toBe('rgba(0, 0, 0, 0)');
  expect(bg[0]).toBe('rgba(0, 0, 0, 0)');
  await page.screenshot({path:test.info().outputPath('report-head-buttons-1280.png')});
  expect(errors).toEqual([]);
});

// 같은 부품(노트 편집기 작은 모양)을 쓰는 주간 보고 2. 1) 사업요약표 진행 칸.
test.describe('주간 보고 표 칸',()=>{
  test.use({timezoneId:'Asia/Seoul'});
  for(const [name,width] of [['PC',1280],['폰',412]]){
    test(`${name} ${width}: 진행 칸에 긴 글 — 내려도 서식 줄이 화면 맨 위 줄 아래(폰은 맨 위)에 붙어 보인다`,async({page})=>{
      await page.setViewportSize({width,height:900});
      await page.clock.setFixedTime(new Date('2026-11-17T01:00:00Z'));
      await mockApp(page,baseState());
      await page.route(`${SB}/rest/v1/app_weekly_exec_requests**`,route=>route.fulfill({status:200,contentType:'application/json',body:'[]'}));
      const db=await installBusinessNowServer(page,{});
      await signIn(page,testOrigin+'/app/?view=reports');await page.waitForFunction(()=>window.KPTUViewLoader?.isLoaded('meetings'));
      const box=page.locator('#meetingsView #bizWeekBox');
      await expect(box).toBeVisible();
      if(await box.evaluate(el=>el.tagName==='DETAILS'&&!el.open))await box.locator(':scope > summary').click();
      await expect.poll(()=>db.fills.length).toBe(1);
      const row=box.locator('.biz-sum-table tbody tr',{has:page.locator('td',{hasText:'산자부 대응'})}).first();
      const inner=row.locator('[data-bp-cell="progress"]').locator('.biz-hand-line, .biz-now-empty').first();
      await inner.scrollIntoViewIfNeeded();await inner.click();
      await setDocValue(row,Array.from({length:60},(_,i)=>'- 합성 줄 '+(i+1)).join('\n'));
      await expect(docOf(row).locator('.ed-input')).toContainText('합성 줄 60');
      // PC: 화면 맨 위 줄(.app-topline, 고정) + 간격 아래 = --kptu-stick-top. 폰: 맨 위(0).
      // 그 자리를 재는 투명 막대(높이 = --kptu-stick-top, 누름을 받지 않음)를 #appView 안 맨 위에 둔다.
      await page.evaluate(()=>{const p=document.createElement('div');p.id='zzStickLine';Object.assign(p.style,{position:'fixed',left:'0',top:'0',height:'var(--kptu-stick-top,0px)',width:'1px',pointerEvents:'none'});document.querySelector('#appView').append(p)});
      await expectBandUnder(docOf(row),'#zzStickLine');
    });
  }
});
