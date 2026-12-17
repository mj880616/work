// ORGNOW ④(요청 #4511): 조직 상세 '지금' 문단 시험이 같이 쓰는 가짜 서버(org-now.spec.mjs, screen-open-once.spec.mjs).
// 서버는 모두 흉내이고 이름·글·id는 지어낸 것이다(진짜 서버 호출 없음).
import {expect} from '@playwright/test';
import {openHome} from './app-e2e/helpers/home-entry.mjs';
import {organizationDetailDocked} from './app-e2e/helpers/organization-detail.mjs';
import {orgNowKey,keyInput,keepUpdates,keepLinks} from '../app/org-now-model.mjs';
export const SB='https://xmlkxfjeagycwttklxjw.supabase.co',stamp='2026-10-01T01:00:00Z',owner='home-test',WS='w';
export const ORG='a0000000-0000-4000-8000-000000000001',OTHER='a0000000-0000-4000-8000-000000000002';
export const U1='c0000000-0000-4000-8000-000000000001',U2='c0000000-0000-4000-8000-000000000002',N1='c0000000-0000-4000-8000-000000000011',L1='c0000000-0000-4000-8000-000000000021',LED='c0000000-0000-4000-8000-000000000031';
export const TODAY='2026-10-06';
export const orgs=[{id:ORG,workspace_id:WS,name:'합성 가 지부',active:true,created_by:owner,updated_at:stamp,recent_month_summary:null,year_summary:null},{id:OTHER,workspace_id:WS,name:'합성 나 지부',active:true,created_by:owner,updated_at:stamp,recent_month_summary:'옛 한 달 글',year_summary:null}];
export const upd=(id,day,text)=>({id,organization_id:ORG,raw_text:text,one_line:null,occurred_at:day+'T03:00:00Z',end_day:null,created_at:day+'T03:00:00Z',updated_at:day+'T03:00:00Z',created_by:owner,detail_text:null});
export const link=()=>({id:L1,workspace_id:WS,organization_id:ORG,note_id:N1,project_id:null,status:'confirmed',summary:'연결 노트 요약 합성',origin:'manual',created_at:'2026-10-03T03:00:00Z',note:{id:N1,workspace_id:WS,kind:'note',occurred_at:'2026-10-03T03:00:00Z',updated_at:'2026-10-03T03:00:00Z',raw_text:'연결 노트 원문 합성'}});
export const PARTS={v:1,state:{text:'합성 가 지부는 조정 신청 뒤 회의를 기다림.',ev:[0]},next:[{day:'2026-10-09',text:'1차 조정 회의',ev:[0,1]},{day:'2026-10-05',text:'사전 협의(지남)',ev:[1]}],promises:[{text:'사측 자료 보내 주기로 함',due:'2026-10-08',ev:[2]}]};
export const EVID=[{kind:'org_update',id:U1},{kind:'note',id:N1},{kind:'ledger',id:LED}];

// 한 시험 하나의 가짜 서버 상태.
export function makeState(over={}){
  return {updates:[upd(U1,'2026-10-05','조정 신청서 제출 합성 기록'),upd(U2,'2026-10-02','사전 협의 합성 기록')],links:[link()],saved:'fresh',now_day:'2026-10-05',now_count:1,
    aiCalls:[],writes:[],factReads:0,gateFacts:null,gateAi:null,aiReply:{status:200,json:null},...over};
}
export const keyOf=(st,parts=PARTS)=>orgNowKey(keyInput({updates:keepUpdates(st.updates,ORG),links:keepLinks(st.links,WS,ORG),promises:[],dispute:null,saved:{now_parts:parts},today:TODAY}));
export const savedRow=(st,over={})=>({organization_id:ORG,now_text:'합성 가 지부는 조정 신청 뒤 회의를 기다림.\n다음 일정: 10.9 1차 조정 회의',now_parts:st.parts||PARTS,now_evidence:EVID,now_key:st.saved==='stale'?'v1.stale':keyOf(st,st.parts||PARTS),now_at:'2026-10-05T01:00:00Z',now_day:st.now_day,now_count:st.now_count,...over});
export const NEW_PARTS={v:1,state:{text:'합성 가 지부는 조정 회의를 마치고 결과를 기다림.',ev:[0]},next:[],promises:[]};
export const okReply=()=>({ok:true,kind:'org_now',organization_id:ORG,text:NEW_PARTS.state.text,parts:NEW_PARTS,evidence:[{kind:'org_update',id:U1}],key:'v1.new',at:'2026-10-06T01:00:00Z',partial:false});

