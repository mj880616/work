// S52-20 HOME-잊지말기한목록(요청함 11/07 14:37, 시안 docs/design/mockups/forget-one-list.html, 명진 14:44 '좋은데') ① 한 목록:
// - 정리함 화면 안은 칸 나눔 없이 한 목록, 새 것이 위. 텔레그램 요청·챙길 것·가족(잊지 말기 제안)·업데이트가 같은 줄(공용 notice-box)·같은 버튼
//   [할 일로][일정으로][노트로][이미 함] ×. 출처는 아래 작은 줄 맨 앞 흐린 꼬리표.
// FORGET-참고함(2026-11-29 사용자 결정 "참고함은 무시와 구분하기 위한 개념. 도움은 됐다는 소리. 무시는 도움도 안 됐다는 소리. 조직 사업 삭제 잘 안 씀"):
//   모든 줄(가족 포함) 같은 버튼 [할 일로][일정으로][노트로][이미 함][참고함] ×. 옛 [조직][사업]은 없다. 폰·폴드·PC에서 버튼 줄은 한 줄.
// - S71-58 FORGET-처리전만(사용자 결정 2026-11-26): 보기·출처 거르기([처리 전 ▾])는 없다 — 목록은 늘 처리 전(forget-pending-only.spec.mjs).
// - 각 버튼 동작은 기존 길 그대로(후보 상태 칸·가족 상태 칸·업데이트 보류 칸). 서버는 흉내, 글·이름은 모두 지어낸 것(가족 이름·번호·방 이름 없음).
import {test,expect} from '@playwright/test';
import {openHome} from './helpers/home-entry.mjs';
import {pressRowAct} from './helpers/nbx-act.mjs';
import {openRowMenuOn,fingerIfPhone} from './helpers/finger.mjs'; // PCM2: 넓은 화면은 줄 ⋯ 없음 — 우클릭·꾹 누르기
// PCM2: 넓은 화면(761px~)은 업무 제안·가족·소식 줄 ⋯ 없음(우클릭·꾹 누르기) — 업데이트 줄(u:)은 제 ⋯ 그대로.
const rowActs4=(width,row='')=>String(row).startsWith('u:')||width<=760?['이미 함','참고함','무시','⋯']:['이미 함','참고함','무시'];
const SB='https://xmlkxfjeagycwttklxjw.supabase.co';
const cid=n=>`c0000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const fid=n=>`a0000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const uid=n=>`10000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const famId='f0000000-0000-4000-8000-000000000001';
const cand=(n,over={})=>({id:cid(n),kind:'request',summary:`가짜 요청 ${n}`,due:null,source_kind:'telegram',source_id:fid(n),source_day:'2026-10-06',evidence:'근거',project_id:null,organization_id:null,status:'open',task_id:null,task_due:null,created_at:`2026-10-06T0${n}:00:00Z`,decided_at:null,...over});
const family=()=>[{id:famId,kind:'plan',body:'지어낸 약속 한 줄',said_when:null,firmness:'planned',origin:'telegram',origin_day:'2026-10-05',status:'new',created_at:'2026-10-06T02:30:00Z'}];
const base={workspace_id:'w',kind:'basket',title:null,created_at:'2026-10-06T00:00:00Z',updated_at:'2026-10-06T00:00:00Z',archived_at:null,ai_export_allowed:true,metadata:{},attachments:[]};
const notes=()=>[{...base,id:uid(1),raw_text:'지어낸 업데이트 하나\n둘째 줄',occurred_at:'2026-10-06T04:00:00Z'},{...base,id:uid(2),raw_text:'지어낸 보류 업데이트',occurred_at:'2026-10-06T00:30:00Z',archived_at:'2026-10-06T01:00:00Z'}];

// FORGET-소식합치기: AI가 고른 그날 업무 통화·텔레그램 소식(서버 표 app_journal_memorable) — 지어낸 글·지어낸 조직 이름.
const nid=n=>`b0000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const newsRow=(n,over={})=>({id:nid(n),day:'2026-10-06',source:'telegram',feed_item_id:fid(n),org_name:null,line:`가상 소식 ${n}`,status:'suggested',final_line:null,picked_at:`2026-10-06T0${n}:10:00Z`,decided_at:null,...over});
async function fixture(page,{failReopen=false,width=390,touch=true,features=['telegram','family'],lockFeatures=null,news=[],cands=[cand(1),cand(3,{source_kind:'basket',summary:'지어낸 챙길 것'}),cand(5,{status:'tasked',decided_at:'2026-10-06T06:00:00Z'})]}={}){
  await page.setViewportSize({width,height:900});
  if(touch)await fingerIfPhone(page,width); // 폰 폭 시험은 손가락 기기(helpers/finger.mjs)
  const lockChecks=[],patches=[],feedback=[],famPatches=[],notePatches=[],rows=notes(),newsPatches=[],orgPosts=[],asked=[],fixes=[],orgDeletes=[],bizPosts=[],bizDeletes=[];
  await openHome(page,{beforeLoad:async()=>{
    await page.route(u=>u.origin===SB&&u.pathname==='/rest/v1/rpc/app_my_features',r=>r.fulfill({json:features}));
    // SEC-기능PIN잠금: 잠근 기능(서버 설정 흉내). 없으면 공용 기본값(잠금 없음).
    if(lockFeatures)await page.route(u=>u.origin===SB&&u.pathname==='/rest/v1/rpc/app_lock_read',r=>r.fulfill({json:{has_pin:true,features:lockFeatures,relock:'5m',left:5,blocked_until:null}}));
    // S67-25 그 자리 풀기: PIN 대조·남은 횟수는 서버(흉내) — 화면은 결과만 받는다. 맞는 PIN은 합성 값 '1234'.
    if(lockFeatures){let fail=0;await page.route(u=>u.origin===SB&&u.pathname==='/rest/v1/rpc/app_lock_check',r=>{lockChecks.push(1);const ok=r.request().postDataJSON()?.p_pin==='1234';if(ok)fail=0;else fail++;return r.fulfill({json:ok?{ok:true,left:5,blocked_until:null}:{ok:false,left:5-fail,blocked_until:null}});});}
    await page.route(u=>u.origin===SB&&u.pathname==='/rest/v1/app_todo_candidates',async r=>{
      const req=r.request(),q=new URL(req.url()).searchParams;
      if(req.method()==='PATCH'){
        const id=q.get('id').replace(/^eq\./,''),from=q.get('status').replace(/^eq\./,''),body=req.postDataJSON(),row=cands.find(c=>c.id===id&&c.status===from);
        patches.push({id,from,body});if(!row)return r.fulfill({json:[]});
        Object.assign(row,body);return r.fulfill({json:[{id,status:row.status,task_id:row.task_id,decided_at:row.decided_at}]});
      }
      let out=cands;const st=q.get('status');
      if(st==='eq.open')out=out.filter(c=>c.status==='open');else if(st?.startsWith('in.'))out=out.filter(c=>c.status!=='open');
      if(q.get('source_kind')==='eq.telegram')out=out.filter(c=>c.source_kind==='telegram');
      return r.fulfill({json:out});
    });
    await page.route(u=>u.origin===SB&&u.pathname==='/rest/v1/app_todo_feedback',async r=>{
      const req=r.request();
      if(req.method()==='POST'){feedback.push(req.postDataJSON());return r.fulfill({status:201,json:[{id:`e0000000-0000-4000-8000-00000000000${feedback.length}`}]});}
      if(req.method()==='DELETE')return r.fulfill({status:204,body:''});
      return r.fulfill({json:[]});
    });
    await page.route(u=>u.origin===SB&&u.pathname==='/rest/v1/app_feed_items',r=>r.fulfill({json:[{id:fid(1),room_key:'room-a',room_label:'가상 지부방'}]}));
    await page.route(u=>u.origin===SB&&u.pathname==='/rest/v1/app_family_notes',r=>{
      const req=r.request();
      if(req.method()==='PATCH'){famPatches.push(req.postDataJSON());return r.fulfill({json:[{id:famId}]});}
      return r.fulfill({json:family()});
    });
    await page.route(u=>u.origin===SB&&u.pathname==='/rest/v1/app_notes',async r=>{
      const req=r.request(),q=new URL(req.url()).searchParams;
      const pick=row=>(!q.get('kind')||'eq.'+row.kind===q.get('kind'))&&(!q.get('id')||'eq.'+row.id===q.get('id'));
      if(req.method()==='GET'){if(q.get('metadata'))return r.fulfill({json:[]});return r.fulfill({json:rows.filter(pick)});}
      if(req.method()==='PATCH'){const body=req.postDataJSON();notePatches.push({id:q.get('id'),body});const hit=rows.filter(pick);hit.forEach(row=>Object.assign(row,body));return r.fulfill({json:hit});}
      return r.fulfill({status:500,json:{}});
    });
    await page.route(u=>u.origin===SB&&u.pathname==='/rest/v1/app_record_links',r=>r.fulfill({json:[]}));
    await page.route(u=>u.origin===SB&&u.pathname==='/rest/v1/app_journal_memorable',async r=>{
      const req=r.request(),q=new URL(req.url()).searchParams;
      if(req.method()==='PATCH'){const id=q.get('id').replace(/^eq\./,''),body=req.postDataJSON(),row=news.find(x=>x.id===id);newsPatches.push({id,body});if(!row||(failReopen&&body.status==='suggested'))return r.fulfill({json:[]});Object.assign(row,body);return r.fulfill({json:[{id,status:row.status}]});}
      return r.fulfill({json:news});
    });
    await page.route(u=>u.origin===SB&&u.pathname==='/rest/v1/app_suborganizations',r=>r.fulfill({json:[{id:'d0000000-0000-4000-8000-000000000001',name:'가상 지부',aliases:['가상지부'],active:true}]}));
    await page.route(u=>u.origin===SB&&u.pathname==='/rest/v1/app_suborganization_assignees',r=>r.fulfill({json:[]}));
    await page.route(u=>u.origin===SB&&u.pathname==='/rest/v1/app_suborganization_updates',r=>{
      const req=r.request(),q=new URL(req.url()).searchParams;
      // FORGET-넣기되돌리기: [되돌리기]는 넣을 때 받은 id·그 조직 id로 한 줄 DELETE(org-row-delete.js 기존 길).
      if(req.method()==='DELETE'){orgDeletes.push({id:q.get('id'),org:q.get('organization_id')});return r.fulfill({json:[{id:q.get('id').replace(/^eq\./,'')}]});}
      if(req.method()!=='POST')return r.fulfill({json:[]});
      const body=req.postDataJSON();orgPosts.push(body);return r.fulfill({status:201,json:[{id:`e1000000-0000-4000-8000-00000000000${orgPosts.length}`,...body,occurred_at:'2026-10-06T09:00:00Z'}]});
    });
    await page.route(u=>u.origin===SB&&u.pathname==='/rest/v1/app_business_records',r=>{
      const req=r.request(),q=new URL(req.url()).searchParams;
      if(req.method()==='DELETE'){bizDeletes.push({id:q.get('id'),ws:q.get('workspace_id')});return r.fulfill({json:[{id:q.get('id').replace(/^eq\./,'')}]});}
      if(req.method()!=='POST')return r.fulfill({json:[]});
      const body=req.postDataJSON();bizPosts.push(body);return r.fulfill({status:201,json:[{id:`e2000000-0000-4000-8000-00000000000${bizPosts.length}`,...body}]});
    });
    await page.route(u=>u.origin===SB&&u.pathname==='/functions/v1/ai-assist',r=>{
      let body=null;try{body=r.request().postDataJSON();}catch{body=null;}
      if(body?.kind==='journal_memorable'){asked.push(body);return r.fulfill({json:{ok:true,kind:'journal_memorable',day:body.day,skipped:'fresh'}});}
      // S70-29: 옛 소식 다시 판정은 지웠다 — 혹시 부르면 기록만 해 두고(시험이 0개를 확인) 서버처럼 거절한다.
      if(body?.kind==='journal_memorable_recheck'){fixes.push(body);return r.fulfill({status:400,json:{ok:false,error:'invalid_request'}});}
      return r.fallback();
    });
  }});
  await page.evaluate(()=>window.KPTURouter.go('basket'));
  await expect(page.locator('#basketView [data-forget-section]')).toBeVisible();
  return {lockChecks,patches,feedback,famPatches,notePatches,cands,newsPatches,orgPosts,asked,fixes,orgDeletes,bizPosts,bizDeletes};
}
const list=page=>page.locator('#basketView [data-forget-section] .nbx-list');
const line=(page,key)=>page.locator(`#basketView [data-nbx-row="${key}"]`);
const noWide=page=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth);
// 버튼 줄이 한 줄인가: 모든 버튼의 세로 범위가 겹친다(가장 아래 버튼의 위가 가장 위 버튼의 아래보다 위). right = 가장 오른쪽 끝.
const oneLine=gs=>gs.map(g=>{const bs=[...g.children].filter(b=>b.getClientRects().length).map(b=>b.getBoundingClientRect());return {one:Math.max(...bs.map(b=>b.top))<Math.min(...bs.map(b=>b.bottom)),right:Math.max(...bs.map(b=>b.right))};});

