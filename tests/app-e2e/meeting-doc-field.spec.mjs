// V90-BR1 사업 보고 서식 저장(이슈 3757): 사업 보고 결과 원문 칸은 노트와 같은 편집기다.
// - 큰 창(⤢)에서 표(칸 안 굵은 제목 + 번호 줄 여러 개)·[…]로 시작하는 줄·빈 줄로 고쳐 [저장]하면 작은 칸이 큰 창과 같은 모양(기호 노출 없음),
//   사업 보고를 저장하면 서식 문서(transcript_doc)와 글자(transcript_text)가 함께 가고, 보기 화면도 같은 모양, 다시 열어도 같다.
// - 작은 칸에도 작은 서식 줄: 굵게·목록이 된다.
// - 옛 마크다운 글자로 저장된 기록(서식 문서 없음)은 보기·고치기에서 지금처럼 읽힌다. 글자만 바뀐 기록(서식 문서와 어긋남)은 글자를 읽는다.
// 실제 앱 CSS(사업 보고 화면 CSS 전부)로 PC 1280은 마우스, 폰 412는 CDP 실제 터치. 가짜 서버만 쓴다(합성 자료).
import {test,expect} from '@playwright/test';
import { openSignedIn } from './helpers/session-login.mjs';
import {openMeetingResult} from './helpers/meeting-open.mjs';
import {finger} from './helpers/finger.mjs';
import {edCmd} from './helpers/ed-tools.mjs';