export async function fixture(page,width,st){
  await page.setViewportSize({width,height:860});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await openHome(page,{beforeLoad:async()=>{
    const route=(t,fn)=>page.route(u=>u.origin===SB&&u.pathname==='/rest/v1/'+t,fn);
    const q=r=>new URL(r.request().url()).searchParams;
    await route('app_suborganizations',r=>{const id=q(r).get('id');return r.fulfill({json:id?orgs.filter(o=>'eq.'+o.id===id):orgs})});
    await route('app_suborganization_assignees',r=>r.fulfill({json:q(r).get('user_id')?[{user_id:owner}]:orgs.map(o=>({organization_id:o.id,user_id:owner}))}));
    await route('app_suborganization_updates',async r=>{
      if(r.request().method()==='POST'){const b=r.request().postDataJSON();st.updates.unshift(upd('c0000000-0000-4000-8000-0000000000'+String(40+st.updates.length),'2026-10-06',b.raw_text));st.updates[0].updated_at='2026-10-06T01:00:00Z';return r.fulfill({status:201,json:[]})}
      const id=q(r).get('organization_id');return r.fulfill({json:id==='eq.'+ORG?st.updates:[]});
    });
    await route('app_record_links',r=>r.fulfill({json:(q(r).get('organization_id')==='eq.'+ORG||q(r).has('or'))?st.links:[]}));
    // ORGNOW-수정: 행 하나를 들고 GET·PATCH·POST·DELETE를 흉내 낸다(내 글 칸 now_edited*). st.noMineCols면 내 글 칸을 모르는 옛 DB(400).
    await route('app_org_key_people_briefs',async r=>{
      const m=r.request().method(),qs=q(r),mine=qs.get('organization_id')==='eq.'+ORG;
      if(st.row===undefined)st.row=st.saved?{...savedRow(st),...(st.mine||{})}:st.mine?{organization_id:ORG,workspace_id:WS,brief:null,now_text:null,now_at:null,...st.mine}:null;
      if(st.noMineCols&&/now_edited/.test(qs.get('select')||''))return r.fulfill({status:400,json:{code:'42703',message:'column does not exist'}});
      if(m==='GET')return r.fulfill({json:mine&&st.row?[st.row]:[]});
      const body=m==='DELETE'?null:r.request().postDataJSON();
      st.writes.push({method:m,query:Object.fromEntries(qs),body});
      if(st.failWrite)return r.fulfill({status:500,json:{message:'synthetic failure'}});
      if(m==='PATCH'){if(!mine||!st.row)return r.fulfill({json:[]});Object.assign(st.row,body);return r.fulfill({json:[st.row]})}
      if(m==='POST'){if(st.row)return r.fulfill({status:409,json:{code:'23505'}});st.row={brief:null,now_text:null,now_at:null,...body};return r.fulfill({status:201,json:[st.row]})}
      if(m==='DELETE'){if(mine&&st.row&&st.row.brief==null&&st.row.now_text==null){st.row=null;return r.fulfill({json:[{organization_id:ORG}]})}return r.fulfill({json:[]})}
      return r.fulfill({status:405,json:{}});
    });
    await route('app_suborganization_dispute_stages',async r=>{
      if(q(r).get('select')==='id,organization_id,stage_name,stage_date,created_at'&&q(r).get('limit')==='1'){st.factReads++;if(st.gateFacts)await st.gateFacts}
      return r.fulfill({json:[]});
    });
    for(const t of ['app_ledger_organizations','app_ledger_links','app_ledger_records','app_call_personal','app_call_edits','app_meetings','app_documents','app_org_key_people'])await route(t,r=>r.fulfill({json:[]}));
    await page.route(u=>u.origin===SB&&u.pathname==='/functions/v1/ai-assist',async r=>{
      const b=r.request().postDataJSON();if(b?.kind!=='org_now')return r.fulfill({json:{ok:false,error:'unsupported_kind'},status:400});
      st.aiCalls.push(b);if(st.gateAi)await st.gateAi;
      const rep=st.aiReply,json=rep.json??okReply();
      // 진짜 서버처럼 새 AI 정리는 AI 칸에만 쓴다(내 글 칸은 건드리지 않음).
      if(rep.status===200&&json?.ok&&json.text&&st.row!==undefined)st.row={...(st.row||{organization_id:ORG,workspace_id:WS,brief:null}),now_text:json.text,now_parts:json.parts,now_evidence:json.evidence,now_key:json.key,now_at:json.at};
      return r.fulfill({status:rep.status,json});
    });
  }});
  return {errors};
}
export async function openOrg(page,name='합성 가 지부'){
  if(await page.locator('#wdModal').isVisible()&&!(await organizationDetailDocked(page)))await page.locator('[data-wd-close="wdModal"]').click();
  await page.evaluate(()=>window.KPTURouter.go('team',{source:'delegated'}));
  if(await organizationDetailDocked(page))await expect(page.locator('#wdTitle')).not.toHaveText('');
  await page.locator(`#soOrganizationList [data-so-org="${name==='합성 가 지부'?ORG:OTHER}"]`).click();
  await expect(page.locator('#wdModal')).toBeVisible();
  await expect(page.locator('#wdTitle')).toHaveText(name);
}