for(const width of [390,884,1280])test(`${width}px: 업무·가족 두 묶음(묶음 안은 새 것이 위), 같은 줄·같은 버튼(참고함 포함, 조직·사업 없음), 출처 꼬리표`,async({page},info)=>{
  await fixture(page,{width});
  await expect(list(page).locator('[data-nbx-row]')).toHaveCount(4);
  // V89-HM2 FORGET-두묶음: 가족 기능이 있으면 업무 묶음(새 것이 위: 업데이트 04:00 → 챙길 것 03:00 → 텔레그램 01:00) 다음 가족 묶음(02:30).
  expect(await list(page).locator('[data-nbx-row]').evaluateAll(ls=>ls.map(l=>l.dataset.nbxRow))).toEqual([`u:${uid(1)}`,`c:${cid(3)}`,`c:${cid(1)}`,`f:${famId}`]);
  await expect(list(page).locator('.nbx-src')).toHaveText(['AI 제안','텔레그램','가족']);
  await expect(line(page,`c:${cid(1)}`).locator('.nbx-meta')).toHaveText('텔레그램가상 지부방 · 10/6›');
  await expect(line(page,`c:${cid(3)}`).locator('.nbx-meta')).toHaveText('AI 제안잊지 말기에서 · 10/6›');
  // FORGET-줄단추정리: 줄마다 같은 버튼 [이미 함][참고함][무시] + ⋯ 하나, 모든 폭에서 늘 보인다. [할 일로]·노트 갈래·[일정으로]는 ⋯ 안(아래 시험).
  for(const r of [`c:${cid(1)}`,`f:${famId}`,`c:${cid(3)}`,`u:${uid(1)}`]){
    await expect(line(page,r).locator('.nbx-acts > button')).toHaveText(rowActs4(width,r));
    await expect(line(page,r).locator('.nbx-acts > button:visible')).toHaveText(rowActs4(width,r));
  }
  await expect(list(page).locator('[data-nbx-act="org"],[data-nbx-act="area"]')).toHaveCount(0);
  // 버튼 줄은 줄마다 한 줄(두 줄로 꺾이지 않음)이고 화면 밖으로 나가지 않는다.
  const rows=await list(page).locator('[data-nbx-row] .nbx-acts').evaluateAll(oneLine);
  for(const r of rows){expect(r.one).toBe(true);expect(r.right).toBeLessThanOrEqual(width);}
  // '분류' 글자·옛 칸 제목(나한테 온 요청·챙길 것·업데이트 칸)·옛 칩 줄은 없다.
  await expect(page.locator('#basketView')).not.toContainText('분류');
  await expect(page.locator('#basketView [data-inbox-todo-section],#basketView [data-inbox-asks-host],#basketView [data-update-filters],#basketView [data-basket-filter]')).toHaveCount(0);
  // 같은 줄 모양: 출처마다 내용·작은 줄·버튼의 글자 크기·높이가 같다.
  const look=await list(page).locator('[data-nbx-row]').evaluateAll(ls=>ls.map(l=>{const s=(sel,p)=>getComputedStyle(l.querySelector(sel))[p];return [s('.nbx-body','fontSize'),s('.nbx-meta','fontSize'),s('[data-nbx-act="done"]','fontSize'),s('[data-nbx-act="done"]','height')].join('|');}));
  expect(new Set(look).size).toBe(1);
  expect(await noWide(page)).toBe(true);
  await page.screenshot({path:info.outputPath(`forget-one-list-${width}.png`)});
});