const BASE=process.env.APP_E2E_ORIGIN||'http://127.0.0.1:8123';
const SB='https://xmlkxfjeagycwttklxjw.supabase.co';
const MEETING={id:'meeting-1',workspace_id:'ws',title:'합성 운영 회의',series_name:'합성 운영 회의',meeting_at:'2026-10-10T10:00:00Z',transcript_text:'합성 원문 첫 줄',notes:'',transcript_doc:null,notes_doc:null,created_by:'owner',updated_at:'2026-10-10T10:00:00Z'};
const PASTE='<table><tr><td><p><strong>합성 안건</strong></p><p>1. 첫째 줄</p><p>2. 둘째 줄</p><p>3. 셋째 줄</p></td><td><p>[합성] 알림 줄</p></td></tr></table><p>끝 줄</p>';
const MARKS=/&nbsp;|\\-|\\\[|\| \*\*|\*\*/;

async function boot(page,width,meeting={}){
  await page.setViewportSize({width,height:900});
  if(width<=760)await finger(page);
  const state={meeting:{...MEETING,...meeting},patches:[],errors:[]};
  page.on('pageerror',e=>state.errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')state.errors.push(m.text())});
  await page.route(`${SB}/**`,async route=>{
    const req=route.request(),url=new URL(req.url()),path=url.pathname;
    const ok=data=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(data)});
    if(path==='/auth/v1/token')return ok({access_token:'test-access',refresh_token:'test-refresh',expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600,user:{id:'owner'}});
    if(path==='/auth/v1/user')return ok({id:'owner',email:'owner@example.org'});
    if(path==='/rest/v1/app_workspace_members')return ok([{workspace_id:'ws',user_id:'owner',role:'owner',workspace:{id:'ws',name:'테스트'}}]);
    if(path==='/rest/v1/app_workspaces')return ok([{id:'ws',name:'테스트'}]);
    if(path==='/rest/v1/app_meetings'){
      // jsonb는 키 순서를 바꿔 돌려준다: 돌려줄 때 키를 거꾸로 적어 화면이 순서와 상관없이 같다고 보는지 본다.
      const flip=v=>Array.isArray(v)?v.map(flip):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).reverse().map(k=>[k,flip(v[k])])):v;
      if(req.method()==='PATCH'){const body=req.postDataJSON();state.patches.push(body);Object.assign(state.meeting,body,{updated_at:new Date().toISOString()})}
      return ok([flip(state.meeting)]);
    }
    if(path==='/functions/v1/google-calendar')return ok({connected:false,enabled:false,selected:[],calendars:[],events:[]});
    if(path==='/functions/v1/google-tasks')return ok({tasks:[]});
    if(path.startsWith('/rest/v1/rpc/'))return ok(null);
    return ok([]);
  });
  await openSignedIn(page, BASE+'/app/?view=meetings', 'owner@example.org');
  await expect(page.locator('#appView')).toHaveClass(/kptu-ui-ready/,{timeout:15000});
  return state;
}
// 폰: CDP 실제 터치(touchStart·touchEnd)로 누른다. PC: 마우스.
// 폰 창은 아래 [취소][수정 저장] 줄이 붙어 있어, 화면 안에 '보이기만' 하면(scrollIntoViewIfNeeded) 그 줄 밑에 깔린 채 누를 수 있다.
// 사람이 하듯 누를 것을 화면 가운데로 올린 뒤 누른다(V93-FM1: 기본정보 칸이 낮아져 ⤢가 그 줄 밑에 깔린 채 눌렸다).
async function press(page,locator,phone){
  await locator.scrollIntoViewIfNeeded();// 보이고 멈출 때까지 기다린다(Playwright 기다림)
  if(!phone){await locator.click();return}
  await locator.evaluate(e=>e.scrollIntoView({block:'center'}));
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
// 표 모양: 칸마다 [줄 글자…]. 굵은 글자는 '**'로 표시해 서식까지 비교한다.
const tableShape=scope=>scope.evaluate(root=>[...root.querySelectorAll('table')].map(t=>[...t.querySelectorAll('td,th')].map(c=>[...c.querySelectorAll('p,li')].map(p=>(p.querySelector('strong')?'**':'')+p.textContent.trim()))));
const paste=(locator,html)=>locator.evaluate((el,html)=>{el.focus();const dt=new DataTransfer();dt.setData('text/html',html);dt.setData('text/plain','');el.dispatchEvent(new ClipboardEvent('paste',{clipboardData:dt,bubbles:true,cancelable:true}))},html);
const WANT=[[['**합성 안건','1. 첫째 줄','2. 둘째 줄','3. 셋째 줄'],['[합성] 알림 줄']]];

for(const [name,width] of [['PC',1280],['폰',412]]){
  const phone=width<=760;
  test(`${name} ${width}: 큰 창의 표·빈 줄 → 작은 칸·보기 화면·다시 열기 모두 같은 모양, 기호 노출 없음`,async({page})=>{
    const state=await boot(page,width);
    const modal=await openEdit(page,phone);
    const small=modal.locator('.record-doc[data-record-doc="mrdEditTranscript"]');
    await expect(small.locator('.ed-input')).toBeVisible();
    await expect(small.locator('.ed-bar .ed-tools')).toBeVisible();
    // 큰 창: 원문 다음에 표·끝 줄을 붙여 넣고, 그 사이 빈 줄 둘.
    await press(page,modal.locator('.record-big-head').filter({has:page.locator('#mrdEditTextLabel')}).locator('.record-big-write'),phone);
    const win=page.locator('#edWindow');
    await expect(win).toBeVisible();
    const big=win.locator('.ed-input');
    await expect(big).toContainText('합성 원문 첫 줄');
    await big.click();await page.keyboard.press('Control+End');await page.keyboard.press('Enter');await page.keyboard.press('Enter');
    await paste(big,PASTE);
    await expect(big.locator('table td')).toHaveCount(2);
    const bigShape=await tableShape(big);
    expect(bigShape).toEqual(WANT);
    const bigBlank=await big.evaluate(el=>[...el.children].filter(n=>n.tagName==='P'&&!n.textContent.trim()).length);
    expect(bigBlank).toBeGreaterThanOrEqual(1);
    await press(page,win.locator('[data-edw-save]'),phone);
    await expect(win).toBeHidden();
    // 작은 칸 = 큰 창 모양(표 칸 안 줄 그대로, 기호 노출 없음).
    await expect(small.locator('table td')).toHaveCount(2);
    expect(await tableShape(small.locator('.ed-input'))).toEqual(bigShape);
    expect(await small.locator('.ed-input').innerText()).not.toMatch(MARKS);
    expect(await small.locator('.ed-input').evaluate(el=>[...el.children].filter(n=>n.tagName==='P'&&!n.textContent.trim()).length)).toBeGreaterThanOrEqual(bigBlank);
    await expect(modal.locator('#mrdEditTranscript')).toBeHidden();
    // 저장: 서식 문서 + 글자 함께.
    await press(page,modal.locator('#mrdSaveEdit'),phone);
    await expect(modal.locator('#mrdEditor')).toBeHidden();
    expect(state.patches.length).toBe(1);
    const body=state.patches[0];
    expect(body.transcript_doc?.v).toBe('ed1');
    expect(JSON.stringify(body.transcript_doc)).toContain('합성 안건');
    expect(body.transcript_text).toContain('합성 원문 첫 줄');
    expect(body).not.toHaveProperty('notes_doc');
    // 보기 화면 = 같은 모양: 칸 안 줄이 한 줄로 뭉치지 않고, [합성] 줄은 표 칸 안에 그대로.
    const view=modal.locator('#mrdResult');
    await expect(view.locator('table td')).toHaveCount(2);
    expect(await tableShape(view)).toEqual(bigShape);
    expect(await view.innerText()).not.toMatch(MARKS);
    expect(await view.locator('td').nth(1).evaluate(td=>getComputedStyle(td.querySelector('p')).textAlign)).not.toBe('center');
    // 다시 열어도 같다.
    await press(page,modal.locator('#mrdMore'),phone);
    await press(page,modal.locator('#mrdMoreMenu [data-mrd-more="edit"]'),phone);
    await expect(modal.locator('#mrdEditor')).toBeVisible();
    expect(await tableShape(small.locator('.ed-input'))).toEqual(bigShape);
    expect(state.errors).toEqual([]);
  });

  test(`${name} ${width}: 작은 칸의 작은 서식 줄로 굵게·목록`,async({page})=>{
    const state=await boot(page,width,{transcript_text:''});
    const modal=await openEdit(page,phone);
    const small=modal.locator('.record-doc[data-record-doc="mrdEditTranscript"]');
    const input=small.locator('.ed-input');
    await expect(input).toBeVisible();
    // 작은 서식 줄: 단추는 테두리 없는 기준 높이(--ds-compact-height-sm), 줄 높이는 노트 줄(44px)보다 낮다.
    const bar=await small.locator('.ed-bar .ed-tools').evaluate(el=>{const b=el.querySelector('button:not([hidden])'),cs=getComputedStyle(b);return {bar:el.getBoundingClientRect().height,btn:b.getBoundingClientRect().height,border:cs.borderTopColor,bg:cs.backgroundColor}});
    expect(bar.bar).toBeLessThan(44);expect(bar.btn).toBeLessThanOrEqual(30);
    await press(page,input,phone);
    await page.keyboard.type('합성 굵은 줄');
    await page.keyboard.press('Shift+Home');
    // 굵게: 폰은 서식 줄(묶음 안), PC는 고른 글 위에 뜨는 '글자 서식' 창(노트와 같은 부품, NOTE-노트편집기PC ③).
    if(phone)await edCmd(small,'strong');
    else await page.getByRole('toolbar',{name:'글자 서식'}).getByRole('button',{name:'굵게',exact:true}).click();
    await expect(input.locator('strong')).toHaveText('합성 굵은 줄');
    await page.keyboard.press('End');await page.keyboard.press('Enter');
    await page.keyboard.type('합성 목록 줄');
    await edCmd(small,'bullet');
    const first=small.locator('.ed-bullet-menu button').first();
    if(await first.isVisible())await first.click();
    await expect(input.locator('ul li')).toHaveText(['합성 목록 줄']);
    await press(page,modal.locator('#mrdSaveEdit'),phone);
    await expect(modal.locator('#mrdEditor')).toBeHidden();
    const body=state.patches.at(-1);
    expect(body.transcript_text).toBe('**합성 굵은 줄**\n\n- 합성 목록 줄');
    expect(body.transcript_doc?.v).toBe('ed1');
    await expect(modal.locator('#mrdResult strong')).toHaveText('합성 굵은 줄');
    await expect(modal.locator('#mrdResult ul li')).toHaveText(['합성 목록 줄']);
    expect(state.errors).toEqual([]);
  });
}

test('옛 마크다운 기록(서식 문서 없음)·글자만 바뀐 기록: 지금처럼 글자를 읽고, 그냥 저장하면 글자가 그대로다',async({page})=>{
  const old='## 합성 머리\n\n- 합성 하나\n- 합성 둘\n\n| 칸 | 값 |\n| --- | --- |\n| 가 | 나 |';
  const stale={v:'ed1',doc:{type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'옛 서식 글',marks:[{type:'strong'}]}]}]}};
  const state=await boot(page,1280,{transcript_text:old,transcript_doc:stale});
  const modal=page.locator('#meetingRoundDetailModal');
  await openMeetingResult(page,'meeting-1');
  // 보기: 서식 문서가 글자와 어긋나므로 글자(마크다운)를 그린다.
  await expect(modal.locator('#mrdResult :is(h1,h2,h3)')).toHaveText('합성 머리');
  await expect(modal.locator('#mrdResult')).not.toContainText('옛 서식 글');
  await expect(modal.locator('#mrdResult table td')).toHaveCount(2);
  // 고치기: 같은 글이 편집기에 서식으로 열린다.
  await modal.locator('#mrdMore').click();
  await modal.locator('#mrdMoreMenu [data-mrd-more="edit"]').click();
  const input=modal.locator('.record-doc[data-record-doc="mrdEditTranscript"] .ed-input');
  await expect(input.locator(':is(h1,h2,h3)')).toHaveText('합성 머리');
  await expect(input.locator('ul li')).toHaveText(['합성 하나','합성 둘']);
  await expect(modal.locator('#mrdEditTranscript')).toHaveValue(old);
  // 고친 것이 없으면 저장 단추는 바뀐 것 없이 닫힌다(글자 그대로, 서식 문서 보내지 않음 또는 같은 글자).
  await modal.locator('#mrdSaveEdit').click();
  await expect(modal.locator('#mrdEditor')).toBeHidden();
  for(const body of state.patches)expect(body.transcript_text).toBe(old);
  expect(state.errors).toEqual([]);
});
