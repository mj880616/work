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
async function fixture(page,{failReopen=false,width=390,features=['telegram','family'],lockFeatures=null,famDelay=0,news=[],cands=[cand(1),cand(3,{source_kind:'basket',summary:'지어낸 챙길 것'}),cand(5,{status:'tasked',decided_at:'2026-10-06T06:00:00Z'})]}={}){
  await page.setViewportSize({width,height:900});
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
    await page.route(u=>u.origin===SB&&u.pathname==='/rest/v1/app_family_notes',async r=>{
      if(famDelay)await new Promise(done=>setTimeout(done,famDelay)); // 가족 줄이 늦게 오는 서버 흉내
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

for(const width of [390,884,1280])test(`${width}px: 칸 나눔 없이 한 목록(새 것이 위), 같은 줄·같은 버튼(참고함 포함, 조직·사업 없음), 출처 꼬리표`,async({page},info)=>{
  await fixture(page,{width});
  await expect(list(page).locator('[data-nbx-row]')).toHaveCount(4);
  // 새 것이 위: 업데이트(04:00) → 챙길 것(03:00) → 가족(02:30) → 텔레그램(01:00).
  expect(await list(page).locator('[data-nbx-row]').evaluateAll(ls=>ls.map(l=>l.dataset.nbxRow))).toEqual([`u:${uid(1)}`,`c:${cid(3)}`,`f:${famId}`,`c:${cid(1)}`]);
  await expect(list(page).locator('.nbx-src')).toHaveText(['AI 제안','가족','텔레그램']);
  await expect(line(page,`c:${cid(1)}`).locator('.nbx-meta')).toHaveText('텔레그램가상 지부방 · 10/6›');
  await expect(line(page,`c:${cid(3)}`).locator('.nbx-meta')).toHaveText('AI 제안잊지 말기에서 · 10/6›');
  // FORGET-줄단추정리: 줄마다 같은 버튼 [이미 함][참고함][무시] + ⋯ 하나, 모든 폭에서 늘 보인다. [할 일로]·노트 갈래·[일정으로]는 ⋯ 안(아래 시험).
  for(const r of [`c:${cid(1)}`,`f:${famId}`,`c:${cid(3)}`,`u:${uid(1)}`]){
    await expect(line(page,r).locator('.nbx-acts > button')).toHaveText(['이미 함','참고함','무시','⋯']);
    await expect(line(page,r).locator('.nbx-acts > button:visible')).toHaveText(['이미 함','참고함','무시','⋯']);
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

// SEC-기능PIN잠금 ②: 통화·텔레그램을 잠갔으면 그 소식 줄·텔레그램 요청 줄은 그리지 않고 맨 아래 '잠김' 한 줄(몇 줄인지만). 다른 줄은 그대로.
test('통화·텔레그램을 잠그면 소식·텔레그램 요청 줄 대신 잠김 한 줄, 챙길 것 줄은 그대로',async({page})=>{
  const news=[newsRow(2,{org_name:'가상 지부'}),newsRow(4,{source:'call',line:'가상 통화 소식'})];
  await fixture(page,{news,features:['telegram','calls','family'],lockFeatures:['calls','telegram']});
  await expect(list(page).locator('[data-forget-locked]')).toBeVisible();
  await expect(list(page).locator('[data-forget-src="news"]')).toHaveCount(0);
  await expect(list(page).locator('[data-forget-src="telegram"]')).toHaveCount(0);
  await expect(list(page)).not.toContainText('가상 통화 소식');
  await expect(list(page).locator('[data-forget-locked]')).toHaveText(/^통화·텔레그램 \d+줄 · 잠김 풀기$/);
  await expect(list(page).locator('[data-forget-src="todo"]').first()).toBeVisible();
});

// LOCK-가족기억줄(명진 12/3 "가족 통화 텔레그램은 잠김 없이 보여짐 / 잠겨야함"): 통화·텔레그램에서 뽑힌 가족 줄도 잠겨 있으면 내용 없이 같은 잠김 한 줄에만 센다. 풀면 보인다.
test('통화·텔레그램을 잠그면 가족 줄(출처 텔레그램)도 안 그리고 잠김 줄에 센다, 풀면 보임',async({page})=>{
  await fixture(page,{width:412,features:['telegram','calls','family'],lockFeatures:['calls','telegram']});
  const locked=list(page).locator('[data-forget-locked]');
  await expect(list(page).locator('[data-forget-src="family"]')).toHaveCount(0);
  await expect(list(page)).not.toContainText('지어낸 약속 한 줄');
  await expect(locked).toHaveText('통화·텔레그램 2줄 · 잠김 풀기'); // 텔레그램 요청 1 + 가족 1
  await locked.locator('button.lk-open').click();
  const here=page.locator('dialog.lk-here');
  for(const d of '1234')await here.locator(`[data-lk-key="${d}"]`).click();
  await expect(locked).toHaveCount(0);
  await expect(list(page).locator('[data-forget-src="family"]')).toHaveCount(1);
  await expect(list(page)).toContainText('지어낸 약속 한 줄');
});

// LOCK-전용노트(#3480 검증 판정 남은 문제 1): 잠김 줄의 수는 후보·가족 줄·소식이 모두 도착한 뒤 한 번에 그린다 — 가족 줄이 늦게 와도 '1줄'을 먼저 그렸다가 '2줄'로 바꾸지 않는다.
for(const delay of [900])test(`잠김 줄 수는 늦게 오는 자료를 기다려 한 번에: 중간 숫자가 한 번도 보이지 않는다 (가족 줄 ${delay}ms 늦음)`,async({page})=>{
  await page.addInitScript(()=>{
    window.__lockTexts=[];
    const note=()=>{const el=document.querySelector('[data-forget-locked]');if(el){const t=el.textContent.replace(/\s+/g,' ').trim();if(window.__lockTexts[window.__lockTexts.length-1]!==t)window.__lockTexts.push(t);}};
    new MutationObserver(note).observe(document,{subtree:true,childList:true,characterData:true});
  });
  await fixture(page,{width:412,famDelay:delay,features:['telegram','calls','family'],lockFeatures:['calls','telegram']});
  await expect(list(page).locator('[data-forget-locked]')).toHaveText('통화·텔레그램 2줄 · 잠김 풀기');
  const seen=await page.evaluate(()=>window.__lockTexts);
  expect(seen).toEqual(['통화·텔레그램 2줄 · 잠김 풀기']);
});

// S71-19(명진 11/26 17:14 "통화 텔레그램 2줄 / 이게 구분감이 없어 위에거랑"): 잠김 줄은 바로 위 업데이트 줄의 일부가 아니라 따로 잠근 묶음 —
// 위와 사이 얇은 선(목록 줄 구분선과 같은 선) + 맨 앞 작은 통화·텔레그램 아이콘 두 개. 업데이트 줄의 단추 줄과 같은 줄이 아니라 그 아래.
const SHOTS19=process.env.KPTU_SHOTS?'docs/design/screens/s71-19/':'';
test('390: 잠김 줄은 위 업데이트 줄과 선으로 나뉘고 맨 앞 작은 통화·텔레그램 아이콘, 업데이트 단추 줄 아래 따로',async({page})=>{
  const news=[newsRow(2,{org_name:'가상 지부'}),newsRow(4,{source:'call',line:'가상 통화 소식'})];
  // 사진과 같은 자리: 잠긴 텔레그램 요청·소식을 뺀 뒤 바로 위가 업데이트 줄(가족 없음, 챙길 것 없음).
  await fixture(page,{width:390,news,features:['telegram','calls'],lockFeatures:['calls','telegram'],cands:[cand(1)]});
  const locked=list(page).locator('[data-forget-locked]');
  await expect(locked).toHaveText(/^통화·텔레그램 \d+줄 · 잠김 풀기$/);
  await expect(locked.locator('.locked-line-ic svg')).toHaveCount(2);
  await expect(list(page).locator('[data-nbx-row]').last()).toHaveAttribute('data-forget-src','update');
  const got=await locked.evaluate(el=>{
    const prev=el.previousElementSibling,cs=getComputedStyle(el),probe=document.createElement('i');
    probe.style.color='var(--ds-line)';el.parentElement.append(probe);const lineColor=getComputedStyle(probe).color;probe.remove();
    const acts=[...prev.querySelectorAll('.nbx-acts button')].filter(b=>b.getClientRects().length).map(b=>b.getBoundingClientRect());
    const me=el.getBoundingClientRect(),ic=el.querySelector('.locked-line-ic').getBoundingClientRect();
    return {prevRow:prev.matches('[data-nbx-row]'),prevSrc:prev.dataset.forgetSrc||'',line:cs.borderTopStyle,width:parseFloat(cs.borderTopWidth),color:cs.borderTopColor,lineColor,
      actsBottom:Math.max(...acts.map(b=>b.bottom)),top:me.top,icW:ic.width,icH:ic.height};
  });
  expect(got.prevRow,'바로 위는 목록 줄').toBe(true);
  expect(got.prevSrc,'바로 위는 업데이트 줄(사진과 같은 자리)').toBe('update');
  expect(got.line,'위와 사이 선').toBe('solid');expect(got.width).toBeGreaterThan(0);
  expect(got.color,'목록 줄 구분선(.nbx-item)과 같은 선 색').toBe(got.lineColor);
  expect(got.top,'업데이트 단추 줄과 같은 줄이 아니라 그 아래').toBeGreaterThanOrEqual(got.actsBottom);
  expect(got.icH,'아이콘은 작게(글자보다 작음)').toBeLessThanOrEqual(14);expect(got.icW).toBeLessThanOrEqual(30);
  expect(await noWide(page)).toBe(true);
  if(SHOTS19){await locked.scrollIntoViewIfNeeded();await page.screenshot({path:`${SHOTS19}forget-locked-390.png`});}
});

// S67-25 그 자리 풀기(명진 11/20 "풀 수 있는 방법도 여기에 줘야지"): '잠김' 줄 끝 [풀기] → 화면을 떠나지 않고 작은 PIN 창(잠금 화면과 같은 숫자 판)
// → 틀리면 남은 횟수(서버 값) → 맞으면 창이 닫히고 같은 자리에 숨긴 줄들이 보인다. 풀기 전에는 소식 글자가 화면에 없다.
const SHOTS25=process.env.KPTU_SHOTS?'docs/design/screens/s67-25/':'';
test('412: 잊지 말기 잠김 줄 [풀기] → 그 자리 PIN → 틀리면 남은 횟수 → 맞으면 같은 화면에 줄들이 보임',async({page})=>{
  const news=[newsRow(2,{org_name:'가상 지부'}),newsRow(4,{source:'call',line:'가상 통화 소식'})];
  const {lockChecks}=await fixture(page,{width:412,news,features:['telegram','calls','family'],lockFeatures:['calls','telegram']});
  const locked=list(page).locator('[data-forget-locked]');
  await expect(locked).toHaveText(/^통화·텔레그램 \d+줄 · 잠김 풀기$/);
  await expect(list(page)).not.toContainText('가상 통화 소식');
  if(SHOTS25)await page.screenshot({path:`${SHOTS25}forget-locked-412.png`});
  await locked.locator('button.lk-open').click();
  const here=page.locator('dialog.lk-here');
  await expect(here.locator('.lk-title')).toHaveText('통화·텔레그램 잠김');
  await expect(page.locator('#lockView')).toBeHidden();
  expect(await page.evaluate(()=>window.KPTURouter.current)).toBe('basket');
  // 작은 창은 폰 화면 안(하단바에 가리지 않게 가운데), 숫자 칸은 잠금 화면과 같은 부품.
  const box=await here.boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(0);expect(box.x+box.width).toBeLessThanOrEqual(412);expect(box.y+box.height).toBeLessThanOrEqual(900);
  await expect(here.locator('[data-lk-key]')).toHaveCount(10);
  if(SHOTS25)await page.screenshot({path:`${SHOTS25}forget-pad-412.png`});
  for(const d of '0000')await here.locator(`[data-lk-key="${d}"]`).click();
  await expect(here.locator('[data-lk-msg]')).toHaveText('PIN이 맞지 않아요 · 4번 남았어요');
  await expect(list(page)).not.toContainText('가상 통화 소식');
  if(SHOTS25)await page.screenshot({path:`${SHOTS25}forget-wrong-412.png`});
  for(const d of '1234')await here.locator(`[data-lk-key="${d}"]`).click();
  await expect(here).toHaveCount(0);
  await expect(locked).toHaveCount(0);
  await expect(list(page).locator('[data-forget-src="news"]')).toHaveCount(2);
  await expect(list(page)).toContainText('가상 통화 소식');
  expect(await page.evaluate(()=>window.KPTURouter.current)).toBe('basket');
  expect(lockChecks.length).toBe(2);
  if(SHOTS25)await page.screenshot({path:`${SHOTS25}forget-open-412.png`});
});

test('412: 그 자리 PIN 창은 [취소]·뒤로가기로 창만 닫히고 그대로 잠김',async({page})=>{
  const news=[newsRow(4,{source:'call',line:'가상 통화 소식'})];
  const {lockChecks}=await fixture(page,{width:412,news,features:['telegram','calls','family'],lockFeatures:['calls','telegram']});
  const locked=list(page).locator('[data-forget-locked]');
  await locked.click();
  const here=page.locator('dialog.lk-here');
  await expect(here.locator('.lk-title')).toHaveText('통화·텔레그램 잠김');
  await here.locator('[data-lk-cancel]').click();
  await expect(here).toHaveCount(0);
  await expect(locked).toBeVisible();
  await locked.locator('button.lk-open').click();
  await expect(here).toBeVisible();
  await page.goBack();
  await expect(here).toHaveCount(0);
  await expect(locked).toBeVisible();
  expect(await page.evaluate(()=>window.KPTURouter.current)).toBe('basket');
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
  for(const n of [2,4])await expect(line(page,`n:${nid(n)}`).locator('.nbx-acts > button')).toHaveText(['이미 함','참고함','무시','⋯']);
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
  // FORGET-줄단추정리: 고른 [일정으로]는 ⋯ 안이라 메뉴에서 굵게(줄 ⋯에 그 이름 표시).
  await expect(line(page,`n:${nid(4)}`).locator('[data-nbx-hint]')).toHaveCount(0);
  await expect(line(page,`n:${nid(4)}`).locator('.nbx-more')).toHaveAttribute('data-nbx-menu-hint','event');
  await expect(line(page,`n:${nid(4)}`).locator('.nbx-acts > button')).toHaveText(['이미 함','참고함','무시','⋯']);
  await line(page,`n:${nid(4)}`).locator('.nbx-more').click();
  await expect(page.locator('#forgetRowMenu .nbx-hint')).toHaveText('일정으로');
  const w=await page.locator('#forgetRowMenu .nbx-hint').evaluate(b=>Number(getComputedStyle(b).fontWeight));
  await page.keyboard.press('Escape');
  expect(w).toBeGreaterThan(400);expect(w).toBeLessThanOrEqual(500);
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
// ⋯ 맨 위 [할 일로][업무 노트에][가족 노트에] · 가는 줄 · 나머지. 우클릭은 그 줄 ⋯ 메뉴. 사진: FORGET_ROW_SHOTS 폴더가 있으면 남긴다.
const ROW_SHOTS=process.env.FORGET_ROW_SHOTS||'';
const opacity=l=>l.evaluate(e=>Number(getComputedStyle(e).opacity));
const menuTexts=m=>m.locator('button, hr').evaluateAll(xs=>xs.map(x=>x.tagName==='HR'?'—':x.textContent.trim()));
test('PC 1280: 줄 버튼은 마우스를 올리지 않아도 보이고, 우클릭은 그 줄 ⋯ 메뉴(맨 위 [할 일로] 노트 갈래) — [무시]는 줄 버튼·되돌리기',async({page},info)=>{
  const {patches}=await fixture(page,{width:1280});
  const a=line(page,`c:${cid(3)}`),b=line(page,`c:${cid(1)}`);
  await page.mouse.move(2,2);
  for(const r of [a,b]){expect(await opacity(r.locator('.nbx-acts'))).toBe(1);await expect(r.locator('.nbx-acts > button:visible')).toHaveText(['이미 함','참고함','무시','⋯']);}
  if(ROW_SHOTS)await page.screenshot({path:`${ROW_SHOTS}/forget-row-pc-1280.png`});
  await page.screenshot({path:info.outputPath('forget-row-pc-1280.png')});
  // 우클릭(줄 내용 위) = 그 줄 ⋯ 메뉴. 챙길 것 줄은 맨 아래 [내 일 아님].
  await a.locator('.nbx-meta').click({button:'right'});
  const menu=page.locator('#forgetRowMenu');
  await expect(menu).toBeVisible();
  expect(await menuTexts(menu)).toEqual(['할 일로','업무 노트에','가족 노트에','—','일정으로','다른 노트에','내 일 아님']);
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  // [무시]는 줄 버튼(무시로 빼고 되돌리기).
  await b.locator('[data-nbx-act="dismissed"]').click();
  await expect(b).toHaveCount(0);
  expect(patches[0]).toMatchObject({id:cid(1),from:'open',body:{status:'dismissed'}});
  await page.locator('[data-undo-action]').click();
  await expect(line(page,`c:${cid(1)}`)).toBeVisible();
});

// 폴드 접힘(344)·폰 412·폴드 펼침 884(터치): 같은 규칙, 줄 버튼은 한 줄·넘침 없음, 출처·날짜 글이 먼저 줄어든다. 동작은 기존 길 그대로.
for(const width of [344,412,884])test(`폰 ${width}(터치): 줄에는 [이미 함][참고함][무시] ⋯, ⋯ 맨 위 [할 일로] 노트 갈래, 각 동작은 기존 길`,async({browser},info)=>{
  const ctx=await browser.newContext({hasTouch:true,isMobile:width<761,viewport:{width,height:900}});
  const page=await ctx.newPage();
  const {patches,feedback,famPatches,notePatches}=await fixture(page,{width});
  for(const r of [`c:${cid(1)}`,`c:${cid(3)}`,`f:${famId}`,`u:${uid(1)}`])await expect(line(page,r).locator('.nbx-acts > button:visible')).toHaveText(['이미 함','참고함','무시','⋯']);
  // 출처·날짜 글은 줄마다 조금은 남는다(단추가 다 밀어내지 않음 — 0이 아니라 글자 몇 자 + …). 리눅스 CI 글꼴은 로컬보다 넓어 344에서 약 30px.
  for(const w of await list(page).locator('[data-nbx-row] .nbx-row2 > .nbx-meta').evaluateAll(ms=>ms.map(m=>m.getBoundingClientRect().width)))expect(w).toBeGreaterThanOrEqual(24);
  // 줄 버튼은 내용 아래 작은 줄 한 줄(출처 꼬리표와 같은 줄, 아래로 떨어지지 않음).
  for(const r of await list(page).locator('[data-nbx-row] .nbx-row2').evaluateAll(rs=>rs.map(r=>{const m=r.querySelector('.nbx-meta'),a=r.querySelector('.nbx-acts');return Math.abs(m.getBoundingClientRect().top-a.getBoundingClientRect().top)<m.getBoundingClientRect().height+4&&a.getBoundingClientRect().top<m.getBoundingClientRect().bottom;})))expect(r).toBe(true);
  for(const r of await list(page).locator('[data-nbx-row] .nbx-acts').evaluateAll(oneLine)){expect(r.one).toBe(true);expect(r.right).toBeLessThanOrEqual(width);}
  expect(await noWide(page)).toBe(true);
  if(ROW_SHOTS)await page.screenshot({path:`${ROW_SHOTS}/forget-row-phone-${width}.png`});
  await page.screenshot({path:info.outputPath(`forget-row-phone-${width}.png`)});
  // 가족 줄 ⋯: [할 일로][가족 노트에](업무 노트 없음) · 나머지. [무시]는 줄 버튼(가족 상태 dismissed).
  await line(page,`f:${famId}`).locator('.nbx-more').tap();
  const menu=page.locator('#forgetRowMenu');
  await expect(menu).toBeVisible();
  expect(await menuTexts(menu)).toEqual(['할 일로','가족 노트에','—','일정으로','다른 노트에']);
  if(ROW_SHOTS&&width===412)await page.screenshot({path:`${ROW_SHOTS}/forget-row-phone-menu-412.png`});
  await page.keyboard.press('Escape');await expect(menu).toBeHidden();
  await line(page,`f:${famId}`).locator('[data-nbx-act="dismissed"]').tap();
  await expect.poll(()=>famPatches.length).toBe(1);expect(famPatches[0]).toMatchObject({status:'dismissed'});
  // 텔레그램 줄 [참고함](줄 버튼): 상태 dismissed + 결과 기록 noted. ⋯ 안에는 [참고함]·[무시]가 없다.
  await line(page,`c:${cid(1)}`).locator('.nbx-more').tap();
  expect(await menuTexts(menu)).toEqual(['할 일로','업무 노트에','가족 노트에','—','일정으로','다른 노트에']);
  await page.keyboard.press('Escape');await expect(menu).toBeHidden();
  await line(page,`c:${cid(1)}`).locator('[data-nbx-act="noted"]').tap();
  await expect.poll(()=>patches.length).toBe(1);expect(patches[0]).toMatchObject({id:cid(1),body:{status:'dismissed'}});
  await expect.poll(()=>feedback.length).toBe(1);expect(feedback[0]).toMatchObject({outcome:'noted'});
  // 업데이트 줄 ⋯(정리함 메뉴): 맨 위 같은 세 줄 · 가는 줄 · 지금 목록 그대로. [참고함]·[보류로](=[무시])는 없다. [무시]는 줄 버튼 = 보류.
  await line(page,`u:${uid(1)}`).locator('.nbx-more').tap();
  const umenu=page.locator('#basketRowMenu');
  await expect(umenu).toBeVisible();
  expect(await menuTexts(umenu)).toEqual(['할 일로','업무 노트에','가족 노트에','—','복사','수정','연결하기','일정으로','노트로','하루 기록으로 보내기','사업 보고로 옮기기','업무일지에 남기기','삭제']);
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
  await expect.poll(()=>rows.evaluateAll(rs=>rs.slice(-2).map(r=>r.dataset.forgetSrc))).toEqual(['promise','promise']);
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
// 모든 폭 같은 규칙 — 줄에 [이미 함][참고함][무시] ⋯(늘 보임), ⋯ 맨 위 [할 일로][업무 노트에][가족 노트에], ⋯ 안에 [참고함]·[무시] 없음, 작은 줄은 한 줄·넘침 없음.
const ROW_ACTS=['done','noted','dismissed'];
const rowActs=row=>row.locator('.nbx-acts').evaluate(g=>[...g.children].filter(b=>b.getClientRects().length&&getComputedStyle(b).visibility!=='hidden'&&Number(getComputedStyle(b).opacity)>0).map(b=>b.dataset.nbxAct||(b.classList.contains('nbx-more')?'more':b.className)));
for(const width of [344,412,1280])test(`FORGET-줄단추정리 ${width}px: 줄 [이미 함][참고함][무시][⋯] · ⋯ 맨 위 [할 일로][업무 노트에][가족 노트에] · ⋯ 안 [참고함][무시] 없음 · 한 줄`,async({page})=>{
  await fixture(page,{width,features:['telegram','family']});
  const keys=[`c:${cid(1)}`,`c:${cid(3)}`,`f:${famId}`,`u:${uid(1)}`];
  for(const k of keys)await expect(line(page,k)).toBeVisible();
  for(const k of keys){
    expect(await rowActs(line(page,k)),k).toEqual([...ROW_ACTS,'more']);
    await expect(line(page,k).locator('[data-nbx-act="dismissed"]')).toHaveText('무시');
    // 작은 줄은 한 줄(단추·⋯ 세로 범위가 겹침), 오른쪽 끝이 화면 안, 단추는 줄지 않음(글자 그대로), 누르는 범위 44px.
    const g=await line(page,k).locator('.nbx-row2').evaluate(r=>{const kids=[...r.querySelectorAll('.nbx-acts > *')].filter(b=>b.getClientRects().length).map(b=>b.getBoundingClientRect());const meta=r.firstElementChild.getBoundingClientRect();
      return {one:Math.max(...kids.map(b=>b.top))<Math.min(...kids.map(b=>b.bottom))&&meta.top<Math.min(...kids.map(b=>b.bottom)),right:Math.max(...kids.map(b=>b.right)),fits:[...r.querySelectorAll('.nbx-act')].every(b=>{const t=document.createRange();t.selectNodeContents(b);return t.getBoundingClientRect().width<=b.getBoundingClientRect().width+0.5;}),
        touch:[...r.querySelectorAll('.nbx-act')].every(b=>parseFloat(getComputedStyle(b,'::after').height)>=44)};});
    expect(g.one,k).toBe(true);expect(g.right,k).toBeLessThanOrEqual(width);expect(g.fits,`fits ${k}`).toBe(true);expect(g.touch,`touch ${k}`).toBe(true);
  }
  expect(await noWide(page)).toBe(true);
  // AI 제안·텔레그램 줄 ⋯: 맨 위 세 줄, 가는 줄 뒤 [일정으로][다른 노트에], [참고함]·[무시]·[이미 함] 없음.
  const menu=page.locator('#forgetRowMenu');
  const items=async()=>menu.locator('button, hr').evaluateAll(xs=>xs.map(x=>x.tagName==='HR'?'—':x.textContent.trim()));
  await line(page,`c:${cid(1)}`).locator('.nbx-more').click();await expect(menu).toBeVisible();
  expect(await items()).toEqual(['할 일로','업무 노트에','가족 노트에','—','일정으로','다른 노트에']);
  await page.keyboard.press('Escape');await expect(menu).toBeHidden();
  await line(page,`c:${cid(3)}`).locator('.nbx-more').click();await expect(menu).toBeVisible();
  expect(await items()).toEqual(['할 일로','업무 노트에','가족 노트에','—','일정으로','다른 노트에','내 일 아님']);
  await page.keyboard.press('Escape');await expect(menu).toBeHidden();
  // 가족 줄: 업무 노트로 보내지 않으므로 [업무 노트에] 없음(FORGET-업무노트).
  await line(page,`f:${famId}`).locator('.nbx-more').click();await expect(menu).toBeVisible();
  expect(await items()).toEqual(['할 일로','가족 노트에','—','일정으로','다른 노트에']);
  await page.keyboard.press('Escape');await expect(menu).toBeHidden();
  // 업데이트 줄 ⋯(basket.js 메뉴): 맨 위 같은 세 줄 · 가는 줄 · 나머지, [참고함]·[보류로](=[무시]) 없음.
  const umenu=page.locator('#basketRowMenu');
  await line(page,`u:${uid(1)}`).locator('.nbx-more').click();await expect(umenu).toBeVisible();
  const u=await umenu.locator('button, hr').evaluateAll(xs=>xs.map(x=>x.tagName==='HR'?'—':x.textContent.trim()));
  expect(u.slice(0,4)).toEqual(['할 일로','업무 노트에','가족 노트에','—']);
  expect(u).not.toContain('참고함');expect(u).not.toContain('보류로');expect(u).not.toContain('무시');expect(u).not.toContain('이미 함');
  expect(u.filter(x=>x==='할 일로')).toHaveLength(1);
});
test('FORGET-줄단추정리 412: 가족 기능이 없으면 ⋯ 맨 위는 [할 일로][업무 노트에]만',async({page})=>{
  await fixture(page,{width:412,features:['telegram']});
  await line(page,`c:${cid(1)}`).locator('.nbx-more').click();
  const menu=page.locator('#forgetRowMenu');await expect(menu).toBeVisible();
  expect(await menu.locator('button, hr').evaluateAll(xs=>xs.map(x=>x.tagName==='HR'?'—':x.textContent.trim()))).toEqual(['할 일로','업무 노트에','—','일정으로','다른 노트에']);
});
