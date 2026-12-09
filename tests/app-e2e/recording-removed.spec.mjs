// V93-RM1(요청 #3872, 2026-12-09 사용자 결정 '녹음은 사업보고 할 때 다 빼버려 — 녹음은 앱 밖에서만 / 녹음 기능 전체 삭제'):
// PC 1280·폰 412에서 ① 앱 어디에도 녹음 단추·녹음 띠·'끝나지 않은 녹음' 줄이 없고, 녹음기 모듈이 붙지 않으며 녹음 서버를 부르지 않는다.
// ② 사업 보고 고치는 창 머리 줄(PC 오른쪽 칸)·아래 줄(폰 창)의 글자 단추는 [취소][저장]뿐.
// ③ 이미 저장된 회의 기록·회의 결과·회의록 전문·회의자료의 녹음 파일(데이터)은 그대로 보인다.
// ④ 2026-12-09 11:35 사용자 결정 '지워'(올린 녹음 파일을 글로 바꾸는 기능도 삭제): 옛 '회의 요약이 준비됐어요' 폰 알림 주소(?rec_job=)로 열어도
//   사업 관리 화면이 그대로 뜨고, 회의 녹음 서버에는 보고 잇기(join_*) 말고 아무것도 부르지 않는다.
// 서버는 가짜, 글·이름은 모두 합성 값.
import {test,expect} from '@playwright/test';
import {signInWithSession} from './helpers/session-login.mjs';
import {openMeetingResult} from './helpers/meeting-open.mjs';
import {finger} from './helpers/finger.mjs';

const BASE=process.env.APP_E2E_ORIGIN||'http://127.0.0.1:8123';
const SB='https://xmlkxfjeagycwttklxjw.supabase.co';
const RESULT='결정\n- 합성 결정 하나';
const FULL='화자1: 합성 회의록 전문 첫 줄입니다.\n화자2: 합성 회의록 전문 둘째 줄입니다.';
const MEETING={id:'meeting-1',workspace_id:'ws',title:'합성 운영 회의',series_name:'합성 운영 회의',meeting_at:'2026-10-10T10:00:00Z',activity_kind:'meeting',
  transcript_text:RESULT,notes:FULL,transcript_doc:null,notes_doc:null,created_by:'owner',updated_at:'2026-10-10T10:00:00Z'};
const AUDIO={id:'doc-audio-1',workspace_id:'ws',meeting_id:'meeting-1',title:'합성 회의 녹음 1.ogg',file_name:'합성 회의 녹음 1.ogg',mime_type:'audio/ogg',
  storage_kind:'drive',drive_file_id:'drive-audio-1',file_size:204800,visibility:'private',created_by:'owner',created_at:'2026-10-10T11:00:00Z',updated_at:'2026-10-10T11:00:00Z'};

async function boot(page,width,start='/app/?view=meetings'){
  await page.setViewportSize({width,height:900});
  if(width<=760)await finger(page);
  const errors=[],recCalls=[],otherCalls=[];
  page.on('pageerror',e=>errors.push(e.message));
  // 마이크를 쥐려 하면 기록한다(있으면 안 됨).
  await page.addInitScript(()=>{window.__micAsked=0;const md=navigator.mediaDevices;if(md&&md.getUserMedia){md.getUserMedia=async()=>{window.__micAsked++;throw new Error('no mic in test')}}});
  await page.route(`${SB}/**`,async route=>{
    const req=route.request(),url=new URL(req.url()),path=url.pathname;
    const ok=data=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(data)});
    if(path==='/functions/v1/meeting-transcribe'){const a=url.searchParams.get('action')||'';if(/^rec_/.test(a))recCalls.push(a);else if(!/^join_/.test(a))otherCalls.push(a);return ok({ok:true})}
    if(path==='/auth/v1/token')return ok({access_token:'test-access',refresh_token:'test-refresh',expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600,user:{id:'owner'}});
    if(path==='/auth/v1/user')return ok({id:'owner',email:'owner@example.org'});
    if(path==='/rest/v1/app_workspace_members')return ok([{workspace_id:'ws',user_id:'owner',role:'owner',workspace:{id:'ws',name:'테스트'}}]);
    if(path==='/rest/v1/app_workspaces')return ok([{id:'ws',name:'테스트'}]);
    if(path==='/rest/v1/app_meetings')return ok(req.method()==='GET'?[MEETING]:[]);
    if(path==='/rest/v1/app_documents')return ok(req.method()==='GET'&&url.search.includes('meeting_id=eq.meeting-1')?[AUDIO]:[]);
    if(path==='/functions/v1/google-calendar')return ok({connected:false,enabled:false,selected:[],calendars:[],events:[]});
    if(path==='/functions/v1/google-tasks')return ok({tasks:[]});
    if(path.startsWith('/rest/v1/rpc/'))return ok(null);
    return ok([]);
  });
  await page.goto(`${BASE}/app/login/?return=${encodeURIComponent(BASE+start)}`);
  await signInWithSession(page,'owner@example.org');
  await expect(page.locator('#appView')).toHaveClass(/kptu-ui-ready/,{timeout:15000});
  return {errors,recCalls,otherCalls};
}
const noRecording=async page=>{
  await expect(page.locator('#recBand, #phoneRecBand, #recPendingLine, #mrdRecordBtn, [data-report-rec], .rec-band, .mrd-record-btn')).toHaveCount(0);
  expect(await page.evaluate(()=>['KPTUMeetingRecorder','KPTUPhoneRecorder'].filter(k=>k in window))).toEqual([]);
  expect(await page.evaluate(()=>[...document.querySelectorAll('link[rel="stylesheet"],script[src]')].map(e=>e.href||e.src).filter(u=>/(meeting|phone)-recorder/.test(u)))).toEqual([]);
};