// S71-58: 처리한 줄(보냄·이미 함·무시·연결 완료)은 처리 전 목록에 없다.
test('처리한 줄(보냄 후보·보류 업데이트)은 목록에 없다',async({page})=>{
  await fixture(page,{width:1280});
  await expect(list(page).locator('[data-nbx-row]')).toHaveCount(4);
  await expect(line(page,`c:${cid(5)}`)).toHaveCount(0);
  await expect(line(page,`u:${uid(2)}`)).toHaveCount(0);
});

test('버튼 동작은 기존 길 그대로: 후보 [이미 함]·[×], 가족 [×], 업데이트 [×](보류) — 모두 되돌리기',async({page})=>{
  const {patches,feedback,famPatches,notePatches}=await fixture(page,{width:1280});
  await line(page,`c:${cid(1)}`).locator('[data-nbx-act="done"]').click();
  await expect(line(page,`c:${cid(1)}`)).toHaveCount(0);
  await expect.poll(()=>patches.length).toBeGreaterThan(0); // UI-바로반영(이슈 3885): 줄이 먼저 빠지고 서버 쓰기는 뒤에서
  expect(patches[0]).toMatchObject({id:cid(1),from:'open',body:{status:'done'}});
  await expect.poll(()=>feedback.length).toBe(1);expect(feedback[0]).toMatchObject({candidate_id:cid(1),outcome:'done'});
  await page.locator('[data-undo-action]').click();
  await expect.poll(()=>patches.length).toBe(2);expect(patches[1]).toMatchObject({id:cid(1),from:'done',body:{status:'open'}});
  await expect(line(page,`c:${cid(1)}`)).toBeVisible();

  await pressRowAct(page,line(page,`f:${famId}`),'dismissed');
  await expect(line(page,`f:${famId}`)).toHaveCount(0);
  await expect.poll(()=>famPatches.length).toBe(1);expect(famPatches[0]).toMatchObject({status:'dismissed'});
  await page.locator('[data-undo-action]').click();
  await expect.poll(()=>famPatches.length).toBe(2);expect(famPatches[1]).toMatchObject({status:'new'});
  await expect(line(page,`f:${famId}`)).toBeVisible();

  await pressRowAct(page,line(page,`u:${uid(1)}`),'dismissed');
  await expect(line(page,`u:${uid(1)}`)).toHaveCount(0);
  await expect.poll(()=>notePatches.length).toBe(1);expect(notePatches[0].body.archived_at).toBeTruthy();
  await page.locator('[data-undo-action]').click();
  await expect.poll(()=>notePatches.length).toBe(2);expect(notePatches[1].body).toMatchObject({archived_at:null});
  await expect(line(page,`u:${uid(1)}`)).toBeVisible();
});

test('업데이트 줄: 내용을 누르면 그 업데이트가 열리고, [참고함]은 보류로 빼고 \'참고했어요\' 되돌리기',async({page})=>{
  const {notePatches}=await fixture(page,{width:1280});
  await line(page,`u:${uid(1)}`).locator('[data-basket-row]').click();
  await expect(page.locator('[data-basket-detail]')).toBeVisible();
  await page.goBack();
  await expect(line(page,`u:${uid(1)}`)).toBeVisible();
  await pressRowAct(page,line(page,`u:${uid(1)}`),'noted');
  await expect(line(page,`u:${uid(1)}`)).toHaveCount(0);
  await expect.poll(()=>notePatches.length).toBe(1);expect(notePatches[0].body.archived_at).toBeTruthy();
  await expect(page.locator('[data-undo-notice]')).toContainText('참고했어요.');
  await page.locator('[data-undo-action]').click();
  await expect.poll(()=>notePatches.length).toBe(2);expect(notePatches[1].body).toMatchObject({archived_at:null});
  await expect(line(page,`u:${uid(1)}`)).toBeVisible();
});

test('가족 기능이 없는 작업공간은 가족 줄이 없고(서버 기능 목록), 나머지는 같은 한 목록',async({page})=>{
  await fixture(page,{features:[]});
  await expect(list(page).locator('[data-nbx-row]')).toHaveCount(3);
  await expect(list(page).locator('[data-forget-src="family"]')).toHaveCount(0);
  await expect(line(page,`c:${cid(1)}`)).toBeVisible();
});

// 잠금 대상 아님(명진 12/3 15:55 "잊지말기는 걍 잠그지마"): 12:44 결정(#3480)을 뒤집는다. 아래 시험들은 예전에 '잠김 한 줄·그 자리 PIN 창'을 지키던 것이고,
// 기대를 새 결정으로 바꿨다(지우지 않음): 통화·텔레그램을 잠가도 잊지 말기는 소식·텔레그램 요청·가족 줄을 모두 그리고, 잠김 줄·PIN 창이 없다. 다른 화면의 잠금은 이 화면 밖(그대로).
test('통화·텔레그램을 잠가도 소식·텔레그램 요청 줄이 그대로 보이고 잠김 줄은 없다',async({page})=>{
  const news=[newsRow(2,{org_name:'가상 지부'}),newsRow(4,{source:'call',line:'가상 통화 소식'})];
  await fixture(page,{news,features:['telegram','calls','family'],lockFeatures:['calls','telegram']});
  await expect(list(page).locator('[data-forget-src="news"]')).toHaveCount(2);
  await expect(list(page).locator('[data-forget-src="telegram"]')).not.toHaveCount(0);
  await expect(list(page)).toContainText('가상 통화 소식');
  await expect(list(page).locator('[data-forget-locked],[data-locked-line]')).toHaveCount(0);
  await expect(list(page).locator('[data-forget-src="todo"]').first()).toBeVisible();
});

test('통화·텔레그램을 잠가도 가족 줄(출처 텔레그램)이 그대로 보인다',async({page})=>{
  await fixture(page,{width:412,features:['telegram','calls','family'],lockFeatures:['calls','telegram']});
  await expect(list(page).locator('[data-forget-src="family"]')).toHaveCount(1);
  await expect(list(page)).toContainText('지어낸 약속 한 줄');
  await expect(list(page).locator('[data-forget-locked]')).toHaveCount(0);
});

// S71-19·S67-25(잠김 줄 모양·그 자리 PIN 창)는 이 화면에서 없어졌다 — 폰 폭 390·412에서도 잠김 줄·PIN 창이 안 뜨고, 줄을 눌러도 PIN을 묻지 않는다(서버 잠금 확인 0번).
for(const width of [390,412])test(`${width}: 잠금을 켜도 잊지 말기에 잠김 줄·PIN 창이 없고 줄이 그대로, 가로로 넘치지 않음`,async({page})=>{
  const news=[newsRow(2,{org_name:'가상 지부'}),newsRow(4,{source:'call',line:'가상 통화 소식'})];
  const {lockChecks}=await fixture(page,{width,news,features:['telegram','calls','family'],lockFeatures:['calls','telegram']});
  await expect(list(page)).toContainText('가상 통화 소식');
  await expect(list(page).locator('[data-forget-locked],[data-locked-line],button.lk-open')).toHaveCount(0);
  await list(page).locator('[data-forget-src="news"]').first().click();
  await expect(page.locator('dialog.lk-here')).toHaveCount(0);
  expect(await page.evaluate(()=>window.KPTURouter.current)).toBe('basket');
  expect(await noWide(page)).toBe(true);
  expect(lockChecks.length).toBe(0);
});

