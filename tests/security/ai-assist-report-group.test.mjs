import test from 'node:test';
import {withAiMonth} from './helpers/ai-month-fake.mjs';
import assert from 'node:assert/strict';

// NTK1(요청 #4081) 사업 보고 묶어 보기 종류: the real ai-assist handler, kind=report_group, with a synthetic Supabase (Auth + PostgREST with owner RLS)
// and a mocked OpenAI. No network, no real key, synthetic text only.
// - The screen sends only the kind. The server reads, with the caller's token, the caller's live reports the rules left empty (report_group_by null).
// - Only titles and series names go to the AI (no body, no attendees); contacts are masked and secret-looking lines are not sent.
// - Each pick is written only while the report is still empty (a value a person chose meanwhile is never overwritten); 'other' is stored as by 'none'.
// Before NTK1 the kind is refused (invalid_request) — the first test fails then.
const {createAiAssistHandler,DAILY_LIMITS}=await import('../../supabase/functions/ai-assist/handler.ts');
const rg=await import('../../supabase/functions/ai-assist/report-group.ts');
const {AI_ASSIST_KIND_FEATURES}=await import('../../supabase/functions/_shared/ai-features.mjs');

const SB='https://synthetic.supabase.test',FN=`${SB}/functions/v1/ai-assist`;
const WS='a0000000-0000-4000-8000-000000000001',OTHER_WS='a0000000-0000-4000-8000-000000000002';
const OWNER='b0000000-0000-4000-8000-000000000001',STRANGER='b0000000-0000-4000-8000-000000000002';
const id=n=>`c0000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const NOW=Date.parse('2026-12-11T03:00:00Z');
const respond=(body,status=200)=>new Response(typeof body==='string'?body:JSON.stringify(body),{status,headers:{'Content-Type':'application/json'}});
const aiText=obj=>({status:'completed',output:[{type:'message',content:[{type:'output_text',text:JSON.stringify(obj)}]}],usage:{input_tokens:900,output_tokens:60}});
const meeting=(n,extra={})=>({id:id(100+n),workspace_id:WS,title:`가상 보고 ${n}`,series_name:null,transcript_text:'가상 본문 내용',deleted_at:null,
  updated_at:`2026-12-0${n}T01:00:00Z`,report_group:null,report_group_by:null,report_group_why:null,report_group_also:null,...extra});

function harness({openai=null,meetings=null}={}){
  const calls={openai:[],rest:[],logs:[]};
  const db={
    app_workspace_members:[{workspace_id:WS,user_id:OWNER,role:'owner'},{workspace_id:OTHER_WS,user_id:STRANGER,role:'owner'}],
    app_meetings:meetings||[meeting(1,{title:'가상 위원회 의견 모임',series_name:'가상 위원회 의견 모임'}),meeting(2,{title:'가상 모임 연락 010-1234-5678'}),
      meeting(3,{title:'비밀번호: hunter2-가상'}),meeting(4,{report_group:'branch',report_group_by:'word'}),meeting(5,{deleted_at:'2026-12-01T00:00:00Z'}),
      meeting(6,{workspace_id:OTHER_WS,title:'남의 보고'})],
    app_ai_daily_usage:[],
  };
  const users={'owner-token':OWNER,'stranger-token':STRANGER},wsOwner={[WS]:OWNER,[OTHER_WS]:STRANGER};
  const visible=(table,row,uid)=>table==='app_workspace_members'?row.user_id===uid:wsOwner[row.workspace_id]===uid;
  const cmp=(v,op,val)=>op==='eq'?String(v)===val:op==='gte'?v!=null&&String(v)>=val:op==='lt'?v!=null&&String(v)<val
    :op==='is'?(val==='null'?v==null:String(v)===val):op==='in'?val.replace(/^\(|\)$/g,'').split(',').includes(String(v)):(()=>{throw new Error('op '+op)})();
  const matches=(row,url)=>{for(const [k,v] of url.searchParams){if(['select','limit','order','on_conflict'].includes(k))continue;const i=v.indexOf('.');if(!cmp(row[k],v.slice(0,i),v.slice(i+1)))return false;}return true;};
  const doFetch=async(input,init={})=>{
    const url=new URL(String(input)),method=init.method||'GET',headers=new Headers(init.headers);
    if(url.origin==='https://api.openai.com'){calls.openai.push(JSON.parse(init.body));return openai?openai(calls.openai.at(-1),db):respond(aiText({items:[]}));}
    assert.equal(url.origin,SB,'unexpected outbound host');
    const uid=users[(headers.get('Authorization')||'').replace(/^Bearer /,'')];
    if(url.pathname==='/auth/v1/user')return uid?respond({id:uid}):respond({msg:'bad'},401);
    assert.ok(uid,'REST only with the caller token');
    const table=url.pathname.replace('/rest/v1/','');calls.rest.push({table,method,query:decodeURIComponent(url.search),body:init.body?JSON.parse(init.body):null});
    const rows=db[table];if(!rows)return respond({message:'missing'},404);
    if(method==='GET')return respond(rows.filter(r=>visible(table,r,uid)&&matches(r,url)));
    if(method==='POST'&&table==='app_ai_daily_usage'){const b=JSON.parse(init.body);const i=rows.findIndex(r=>r.user_id===b.user_id&&r.day===b.day);if(i>=0)rows[i]={...rows[i],...b};else rows.push(b);return respond('',201);}
    if(method==='PATCH'&&table==='app_meetings'){
      const b=JSON.parse(init.body);assert.deepEqual(Object.keys(b).sort(),['report_group','report_group_also','report_group_by','report_group_why'],'only the kind columns are written');
      const hit=rows.filter(r=>visible(table,r,uid)&&matches(r,url));hit.forEach(r=>Object.assign(r,b));return new Response(null,{status:204});
    }
    throw new Error('unexpected write '+method+' '+table);
  };
  const handler=createAiAssistHandler(withAiMonth({env:n=>({SUPABASE_URL:SB,SUPABASE_ANON_KEY:'synthetic-anon-key',WEB2_OPENAI_API_KEY:'synthetic-web2-openai-key'})[n],
    fetch:doFetch,now:()=>NOW,sleep:async()=>{},log:(code,detail)=>calls.logs.push({code,detail})}));
  return {handler,calls,db};
}
const post=(handler,body,token='owner-token')=>handler(new Request(FN,{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify(body)}));

test('report_group: only the caller\'s empty live reports go to the AI (titles only, contacts masked, secrets kept out); picks are written while still empty',async()=>{
  const h=harness({openai:(body,db)=>{
    // 그 사이 사람이 2번을 고름 — AI 값은 덮지 않는다.
    Object.assign(db.app_meetings.find(m=>m.id===id(102)),{report_group:'action',report_group_by:'user'});
    return respond(aiText({items:[{n:1,group:'policy',also:['branch','policy','regular'],why:'법안 의견을 모으는 자리 <b>'},{n:2,group:'negotiation',also:[],why:'면담'},{n:9,group:'policy',also:[],why:'x'},{n:1,group:'action',also:[],why:'두 번째'}]}));
  }});
  const res=await post(h.handler,{kind:'report_group'});
  assert.equal(res.status,200);
  assert.deepEqual(await res.json(),{ok:true,kind:'report_group',saved:2});
  const o=h.calls.openai[0];
  assert.equal(o.text.format.name,'report_group');assert.equal(o.store,false);
  const sent=o.input[1].content;
  assert.equal(sent,'1. 제목: 가상 위원회 의견 모임\n2. 제목: 가상 모임 연락 [전화]');
  assert.ok(!/가상 본문|hunter2|남의 보고|010-1234/.test(sent));
  const m=n=>h.db.app_meetings.find(x=>x.id===id(100+n));
  assert.deepEqual([m(1).report_group,m(1).report_group_by,m(1).report_group_also,m(1).report_group_why],['policy','ai',['branch'],'법안 의견을 모으는 자리 b']); // 꺾쇠는 빈칸(HTML 아님)
  assert.deepEqual([m(2).report_group,m(2).report_group_by],['action','user'],'a value a person chose meanwhile stays');
  assert.equal(m(4).report_group_by,'word');assert.equal(m(6).report_group_by,null);
  assert.ok(h.calls.rest.filter(c=>c.method==='PATCH').every(c=>/report_group_by=is\.null/.test(c.query)));
  assert.equal(h.db.app_ai_daily_usage[0].requests,1);
  assert.ok(!/가상|위원회/.test(JSON.stringify(h.calls.logs)));
});

test('report_group: other is stored as by none without reason; nothing pending skips the AI; extra keys are refused; limits and feature are listed',async()=>{
  const h=harness({meetings:[meeting(1)],openai:()=>respond(aiText({items:[{n:1,group:'other',also:['policy'],why:'모름'}]}))});
  assert.equal((await post(h.handler,{kind:'report_group'})).status,200);
  assert.deepEqual(h.db.app_meetings[0],{...meeting(1),report_group:'other',report_group_by:'none',report_group_why:null,report_group_also:null});
  const again=await post(h.handler,{kind:'report_group'});
  assert.deepEqual(await again.json(),{ok:true,kind:'report_group',saved:0,skipped:'none'});
  assert.equal(h.calls.openai.length,1);
  assert.equal((await post(h.handler,{kind:'report_group',workspace_id:WS})).status,400);
  assert.equal(DAILY_LIMITS.report_group,30);
  assert.equal(AI_ASSIST_KIND_FEATURES.report_group,'meeting');
  assert.deepEqual([...rg.REPORT_GROUP_AI_KINDS],['branch','negotiation','action','policy','other']);
});