for(const [label,width] of [['PC',1280],['폰',412]]){
  test(`${label} ${width}: 녹음 단추·띠가 어디에도 없고, 고치는 창 글자 단추는 [취소][저장]뿐, 저장된 회의 기록·녹음 파일은 그대로 보인다`,async({page})=>{
    test.setTimeout(90000);
    const phone=width<=760;
    const {errors,recCalls}=await boot(page,width);
    // 녹음기는 첫 화면 뒤에 붙던 모듈이다 — 첫 화면이 다 뜬 뒤에도 없는지 본다.
    await expect.poll(()=>page.evaluate(()=>!!window.KPTUMeetingJoin),{timeout:15000}).toBe(true);
    await noRecording(page);
    // ① 사업 관리 [+] 메뉴: [새 사업 보고] / [사업영역 관리]뿐.
    const add=page.locator('#newMeetingBtn'),menu=page.locator('#bizAddMenu');
    await add.click();
    await expect(menu).toBeVisible();
    expect(await menu.evaluate(el=>[...el.querySelectorAll('button')].filter(b=>b.getClientRects().length).map(b=>b.textContent.trim()))).toEqual(['새 사업 보고','사업영역 관리']);
    await expect(menu).not.toContainText('녹음');
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    // ③ 저장된 보고를 열면 회의 결과·회의록 전문·회의자료의 녹음 파일이 그대로 보인다.
    await openMeetingResult(page,'meeting-1');
    const modal=page.locator('#meetingRoundDetailModal');
    await expect(modal.locator('#mrdResult')).toContainText('합성 결정 하나',{timeout:15000});
    const fold=modal.locator('#mrdSpecialFold');
    if(await fold.count()&&!(await fold.evaluate(el=>el.open)))await fold.locator('summary').click();
    await expect(modal.locator('#mrdSpecial')).toContainText('합성 회의록 전문 첫 줄입니다.');
    await expect(modal.locator('#mrdMaterials')).toContainText('합성 회의 녹음 1');
    await noRecording(page);
    // ② 고치기: 글자 단추는 [취소][저장] 둘, 이 순서(아이콘 ⋯·× 제외). PC는 머리 줄, 폰은 창 아래 줄.
    await modal.locator('#mrdMore').click();
    await page.locator('#mrdMoreMenu [data-mrd-more="edit"]').click();
    await expect(modal.locator('#mrdEditor')).toBeVisible();
    const row=modal.locator(phone?'#mrdEditFoot':'.modal-head .head-btns');
    expect(await row.evaluate(el=>[...el.querySelectorAll('button')].filter(b=>b.getClientRects().length&&!b.classList.contains('icon-btn')).map(b=>b.id))).toEqual(['mrdCancelEdit','mrdSaveEdit']);
    await expect(modal.locator('.modal-head')).not.toContainText('녹음');
    await noRecording(page);
    await page.screenshot({path:test.info().outputPath(`recording-removed-${width}.png`)});
    expect(await page.evaluate(()=>window.__micAsked)).toBe(0);
    expect(recCalls).toEqual([]);
    expect(errors).toEqual([]);
  });
}

for(const [label,width] of [['PC',1280],['폰',412]]){
  test(`${label} ${width}: 옛 녹음 정리 알림 주소(?rec_job=)로 열어도 사업 관리 화면이 뜨고, 전사·녹음 서버 동작을 부르지 않는다`,async({page})=>{
    test.setTimeout(90000);
    const {errors,recCalls,otherCalls}=await boot(page,width,'/app/?view=reports&rec_job=job-old-1&notice=meeting_done.d2026-12-01');
    await expect.poll(()=>page.evaluate(()=>!!window.KPTUMeetingJoin),{timeout:15000}).toBe(true);
    await expect(page.locator('#newMeetingBtn')).toBeVisible();
    await expect(page.locator('#appView')).not.toContainText('전사');
    await noRecording(page);
    expect(recCalls).toEqual([]);
    expect(otherCalls).toEqual([]);
    expect(errors).toEqual([]);
  });
}