// FORGET-소식합치기(요청함 11/08 21:02~21:19, 시안 docs/design/mockups/forget-news-link.html): 업무일지 '기억할 통화·텔레그램' 줄이
// 잊지 말기 한 목록에 출처 '소식'으로 들어온다. 버튼은 다른 줄과 같다(FORGET-참고함: [참고함] 있음, [조직][사업] 없음).
for(const width of [390,884,1280])test(`소식 줄: '소식 · 텔레그램/통화' 꼬리표·같은 버튼(한 줄), 처리 전 소식도 빨간 숫자에 셈 ${width}`,async({page})=>{
  const news=[newsRow(2,{org_name:'가상 지부'}),newsRow(4,{source:'call',line:'가상 통화 소식'}),newsRow(6,{status:'kept',final_line:'가상 넣은 소식',decided_at:'2026-10-06T07:00:00Z'})];
  const {asked}=await fixture(page,{width,news});
  await expect(list(page).locator('[data-forget-src="news"]')).toHaveCount(2);
  await expect(line(page,`n:${nid(2)}`).locator('.nbx-src')).toHaveText('소식 · 텔레그램');
  await expect(line(page,`n:${nid(4)}`).locator('.nbx-src')).toHaveText('소식 · 통화');
  await expect(line(page,`n:${nid(2)}`).locator('.nbx-body')).toHaveText('가상 지부 · 가상 소식 2');
  for(const n of [2,4])await expect(line(page,`n:${nid(n)}`).locator('.nbx-acts > button')).toHaveText(rowActs4(width));
  await expect(list(page).locator('[data-forget-news-more]')).toHaveCount(0);
  for(const r of await list(page).locator('[data-forget-src="news"] .nbx-acts').evaluateAll(oneLine)){expect(r.one).toBe(true);expect(r.right).toBeLessThanOrEqual(width);}
  // 처리 전 수: 업데이트 1 + 챙길 것 1 + 텔레그램 요청 1 + 가족 1 + 소식 2 = 6 (메뉴 '홈' 표시와 같은 숫자).
  await expect(page.locator('#appView')).toHaveAttribute('data-home-asks','6');
  expect(asked).toEqual([{kind:'journal_memorable',day:'2026-10-06'}]);
  // 넣은(처리한) 소식은 목록에 없다(S71-58).
  await expect(line(page,`n:${nid(6)}`)).toHaveCount(0);
  expect(await noWide(page)).toBe(true);
});
test('소식 줄: ×는 무시(dropped)·되돌리기, [이미 함]은 처리함(kept)',async({page})=>{
  const news=[newsRow(4,{org_name:'모르는 팀'})];
  const {newsPatches}=await fixture(page,{width:1280,news});
  await pressRowAct(page,line(page,`n:${nid(4)}`),'dismissed');
  await expect.poll(()=>newsPatches.length).toBe(1);
  expect(newsPatches[0]).toMatchObject({id:nid(4),body:{status:'dropped'}});
  await expect(line(page,`n:${nid(4)}`)).toHaveCount(0);
  await page.locator('[data-undo-action]').click();
  await expect.poll(()=>newsPatches.length).toBe(2);
  expect(newsPatches[1]).toMatchObject({id:nid(4),body:{status:'suggested',decided_at:null}});
  await expect(line(page,`n:${nid(4)}`)).toBeVisible();
  await line(page,`n:${nid(4)}`).locator('[data-nbx-act="done"]').click();
  await expect.poll(()=>newsPatches.length).toBe(3);
  expect(newsPatches[2]).toMatchObject({id:nid(4),body:{status:'kept',final_line:'가상 소식 4'}});
  await expect(line(page,`n:${nid(4)}`)).toHaveCount(0);
});
// FORGET-참고함: [참고함] = 옮기진 않지만 알려 준 게 도움이 됨. 누르면 줄이 빠지고 공용 되돌리기 알림 '참고했어요' + [되돌리기].
// 서버에는 출처마다 [무시]와 다른 값: 후보 = 상태 dismissed + 결과 기록 noted(무시는 결과 기록 dismissed), 소식 = 상태 noted(무시는 dropped), 가족 = 상태 noted(무시는 dismissed).
const undoBox=page=>page.locator('[data-undo-notice]');
for(const width of [412,1280])test(`[참고함]: 줄이 빠지고 '참고했어요' 되돌리기, 서버에는 무시와 다른 값(후보·소식·가족), 새로고침 뒤에도 안 보임 ${width}`,async({page})=>{
  const news=[newsRow(2)];
  const fx=await fixture(page,{width,news});
  const {patches,feedback,newsPatches,famPatches}=fx;
  // 후보(텔레그램 요청): 상태 dismissed + 결과 기록 noted.
  await pressRowAct(page,line(page,`c:${cid(1)}`),'noted');
  await expect(line(page,`c:${cid(1)}`)).toHaveCount(0);
  await expect(undoBox(page)).toContainText('참고했어요.');
  await expect(undoBox(page).locator('[data-undo-action]')).toHaveText('되돌리기');
  await expect.poll(()=>patches.length).toBeGreaterThan(0); // UI-바로반영(이슈 3885): 줄이 먼저 빠지고 서버 쓰기는 뒤에서
  expect(patches[0]).toMatchObject({id:cid(1),from:'open',body:{status:'dismissed'}});
  await expect.poll(()=>feedback.length).toBe(1);expect(feedback[0]).toMatchObject({candidate_id:cid(1),outcome:'noted'});
  await undoBox(page).locator('[data-undo-action]').click();
  await expect.poll(()=>patches.length).toBe(2);expect(patches[1]).toMatchObject({id:cid(1),from:'dismissed',body:{status:'open'}});
  await expect(line(page,`c:${cid(1)}`)).toBeVisible();
  // [무시]는 다른 값(결과 기록 dismissed).
  await pressRowAct(page,line(page,`c:${cid(3)}`),'dismissed');
  await expect.poll(()=>feedback.length).toBe(2);expect(feedback[1]).toMatchObject({candidate_id:cid(3),outcome:'dismissed'});
  expect(feedback[1].outcome).not.toBe(feedback[0].outcome);
  // 소식: 상태 noted.
  await pressRowAct(page,line(page,`n:${nid(2)}`),'noted');
  await expect.poll(()=>newsPatches.length).toBe(1);
  expect(newsPatches[0]).toMatchObject({id:nid(2),body:{status:'noted',final_line:null}});
  await expect(line(page,`n:${nid(2)}`)).toHaveCount(0);
  await expect(undoBox(page)).toContainText('참고했어요.');
  // 가족: 상태 noted.
  await pressRowAct(page,line(page,`f:${famId}`),'noted');
  await expect.poll(()=>famPatches.length).toBe(1);expect(famPatches[0]).toMatchObject({status:'noted'});
  await expect(line(page,`f:${famId}`)).toHaveCount(0);
  // 후보를 다시 [참고함] → 서버(흉내) 상태가 dismissed라 새로고침 뒤에도 처리 전 목록에 없다. 소식 줄도 noted라 없다.
  await pressRowAct(page,line(page,`c:${cid(1)}`),'noted');
  await expect.poll(()=>feedback.length).toBe(3);expect(feedback[2]).toMatchObject({candidate_id:cid(1),outcome:'noted'});
  await page.reload();
  await expect(page.locator('#appView')).toHaveClass(/kptu-ui-ready/,{timeout:20000});
  await page.evaluate(()=>window.KPTURouter.go('basket'));
  await expect(page.locator('#basketView [data-forget-section]')).toBeVisible();
  await expect(line(page,`c:${cid(3)}`)).toHaveCount(0);
  await expect(line(page,`u:${uid(1)}`)).toBeVisible();
  await expect(line(page,`c:${cid(1)}`)).toHaveCount(0);
  await expect(line(page,`n:${nid(2)}`)).toHaveCount(0);
  expect(await noWide(page)).toBe(true);
});
// FORGET-소식바로잡기 ②⑤: AI가 정한 종류·이유(app_journal_memorable_picks를 붙여 읽음) — 줄 밑 이유 한 줄, 맞는 버튼만 굵게(누르는 건 사람).
// 종류가 없는 옛 기준 줄은 처리 전·빨간 숫자에 들지 않는다.
for(const width of [390,1280])test(`소식 줄 새 기준: 이유 한 줄 + 맞는 버튼 굵게, 옛 기준 줄은 처리 전·숫자에 없음 ${width}`,async({page})=>{
  const news=[newsRow(2,{org_name:'가상 지부',app_journal_memorable_picks:{kind:'org',reason:'조직보고 · 가상 지부'}}),
    newsRow(4,{line:'가상 일정 소식',app_journal_memorable_picks:{kind:'event',reason:'일정 · 11.14. 14:00'}}),
    newsRow(5,{line:'옛 기준 소식',app_journal_memorable_picks:null})];
  await fixture(page,{width,news});
  await expect(list(page).locator('[data-forget-src="news"]')).toHaveCount(2);
  await expect(line(page,`n:${nid(5)}`)).toHaveCount(0);
  await expect(line(page,`n:${nid(2)}`).locator('.nbx-why')).toHaveText('조직보고 · 가상 지부');
  // FORGET-참고함: AI가 조직(org)으로 고른 줄은 [조직] 버튼이 없어 굵게 할 버튼이 없다(이유 한 줄은 그대로).
  await expect(line(page,`n:${nid(2)}`).locator('[data-nbx-hint]')).toHaveCount(0);
  // FORGET-줄단추정리 → MU2-2: 고른 [일정으로]는 ⋯ [보낼 곳…] 하위 창 안이라 메뉴에서는 [보낼 곳…]이, 창 안에서는 [일정으로]가 굵다(줄 ⋯에 그 이름 표시).
  await expect(line(page,`n:${nid(4)}`).locator('[data-nbx-hint]')).toHaveCount(0);
  expect(await line(page,`n:${nid(4)}`).evaluate(r=>(r.matches('[data-nbx-menu-hint]')?r:r.querySelector('[data-nbx-menu-hint]'))?.dataset.nbxMenuHint)).toBe('event'); // PCM2: 넓은 화면은 ⋯ 대신 줄에
  await expect(line(page,`n:${nid(4)}`).locator('.nbx-acts > button')).toHaveText(rowActs4(width));
  await openRowMenuOn(line(page,`n:${nid(4)}`),'.nbx-more');
  await expect(page.locator('#forgetRowMenu .nbx-hint')).toHaveText('보낼 곳…');
  const w=await page.locator('#forgetRowMenu .nbx-hint').evaluate(b=>Number(getComputedStyle(b).fontWeight));
  await page.locator('#forgetRowMenu .nbx-hint').click();
  await expect(page.locator('#forgetSendSheet .nbx-hint')).toHaveText('일정으로');
  const w2=await page.locator('#forgetSendSheet .nbx-hint').evaluate(b=>Number(getComputedStyle(b).fontWeight));
  await page.keyboard.press('Escape');await expect(page.locator('#forgetSendSheet')).toBeHidden();
  for(const x of [w,w2]){expect(x).toBeGreaterThan(400);expect(x).toBeLessThanOrEqual(500);}
  // 업데이트 1 + 챙길 것 1 + 텔레그램 요청 1 + 가족 1 + 새 기준 소식 2 = 6(옛 기준 1은 세지 않음).
  await expect(page.locator('#appView')).toHaveAttribute('data-home-asks','6');
  for(const r of await list(page).locator('[data-forget-src="news"] .nbx-acts').evaluateAll(oneLine)){expect(r.one).toBe(true);expect(r.right).toBeLessThanOrEqual(width);}
});
// S70-29(2026-11-25 명진 '다 없애 1회용 기능'): '옛 소식 n개 새 기준으로 정리 [정리]' 줄은 지웠다.
// 옛 기준 줄(종류 없음)·방향 규칙 전 할 일 줄이 있어도 정리 줄이 없고, 서버 다시 판정(journal_memorable_recheck)도 부르지 않는다. 옛 기준 줄은 세지도 않는다.
for(const width of [390,1280])test(`옛 소식 정리 줄은 없다(일회용 지움) ${width}`,async({page})=>{
  const news=[newsRow(2,{app_journal_memorable_picks:{kind:'task',reason:'할 일',picked_at:'2026-10-06T01:00:00Z'}}),newsRow(5,{line:'옛 기준 소식',app_journal_memorable_picks:null}),newsRow(6,{line:'옛 기준 둘',app_journal_memorable_picks:null})];
  const {fixes}=await fixture(page,{width,news});
  await expect(list(page).locator('[data-forget-src="news"]')).toHaveCount(1);
  await expect(page.locator('#basketView [data-forget-fix], #basketView [data-forget-fix-ask]')).toHaveCount(0);
  await expect(page.locator('#basketView [data-forget-status]')).not.toContainText('옛 소식');
  expect(fixes).toEqual([]);
  expect(await noWide(page)).toBe(true);
});
test('운영자 기능(통화·텔레그램)이 없는 작업공간은 소식 줄도 소식 읽기·AI 요청도 없다',async({page})=>{
  const {asked}=await fixture(page,{features:[],news:[newsRow(2)]});
  await expect(list(page).locator('[data-nbx-row]')).toHaveCount(3);
  await expect(list(page).locator('[data-forget-src="news"]')).toHaveCount(0);
  expect(asked).toEqual([]);
});

// FORGET-줄단추정리(2026-11-29 사용자 결정 20:27 — 옛 UI-잊지말기줄단추의 폭별 접기·PC 마우스 올린 줄만 보이기를 대체): 모든 폭에서 줄에 [이미 함][참고함][무시] ⋯,
// ⋯ = [할 일로][보낼 곳…](MU2-2, 노트 갈래·일정으로·다른 노트에는 하위 창) · 가는 줄 · 나머지. 우클릭은 그 줄 ⋯ 메뉴. 사진: FORGET_ROW_SHOTS 폴더가 있으면 남긴다.
const ROW_SHOTS=process.env.FORGET_ROW_SHOTS||'';
const opacity=l=>l.evaluate(e=>Number(getComputedStyle(e).opacity));
const menuTexts=m=>m.locator('button, hr').evaluateAll(xs=>xs.map(x=>x.tagName==='HR'?'—':x.textContent.trim()));
test('PC 1280: 줄 버튼은 마우스를 올리지 않아도 보이고, 우클릭은 그 줄 ⋯ 메뉴(맨 위 [할 일로] 노트 갈래) — [무시]는 줄 버튼·되돌리기',async({page},info)=>{
  const {patches}=await fixture(page,{width:1280});
  const a=line(page,`c:${cid(3)}`),b=line(page,`c:${cid(1)}`);
  await page.mouse.move(2,2);
  for(const r of [a,b]){expect(await opacity(r.locator('.nbx-acts'))).toBe(1);await expect(r.locator('.nbx-acts > button:visible')).toHaveText(rowActs4(1280));}
  if(ROW_SHOTS)await page.screenshot({path:`${ROW_SHOTS}/forget-row-pc-1280.png`});
  await page.screenshot({path:info.outputPath('forget-row-pc-1280.png')});
  // 우클릭(줄 내용 위) = 그 줄 ⋯ 메뉴. 챙길 것 줄은 맨 아래 [내 일 아님].
  await a.locator('.nbx-meta').click({button:'right'});
  const menu=page.locator('#forgetRowMenu');
  await expect(menu).toBeVisible();
  expect(await menuTexts(menu)).toEqual(['할 일로','보낼 곳…','—','내 일 아님']);
  await menu.getByRole('button',{name:'보낼 곳…',exact:true}).click();
  await expect(page.locator('#forgetSendSheet [data-nbx-send]')).toHaveText(['업무 노트에','가족 노트에','일정으로','다른 노트에']);
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();await expect(page.locator('#forgetSendSheet')).toBeHidden();
  // [무시]는 줄 버튼(무시로 빼고 되돌리기).
  await b.locator('[data-nbx-act="dismissed"]').click();
  await expect(b).toHaveCount(0);
  await expect.poll(()=>patches.length).toBeGreaterThan(0); // UI-바로반영(이슈 3885): 줄이 먼저 빠지고 서버 쓰기는 뒤에서
  expect(patches[0]).toMatchObject({id:cid(1),from:'open',body:{status:'dismissed'}});
  await page.locator('[data-undo-action]').click();
  await expect(line(page,`c:${cid(1)}`)).toBeVisible();
});

// 폴드 접힘(344)·폰 412·폴드 펼침 884(터치): 같은 규칙, 줄 버튼은 한 줄·넘침 없음, 출처·날짜 글이 먼저 줄어든다. 동작은 기존 길 그대로.
for(const width of [344,412,884])test(`폰 ${width}(터치): 줄에는 [이미 함][참고함][무시] ⋯, ⋯ 맨 위 [할 일로] 노트 갈래, 각 동작은 기존 길`,async({browser},info)=>{
  const ctx=await browser.newContext({hasTouch:true,isMobile:width<761,viewport:{width,height:900}});
  const page=await ctx.newPage();
  const {patches,feedback,famPatches,notePatches}=await fixture(page,{width});
  for(const r of [`c:${cid(1)}`,`c:${cid(3)}`,`f:${famId}`,`u:${uid(1)}`])await expect(line(page,r).locator('.nbx-acts > button:visible')).toHaveText(rowActs4(width,r));
  // 출처·날짜 글은 줄마다 조금은 남는다(단추가 다 밀어내지 않음 — 0이 아니라 글자 몇 자 + …). 리눅스 CI 글꼴은 로컬보다 넓어 344에서 약 30px.
  for(const w of await list(page).locator('[data-nbx-row] .nbx-row2 > .nbx-meta').evaluateAll(ms=>ms.map(m=>m.getBoundingClientRect().width)))expect(w).toBeGreaterThanOrEqual(24);
  // 줄 버튼은 내용 아래 작은 줄 한 줄(출처 꼬리표와 같은 줄, 아래로 떨어지지 않음).
  for(const r of await list(page).locator('[data-nbx-row] .nbx-row2').evaluateAll(rs=>rs.map(r=>{const m=r.querySelector('.nbx-meta'),a=r.querySelector('.nbx-acts');return Math.abs(m.getBoundingClientRect().top-a.getBoundingClientRect().top)<m.getBoundingClientRect().height+4&&a.getBoundingClientRect().top<m.getBoundingClientRect().bottom;})))expect(r).toBe(true);
  for(const r of await list(page).locator('[data-nbx-row] .nbx-acts').evaluateAll(oneLine)){expect(r.one).toBe(true);expect(r.right).toBeLessThanOrEqual(width);}
  expect(await noWide(page)).toBe(true);
  if(ROW_SHOTS)await page.screenshot({path:`${ROW_SHOTS}/forget-row-phone-${width}.png`});
  await page.screenshot({path:info.outputPath(`forget-row-phone-${width}.png`)});
  // 가족 줄 ⋯: [할 일로][가족 노트에](업무 노트 없음) · 나머지. [무시]는 줄 버튼(가족 상태 dismissed).
  await openRowMenuOn(line(page,`f:${famId}`),'.nbx-more');
  const menu=page.locator('#forgetRowMenu');
  await expect(menu).toBeVisible();
  expect(await menuTexts(menu)).toEqual(['할 일로','보낼 곳…']);
  await menu.getByRole('button',{name:'보낼 곳…',exact:true}).tap();
  await expect(page.locator('#forgetSendSheet [data-nbx-send]')).toHaveText(['가족 노트에','일정으로','다른 노트에']);
  await page.keyboard.press('Escape');await expect(page.locator('#forgetSendSheet')).toBeHidden();
  await openRowMenuOn(line(page,`f:${famId}`),'.nbx-more');
  if(ROW_SHOTS&&width===412)await page.screenshot({path:`${ROW_SHOTS}/forget-row-phone-menu-412.png`});
  await page.keyboard.press('Escape');await expect(menu).toBeHidden();
  await line(page,`f:${famId}`).locator('[data-nbx-act="dismissed"]').tap();
  await expect.poll(()=>famPatches.length).toBe(1);expect(famPatches[0]).toMatchObject({status:'dismissed'});
  // 텔레그램 줄 [참고함](줄 버튼): 상태 dismissed + 결과 기록 noted. ⋯ 안에는 [참고함]·[무시]가 없다.
  await openRowMenuOn(line(page,`c:${cid(1)}`),'.nbx-more');
  expect(await menuTexts(menu)).toEqual(['할 일로','보낼 곳…']);
  await page.keyboard.press('Escape');await expect(menu).toBeHidden();
  await line(page,`c:${cid(1)}`).locator('[data-nbx-act="noted"]').tap();
  await expect.poll(()=>patches.length).toBe(1);expect(patches[0]).toMatchObject({id:cid(1),body:{status:'dismissed'}});
  await expect.poll(()=>feedback.length).toBe(1);expect(feedback[0]).toMatchObject({outcome:'noted'});
  // 업데이트 줄 ⋯(정리함 메뉴, 같은 표): [할 일로][보낼 곳…] · 가는 줄 · 나머지. [참고함]·[보류로](=[무시])는 없다. [무시]는 줄 버튼 = 보류.
  await openRowMenuOn(line(page,`u:${uid(1)}`),'.nbx-more');
  const umenu=page.locator('#basketRowMenu');
  await expect(umenu).toBeVisible();
  expect(await menuTexts(umenu)).toEqual(['할 일로','보낼 곳…','—','복사','수정','연결하기','업무일지에 남기기','삭제']);
  await page.keyboard.press('Escape');await expect(umenu).toBeHidden();
  await line(page,`u:${uid(1)}`).locator('[data-nbx-act="dismissed"]').tap();
  await expect.poll(()=>notePatches.length).toBe(1);expect(notePatches[0].body.archived_at).toBeTruthy();
  await ctx.close();
});

// S61-11 FORGET-요청방향 2단계(명진 11/13 05:19): 내가 남에게 부탁한 일(소식 종류 promise)은 처리 전 할 일·숫자에서 빠지고
// 맨 아래 '상대 약속' 줄(꼬리표 '상대 약속 · 텔레그램/통화')에 [원장으로][받음][무시]로 보인다. 화면 사진(SHOT_DIR=docs/design/screens/s61-11로 돌릴 때만): docs/design/screens/s61-11/.
for(const width of [412,1280])test(`상대 약속 줄: 소식에서 온 상대 약속이 맨 아래, 세지 않음, [받음]은 소식 처리함·되돌리기 ${width}`,async({page})=>{
  const pk=(kind,reason)=>({kind,reason,picked_at:'2026-10-06T01:00:00Z'});
  const news=[newsRow(2,{org_name:'가상지부',line:'회의 자료 회신하기',app_journal_memorable_picks:{kind:'task',reason:'할 일 · 회신 요청'}}),
    newsRow(4,{org_name:'가상지부',line:'명단 자료 보내기로 함',app_journal_memorable_picks:pk('promise','상대 약속 · 명단 요청')}),
    newsRow(6,{source:'call',org_name:'가상분회',line:'현황표 다시 보내 주기로 함',app_journal_memorable_picks:pk('promise','상대 약속 · 현황표 요청')})];
  const {newsPatches}=await fixture(page,{width,news});
  const rows=list(page).locator('[data-nbx-row]');
  await expect(list(page).locator('[data-forget-promise-news]')).toHaveCount(2);
  await expect(list(page).locator('[data-forget-src="news"]')).toHaveCount(1);
  // 맨 아래 두 줄이 상대 약속(시각 없음), 꼬리표에 출처.
  await expect(list(page).locator('[data-forget-src="telegram"]').first()).toBeVisible();
  await expect.poll(()=>list(page).locator('[data-nbx-kind="work"] [data-nbx-row]').evaluateAll(rs=>rs.slice(-2).map(r=>r.dataset.forgetSrc))).toEqual(['promise','promise']);
  await expect(list(page).locator(`[data-nbx-row="n:${nid(4)}"] .nbx-src`)).toHaveText('상대 약속 · 텔레그램');
  await expect(list(page).locator(`[data-nbx-row="n:${nid(6)}"] .nbx-src`)).toHaveText('상대 약속 · 통화');
  await expect(list(page).locator(`[data-nbx-row="n:${nid(4)}"] .nbx-why`)).toHaveText('상대 약속 · 명단 요청');
  await expect(list(page).locator(`[data-nbx-row="n:${nid(4)}"] [data-nbx-act]`)).toHaveText(['원장으로','받음','무시']);
  expect(await noWide(page)).toBe(true);
  if(process.env.SHOT_DIR)await page.screenshot({path:`${process.env.SHOT_DIR}/${width}-promise.png`});
  await list(page).locator(`[data-nbx-row="n:${nid(4)}"] [data-nbx-act="done"]`).click();
  await expect.poll(()=>newsPatches.length).toBe(1);
  expect(newsPatches[0]).toMatchObject({id:nid(4),body:{status:'kept'}});
  await expect(list(page).locator('[data-forget-promise-news]')).toHaveCount(1);
});
// S70-20 FORGET-이미한일빼기(명진 11/25 "텔레그램에서 내가 답변을 했다거나 하면 제안 없애든지"): 서버가 내가 이미 답한 텔레그램 요청을
// '이미 함(저절로)'으로 옮긴 줄(auto_done='replied', 처리한 때 = 옮긴 때)은 처리 전 목록에 없다. S71-58: '이미 함' 보기·[되돌리기] 꼬리표는 없앴다.
test('390: 내가 답장한 텔레그램 요청은 처리 전에 없다',async({page})=>{
  const at='2026-10-06T07:00:00Z';
  const h=await fixture(page,{cands:[cand(1),cand(2,{summary:'가짜 답한 요청',status:'done',decided_at:at,auto_done:'replied',auto_done_at:at}),
    cand(4,{summary:'가짜 다시 누른 요청',status:'done',decided_at:'2026-10-06T08:00:00Z',auto_done:'replied',auto_done_at:at}),cand(3,{source_kind:'basket',summary:'지어낸 챙길 것'})]});
  await expect(line(page,`c:${cid(1)}`)).toBeVisible();
  await expect(line(page,`c:${cid(2)}`)).toHaveCount(0);
  await expect(line(page,`c:${cid(4)}`)).toHaveCount(0);
  expect(h.patches).toEqual([]);
  expect(await noWide(page)).toBe(true);
});

// S70-20b FORGET-기본이미함(명진 11/25 12:39 "모두 추천대로"): 업무 제안은 오늘 것은 한 줄씩, 어제 것은 '어제 들어온 요청 n개' 한 줄 묶음(펼치면 같은 줄),
// ★(마감·직접 부름)는 맨 위. 하루 지나 서버가 옮긴 줄(auto_done='expired')은 목록에 없다(S71-58: 이미 함 보기 없음). 가족 줄은 그대로.
// 시계는 2026-10-06 10:00 KST(openHome) — 어제 = 10/5(서울).
for(const width of [390,1280])test(`${width}: 어제 업무 제안은 한 줄 묶음, ★는 맨 위, 저절로 옮긴 줄은 없음`,async({page})=>{
  const at='2026-10-06T15:13:00Z';
  const h=await fixture(page,{width,cands:[
    cand(1),                                                                                     // 오늘 줄
    cand(2,{summary:'가짜 어제 요청 하나',created_at:'2026-10-05T02:00:00Z'}),                      // 어제 → 묶음
    cand(3,{source_kind:'basket',summary:'지어낸 어제 챙길 것',created_at:'2026-10-04T16:00:00Z'}),   // 어제 01:00 서울 → 묶음
    cand(4,{summary:'가짜 마감 요청',due:'2026-10-09',created_at:'2026-10-05T01:00:00Z'}),           // ★(마감)
    cand(6,{summary:'가짜 직접 부른 요청',ask_direct:true,created_at:'2026-10-05T00:30:00Z'}),        // ★(직접 부름)
    cand(7,{source_kind:'basket',summary:'지어낸 지난 챙길 것',status:'done',decided_at:at,auto_done:'expired',auto_done_at:at,created_at:'2026-10-03T01:00:00Z'})]});
  const rows=list(page).locator('[data-nbx-row]');
  // ★ 둘이 맨 위(★ 사이는 새 것이 위), 줄 글자는 그대로(★는 글자 앞 그림).
  await expect(rows.nth(0)).toHaveAttribute('data-nbx-row',`c:${cid(4)}`);
  await expect(rows.nth(1)).toHaveAttribute('data-nbx-row',`c:${cid(6)}`);
  await expect(rows.nth(0)).toHaveAttribute('data-nbx-star','');
  await expect(rows.nth(0).locator('.nbx-body')).toHaveText('가짜 마감 요청');
  await expect(line(page,`c:${cid(1)}`)).toBeVisible();
  await expect(line(page,`c:${cid(1)}`)).not.toHaveAttribute('data-nbx-star','');
  // 어제 줄 둘은 접힌 한 줄 묶음 — 펼치면 같은 줄·같은 버튼.
  const bundle=list(page).locator('[data-nbx-group="yesterday"]');
  await expect(bundle.locator('summary')).toContainText('어제 들어온 요청 2개');
  await expect(line(page,`c:${cid(2)}`)).toBeHidden();
  await bundle.locator('summary').click();
  await expect(line(page,`c:${cid(2)}`)).toBeVisible();
  await expect(line(page,`c:${cid(3)}`).locator('.nbx-acts [data-nbx-act="done"]')).toBeVisible();
  // 가족 줄은 묶지 않고 그대로.
  await expect(list(page).locator('[data-forget-src="family"]')).toHaveCount(1);
  await expect(bundle.locator('[data-forget-src="family"]')).toHaveCount(0);
  expect(await noWide(page)).toBe(true);
  // 하루 지나 저절로 옮긴 줄은 목록에 없다.
  await expect(line(page,`c:${cid(7)}`)).toHaveCount(0);
  expect(h.patches).toEqual([]);
});

// FORGET-줄단추정리(2026-11-29 사용자 결정 20:27, 폴드 접힘 시안을 보고 "나는 밖에 이미함 참고함 무시 세개가 나와있고 ... 안에 할일로 업무노트에 가족노트에 세개 있으면"):
// 모든 폭 같은 규칙 — 줄에 [이미 함][참고함][무시] ⋯(늘 보임), ⋯ 안에 [참고함]·[무시] 없음, 작은 줄은 한 줄·넘침 없음.
// MU2-2 FORGET-보낼곳(2026-12-08 사용자 결정): ⋯ 맨 위 [할 일로] 다음 [보낼 곳…] — 노트 갈래([업무 노트에][가족 노트에])는 그 하위 창 안.
const ROW_ACTS=['done','noted','dismissed'];
const rowActs=row=>row.locator('.nbx-acts').evaluate(g=>[...g.children].filter(b=>b.getClientRects().length&&getComputedStyle(b).visibility!=='hidden'&&Number(getComputedStyle(b).opacity)>0).map(b=>b.dataset.nbxAct||(b.classList.contains('nbx-more')?'more':b.className)));
for(const width of [344,412,1280])test(`FORGET-줄단추정리 ${width}px: 줄 [이미 함][참고함][무시][⋯] · ⋯ [할 일로][보낼 곳…] · 하위 창 노트 갈래 · ⋯ 안 [참고함][무시] 없음 · 한 줄`,async({page})=>{
  await fixture(page,{width,features:['telegram','family']});
  const keys=[`c:${cid(1)}`,`c:${cid(3)}`,`f:${famId}`,`u:${uid(1)}`];
  for(const k of keys)await expect(line(page,k)).toBeVisible();
  for(const k of keys){
    expect(await rowActs(line(page,k)),k).toEqual(k.startsWith('u:')||width<=760?[...ROW_ACTS,'more']:ROW_ACTS); // PCM2: 넓은 화면은 줄 ⋯ 없음(업데이트 줄은 제 ⋯)
    await expect(line(page,k).locator('[data-nbx-act="dismissed"]')).toHaveText('무시');
    // 작은 줄은 한 줄(단추·⋯ 세로 범위가 겹침), 오른쪽 끝이 화면 안, 단추는 줄지 않음(글자 그대로), 누르는 범위 44px.
    const g=await line(page,k).locator('.nbx-row2').evaluate(r=>{const kids=[...r.querySelectorAll('.nbx-acts > *')].filter(b=>b.getClientRects().length).map(b=>b.getBoundingClientRect());const meta=r.firstElementChild.getBoundingClientRect();
      return {one:Math.max(...kids.map(b=>b.top))<Math.min(...kids.map(b=>b.bottom))&&meta.top<Math.min(...kids.map(b=>b.bottom)),right:Math.max(...kids.map(b=>b.right)),fits:[...r.querySelectorAll('.nbx-act')].every(b=>{const t=document.createRange();t.selectNodeContents(b);return t.getBoundingClientRect().width<=b.getBoundingClientRect().width+0.5;}),
        touch:[...r.querySelectorAll('.nbx-act')].every(b=>parseFloat(getComputedStyle(b,'::after').height)>=44)};});
    expect(g.one,k).toBe(true);expect(g.right,k).toBeLessThanOrEqual(width);expect(g.fits,`fits ${k}`).toBe(true);expect(g.touch,`touch ${k}`).toBe(true);
  }
  expect(await noWide(page)).toBe(true);
  // MU2-2 FORGET-보낼곳: AI 제안·텔레그램 줄 ⋯ = [할 일로][보낼 곳…](챙길 것 줄만 가는 줄 뒤 [내 일 아님]), [참고함]·[무시]·[이미 함] 없음.
  // [보낼 곳…] 하위 창 = 그 줄의 노트 갈래 · [일정으로] · [다른 노트에].
  const menu=page.locator('#forgetRowMenu'),sheet=page.locator('#forgetSendSheet');
  const items=async()=>menu.locator('button, hr').evaluateAll(xs=>xs.map(x=>x.tagName==='HR'?'—':x.textContent.trim()));
  const sendOf=async row=>{await openRowMenuOn(line(page,row),'.nbx-more');await menu.getByRole('button',{name:'보낼 곳…',exact:true}).click();await expect(sheet).toBeVisible();
    const t=await sheet.locator('[data-nbx-send]').allTextContents();await page.keyboard.press('Escape');await expect(sheet).toBeHidden();return t;};
  await openRowMenuOn(line(page,`c:${cid(1)}`),'.nbx-more');await expect(menu).toBeVisible();
  expect(await items()).toEqual(['할 일로','보낼 곳…']);
  await page.keyboard.press('Escape');await expect(menu).toBeHidden();
  expect(await sendOf(`c:${cid(1)}`)).toEqual(['업무 노트에','가족 노트에','일정으로','다른 노트에']);
  await openRowMenuOn(line(page,`c:${cid(3)}`),'.nbx-more');await expect(menu).toBeVisible();
  expect(await items()).toEqual(['할 일로','보낼 곳…','—','내 일 아님']);
  await page.keyboard.press('Escape');await expect(menu).toBeHidden();
  // 가족 줄: 업무 노트로 보내지 않으므로 하위 창에 [업무 노트에] 없음(FORGET-업무노트).
  await openRowMenuOn(line(page,`f:${famId}`),'.nbx-more');await expect(menu).toBeVisible();
  expect(await items()).toEqual(['할 일로','보낼 곳…']);
  await page.keyboard.press('Escape');await expect(menu).toBeHidden();
  expect(await sendOf(`f:${famId}`)).toEqual(['가족 노트에','일정으로','다른 노트에']);
  // 업데이트 줄 ⋯(basket.js 메뉴, 같은 표): [할 일로][보낼 곳…] · 가는 줄 · 나머지, [참고함]·[보류로](=[무시]) 없음.
  const umenu=page.locator('#basketRowMenu');
  await openRowMenuOn(line(page,`u:${uid(1)}`),'.nbx-more');await expect(umenu).toBeVisible();
  const u=await umenu.locator('button, hr').evaluateAll(xs=>xs.map(x=>x.tagName==='HR'?'—':x.textContent.trim()));
  expect(u.slice(0,3)).toEqual(['할 일로','보낼 곳…','—']);
  expect(u.filter(x=>x!=='—').length).toBeLessThanOrEqual(8); // MN1
  expect(u).not.toContain('참고함');expect(u).not.toContain('보류로');expect(u).not.toContain('무시');expect(u).not.toContain('이미 함');
  expect(u.filter(x=>x==='할 일로')).toHaveLength(1);
});
test('FORGET-줄단추정리 412: 가족 기능이 없으면 [보낼 곳…] 하위 창 노트 갈래는 [업무 노트에]만',async({page})=>{
  // 메뉴 항목만 보는 시험 — 마우스 창(좁은 창 우클릭, C11)으로 연다. 손가락 흉내로 ⋯를 누르면 CI에서 180번 중 1번 메뉴가 안 열렸다(원인 미확정, PR #3918 남은 위험).
  await fixture(page,{width:412,features:['telegram'],touch:false});
  await openRowMenuOn(line(page,`c:${cid(1)}`),'.nbx-more');
  const menu=page.locator('#forgetRowMenu');await expect(menu).toBeVisible();
  expect(await menu.locator('button, hr').evaluateAll(xs=>xs.map(x=>x.tagName==='HR'?'—':x.textContent.trim()))).toEqual(['할 일로','보낼 곳…']);
  await menu.getByRole('button',{name:'보낼 곳…',exact:true}).click();
  await expect(page.locator('#forgetSendSheet [data-nbx-send]')).toHaveText(['업무 노트에','일정으로','다른 노트에']);
});

// UI-바로반영(요청 이슈 3885): 후보 줄 [이미 함]·[무시]는 서버(2초 늦음)를 기다리지 않고 바로 빠지고, [되돌리기]도 바로 — 서버에는 차례대로(되돌리기는 앞 쓰기 뒤).
test('바로 반영 412: 후보 줄 [무시]는 곧바로 빠지고 [되돌리기]도 곧바로, 서버에는 차례대로',async({page})=>{
  test.setTimeout(90000);
  const fx=await fixture(page,{width:412});
  const slow=[];
  await page.route(u=>u.origin===SB&&u.pathname==='/rest/v1/app_todo_candidates',async r=>{
    if(r.request().method()!=='PATCH')return r.fallback();
    slow.push(r.request().postDataJSON().status);
    await new Promise(res=>setTimeout(res,2000));
    return r.fallback();
  });
  const row=line(page,`c:${cid(3)}`);
  await expect(row).toBeVisible();
  await pressRowAct(page,row,'dismissed');
  await expect(row).toHaveCount(0,{timeout:500}); // 서버(2초)보다 먼저
  expect(fx.patches).toEqual([]);
  await page.locator('[data-undo-action]').click(); // 첫 쓰기가 도는 사이 되돌리기
  await expect(line(page,`c:${cid(3)}`)).toBeVisible({timeout:500});
  await expect.poll(()=>fx.patches.length,{timeout:8000}).toBe(2);
  expect(fx.patches.map(p=>p.body.status)).toEqual(['dismissed','open']);
  await expect(line(page,`c:${cid(3)}`)).toBeVisible();
});
