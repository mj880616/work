import {fingerIfPhone,openRowMenuOn} from './finger.mjs';
import {expect} from '@playwright/test';
import {appOrigin} from './test-origin.mjs';
import {baseState,mockApp,signIn} from './filter-chip-fixture.mjs';
import {libraryNode} from './library-tree.mjs';
// LIB-폴더탐색기 시험용 가짜 서버: 자료실 폴더·자료 연결 표(소유자 RLS REST)를 DB 규칙대로 흉내 낸다.
// dbFree=false는 DB 적용 전(같은 프로젝트 틀만: 폴더 위치 LIB_FOLDER_SCOPE, 자료 연결 RLS 42501), true는 적용 뒤(틀 제한 없음).
// 깊이 100단(LIB-폴더100단)·순환 금지는 둘 다 DB가 지킨다. 쓰기는 s.writes에 쌓고, 자료(app_documents) PATCH는 s.patches(필드 모양은 fixture 그대로).
export const SB='https://xmlkxfjeagycwttklxjw.supabase.co';
const eq=(url,k)=>String(url.searchParams.get(k)||'').replace(/^eq\./,'');
export const libDoc=(id,project_id,extra={})=>({id,workspace_id:'workspace-1',project_id,title:'자료 '+id,file_name:id+'.pdf',category:'정책자료',tags:[],document_date:'2026-10-01',created_at:'2026-10-01T00:00:00Z',...extra});
export const libFolder=(id,project_id,extra={})=>({id,project_id,parent_id:null,name:'폴더 '+id,sort_order:1024,...extra});
let seq=0;
// state: 다른 기기(새 브라우저)로 같은 서버 상태를 다시 열 때 앞서 쓴 s를 넘긴다. init: 서버 상태에 덧씌울 값(libraryView, libraryViewNoFolder=LIB-폴더묶기기억 적용 전).
// before(page,s): 로그인 전에 더 붙일 가짜 서버 길(뒤에 붙인 길이 먼저 받는다 — 필요 없는 요청은 route.fallback()으로 위 길에 넘긴다).
export async function bootLibrary(page,width,{folders=[],items=[],docs=null,dbFree=true,group=null,scheme='light',state=null,init={},before=null}={}){
  await page.setViewportSize({width,height:900});
  await fingerIfPhone(page,width); // S73-137: 폰 폭 = 손가락 기기(줄 ⋯는 손가락 기기에만)
  await page.emulateMedia({colorScheme:scheme});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error'&&!/Failed to load resource/.test(m.text()))errors.push(m.text())});
  const s=state||baseState();if(!state){s.docs=docs||[libDoc('a-1','top-a'),libDoc('a-2','top-a'),libDoc('a1-1','child-a1'),libDoc('n-1',null)];
  s.folders=folders.map(f=>({workspace_id:'workspace-1',parent_id:null,sort_order:1024,created_at:'2026-10-01T00:00:00Z',...f}));s.items=items.map(x=>({workspace_id:'workspace-1',...x}));s.writes=[];s.trash=[];s.rpc=[];s.dbFree=dbFree;}Object.assign(s,init);
  await mockApp(page,s);
  const byId=id=>s.folders.find(x=>x.id===id);
  const depth=id=>{let n=0,f=byId(id);while(f&&n<10){n++;f=f.parent_id?byId(f.parent_id):null}return n};
  const height=id=>1+Math.max(0,...s.folders.filter(f=>f.parent_id===id).map(f=>height(f.id)));
  const inside=(id,ancestor)=>{for(let f=byId(id),n=0;f&&n<10;n++,f=f.parent_id?byId(f.parent_id):null)if(f.id===ancestor)return true;return false};
  const reject=(code,msg)=>({status:400,contentType:'application/json',body:JSON.stringify({code,message:msg})});
  const rls={status:403,contentType:'application/json',body:JSON.stringify({code:'42501',message:'new row violates row-level security policy for table "app_library_folder_items"'})};
  const scope=reject('23514','LIB_FOLDER_SCOPE: a folder must stay in the same workspace and project as its parent');
  const bodyOf=req=>{try{return req.postDataJSON()}catch{return null}};
  await page.route(`${SB}/rest/v1/app_library_folders*`,route=>{
    const req=route.request(),url=new URL(req.url()),m=req.method(),body=bodyOf(req);
    if(m!=='GET')s.writes.push({table:'folders',method:m,id:eq(url,'id')||null,body});
    if(m==='GET'){
      // FOLDER-순서·색 ③-1: s.colorMissing = DB 적용 전(color 칸이 없어 칸을 고르면 400/42703). 읽기에 color가 없으면 줄에서도 뺀다.
      if(s.colorMissing&&/(^|,)color(,|$)/.test(url.searchParams.get('select')||''))return route.fulfill(reject('42703','column app_library_folders.color does not exist'));
      // LIB-받는폴더나누기: 상위 폴더로 거른 읽기(parent_id=eq.…, 이번에 만든 폴더가 비었는지 볼 때)도 받는다.
      const pid=eq(url,'parent_id'),list=pid?s.folders.filter(f=>f.parent_id===pid):s.folders;
      // ORG-기록자료폴더: 짝 읽기(organization_id=not.is.null). s.orgOwned가 없으면 칸을 모르는 서버(줄에 칸 없음).
      // MTG-정기회의자료폴더: 짝 읽기(meeting_key=not.is.null). s.meetingKeys가 없으면 칸을 모르는 서버(PostgREST처럼 400/42703).
      if(url.searchParams.get('meeting_key')==='not.is.null')return route.fulfill(s.meetingKeys?{json:list.filter(f=>f.meeting_key).map(f=>({id:f.id,meeting_key:f.meeting_key}))}:reject('42703','column app_library_folders.meeting_key does not exist'));
      if(url.searchParams.get('organization_id')==='not.is.null')return route.fulfill({json:s.orgOwned?list.filter(f=>f.organization_id).map(f=>({id:f.id,organization_id:f.organization_id})):list.map(f=>({id:f.id}))});
      return route.fulfill({json:s.colorMissing?list.map(({color,...rest})=>rest):list});
    }
    if(m==='POST'){
      if(body.parent_id&&depth(body.parent_id)>=100)return route.fulfill(reject('23514','LIB_FOLDER_DEPTH: folders are limited to 100 levels'));
      if(body.parent_id&&!s.dbFree&&(byId(body.parent_id)?.project_id||null)!==(body.project_id||null))return route.fulfill(scope);
      const made={...body,id:'new-'+(++seq),created_at:new Date().toISOString()};s.folders.push(made);return route.fulfill(/return=representation/.test(req.headers()['prefer']||'')?{status:201,json:[made]}:{status:201,body:''});
    }
    const f=byId(eq(url,'id'));
    if(m==='PATCH'){
      if(f&&'parent_id'in body&&body.parent_id){
        if(inside(body.parent_id,f.id))return route.fulfill(reject('23514','LIB_FOLDER_CYCLE: a folder cannot be placed under itself or a folder below it'));
        if(depth(body.parent_id)+height(f.id)>100)return route.fulfill(reject('23514','LIB_FOLDER_DEPTH: folders are limited to 100 levels'));
        if(!s.dbFree&&(byId(body.parent_id)?.project_id||null)!==(f.project_id||null))return route.fulfill(scope);
      }
      if(f)Object.assign(f,body);return route.fulfill({status:204,body:''});
    }
    if(m==='DELETE'){
      if(!f)return route.fulfill({status:204,body:''});
      const group=[f.id];for(let i=0;i<group.length;i++)for(const c of s.folders.filter(x=>x.parent_id===group[i]))group.push(c.id);
      s.trash.push({root:f.id,folders:s.folders.filter(x=>group.includes(x.id)),deleted_at:'2026-10-25T05:00:00Z'});s.folders=s.folders.filter(x=>!group.includes(x.id));return route.fulfill({status:204,body:''});
    }
  });
  // 여기 s.trash는 폴더 휴지통이다. 자료 휴지통(종류 document)은 자료를 지우고 되살리는 가짜 서버(mockApp의 document-trash-server)가 답한다.
  await page.route(`${SB}/rest/v1/rpc/app_trash_*`,route=>{
    const req=route.request(),fn=new URL(req.url()).pathname.split('/').pop(),body=req.postDataJSON()||{};if(body.p_kind==='document')return route.fallback();s.rpc.push({fn,kind:body.p_kind,id:body.p_id||null});
    if(fn==='app_trash_purge'){s.trash=s.trash.filter(x=>x.root!==body.p_id);return route.fulfill({json:{ok:true,kind:'library_folder',id:body.p_id}})}
    if(fn==='app_trash_list')return route.fulfill({json:s.trash.map(t=>{const r=t.folders.find(x=>x.id===t.root);return {kind:'library_folder',id:t.root,workspace_id:'workspace-1',name:r.name,project_id:r.project_id,project_name:'',parent_id:r.parent_id,deleted_at:t.deleted_at,child_count:t.folders.length-1,file_count:s.items.filter(x=>t.folders.some(f=>f.id===x.folder_id)).length,parent_in_trash:false}})});
    const t=s.trash.find(x=>x.root===body.p_id);if(!t)return route.fulfill(reject('P0002','TRASH_NOT_FOUND'));
    s.trash=s.trash.filter(x=>x!==t);s.folders.push(...t.folders);return route.fulfill({json:{ok:true,kind:'library_folder',id:t.root,restored:t.folders.length}});
  });
  // FOLDER-순서·색 ③-1: 폴더 색은 서버 함수(owner만)로만 쓴다. s.colorCalls에 쌓고, s.colorFail이면 실패, s.colorMissing이면 함수가 아직 없음(404).
  // ORG-기록자료폴더: 폴더 ↔ 담당조직 짝(서버 함수 app_library_folder_set_org). state.orgOwned = 내 작업공간 조직 id 목록(그 밖은 서버처럼 거절).
  await page.route(`${SB}/rest/v1/rpc/app_library_folder_set_org`,route=>{
    const body=route.request().postDataJSON()||{};(s.orgCalls||(s.orgCalls=[])).push(body);
    const f=byId(body.p_id);if(!f||(body.p_org&&!(s.orgOwned||[]).includes(body.p_org)))return route.fulfill({status:403,contentType:'application/json',body:JSON.stringify({code:'42501',message:'LIBRARY_FOLDER_ORG_FORBIDDEN'})});
    if(body.p_org)for(const o of s.folders)if(o.organization_id===body.p_org&&o.id!==f.id)o.organization_id=null;
    f.organization_id=body.p_org||null;return route.fulfill({json:{ok:true,id:f.id,organization_id:f.organization_id}});
  });
  // MTG-정기회의자료폴더: 폴더 ↔ 회의명 짝(서버 함수 app_library_folder_set_meeting). 같은 열쇠의 다른 폴더 짝은 푼다. 없는 폴더는 서버처럼 거절.
  await page.route(`${SB}/rest/v1/rpc/app_library_folder_set_meeting`,route=>{
    const body=route.request().postDataJSON()||{};(s.meetingCalls||(s.meetingCalls=[])).push(body);
    const f=byId(body.p_id);if(!f)return route.fulfill({status:403,contentType:'application/json',body:JSON.stringify({code:'42501',message:'LIBRARY_FOLDER_MEETING_FORBIDDEN'})});
    if(body.p_key)for(const o of s.folders)if(o.meeting_key===body.p_key&&o.id!==f.id)o.meeting_key=null;
    f.meeting_key=body.p_key||null;return route.fulfill({json:{ok:true,id:f.id,meeting_key:f.meeting_key}});
  });
  await page.route(`${SB}/rest/v1/rpc/app_library_folder_set_color`,route=>{
    const body=route.request().postDataJSON()||{};(s.colorCalls||(s.colorCalls=[])).push(body);
    if(s.colorMissing)return route.fulfill({status:404,contentType:'application/json',body:JSON.stringify({code:'PGRST202',message:'function not found'})});
    if(s.colorFail)return route.fulfill({status:500,contentType:'application/json',body:JSON.stringify({code:'XX000',message:'boom'})});
    const f=byId(body.p_id);if(!f||(body.p_color!==null&&!(Number.isInteger(body.p_color)&&body.p_color>=1&&body.p_color<=8)))return route.fulfill({status:403,contentType:'application/json',body:JSON.stringify({code:'42501',message:'LIBRARY_FOLDER_COLOR_FORBIDDEN'})});
    f.color=body.p_color;return route.fulfill({json:{ok:true,id:f.id,color:f.color}});
  });
  // FOLDSORT2: 폴더 '정한 순서' 표시 + 그 폴더 안 파일 순서 값(서버 함수 app_library_folder_order). 내 작업공간 폴더만, 지금 그 폴더에 든 줄만 바뀐다(서버와 같은 규칙).
  // s.orderCalls에 쌓는다. s.orderMissing이면 함수가 아직 없음(404).
  await page.route(`${SB}/rest/v1/rpc/app_library_folder_order`,route=>{
    const body=route.request().postDataJSON()||{};(s.orderCalls||(s.orderCalls=[])).push(body);
    if(s.orderMissing)return route.fulfill({status:404,contentType:'application/json',body:JSON.stringify({code:'PGRST202',message:'function not found'})});
    const f=byId(body.p_id);if(!f||(f.workspace_id||'workspace-1')!=='workspace-1')return route.fulfill({status:403,contentType:'application/json',body:JSON.stringify({code:'42501',message:'LIBRARY_FOLDER_ORDER_FORBIDDEN'})});
    f.item_sort=body.p_manual?'manual':null;let updated=0;
    for(const x of body.p_items||[]){const it=s.items.find(i=>i.document_id===x.document_id&&i.folder_id===f.id&&(i.workspace_id||'workspace-1')==='workspace-1');if(it&&(it.sort_order??null)!==x.sort_order){it.sort_order=x.sort_order;updated++}}
    return route.fulfill({json:{ok:true,id:f.id,item_sort:f.item_sort,updated}});
  });
  // FOLDSORT2: 연결 줄의 폴더가 바뀌면 순서 값을 비운다(서버 트리거 app_library_folder_items_order_reset 흉내).
  const moved=(it,body)=>body&&'folder_id'in body&&body.folder_id!==it.folder_id?{...body,sort_order:null}:body;
  const docOf=id=>s.docs.find(d=>d.id===id);
  await page.route(`${SB}/rest/v1/app_library_folder_items*`,route=>{
    const req=route.request(),url=new URL(req.url()),m=req.method(),body=bodyOf(req);
    if(m!=='GET')s.writes.push({table:'items',method:m,id:eq(url,'document_id')||null,body});
    // 실제 서버처럼 한 번에 1000줄까지(limit·offset을 따름) — LIB-끌어옮기기저장실패. document_id=eq.(한 줄 읽기)도 받는다.
    if(m==='GET'){const fid=eq(url,'folder_id'),dq=url.searchParams.get('document_id')||'',dids=/^in\./.test(dq)?dq.replace(/^in\.\(|\)$/g,'').split(','):null,did=/^eq\./.test(dq)?eq(url,'document_id'):'',off=Number(url.searchParams.get('offset'))||0,lim=Math.min(Number(url.searchParams.get('limit'))||1000,1000);const list=s.items.filter(x=>(!fid||x.folder_id===fid)&&(!did||x.document_id===did)&&(!dids||dids.includes(x.document_id)));return route.fulfill({json:list.slice(off,off+lim)})}
    // LIB-받는폴더나누기: 여러 자료를 한 요청으로 옮기기(document_id=in.(…)&folder_id=eq.지금 폴더, return=representation). 지금 폴더에 든 줄만 바뀐다.
    if(m==='PATCH'&&/^in\./.test(url.searchParams.get('document_id')||'')){
      const ids=String(url.searchParams.get('document_id')).replace(/^in\.\(|\)$/g,'').split(','),fid=eq(url,'folder_id');
      if(!byId(body.folder_id))return route.fulfill(rls);
      const hit=s.items.filter(x=>ids.includes(x.document_id)&&(!fid||x.folder_id===fid));hit.forEach(x=>Object.assign(x,moved(x,body)));
      return route.fulfill({status:200,json:hit.map(x=>({document_id:x.document_id}))});
    }
    const frameOk=(docId,folderId)=>s.dbFree||(docOf(docId)?.project_id||null)===(byId(folderId)?.project_id||null);
    // LIB-받는폴더: 여러 줄을 한 요청으로 넣기(배열)도 받는다. DB처럼 한 문장 = 전부 또는 전무, 이미 연결이 있는 자료는 겹침 거절(409·23505).
    const dup={status:409,contentType:'application/json',body:JSON.stringify({code:'23505',message:'duplicate key value violates unique constraint "app_library_folder_items_pkey"'})};
    if(m==='POST'){const rows=Array.isArray(body)?body:[body];if(s.itemsPostFail)return route.fulfill({status:500,contentType:'application/json',body:JSON.stringify({message:'fail'})});
      for(const r of rows){if(!byId(r.folder_id)||!frameOk(r.document_id,r.folder_id))return route.fulfill(rls);if(s.items.some(x=>x.document_id===r.document_id))return route.fulfill(dup)}
      if(new Set(rows.map(r=>r.document_id)).size!==rows.length)return route.fulfill(dup);
      s.items.push(...rows.map(r=>({workspace_id:'workspace-1',...r})));return route.fulfill({status:201,body:''})}
    if(m==='DELETE'&&/^in\./.test(url.searchParams.get('document_id')||'')){
      const ids=String(url.searchParams.get('document_id')).replace(/^in\.\(|\)$/g,'').split(','),fid=eq(url,'folder_id');
      s.items=s.items.filter(x=>!(ids.includes(x.document_id)&&(!fid||x.folder_id===fid)));return route.fulfill({status:204,body:''});
    }
    const it=s.items.find(x=>x.document_id===eq(url,'document_id'));
    if(m==='PATCH'){if(!it||!byId(body.folder_id)||!frameOk(it.document_id,body.folder_id))return route.fulfill(rls);Object.assign(it,moved(it,body));return route.fulfill({status:204,body:''})}
    if(m==='DELETE'){s.items=s.items.filter(x=>x!==it);return route.fulfill({status:204,body:''})}
  });
  // S69-12 옮긴 기록(app_library_move_log): s.moveLog에 쌓는다. s.moveLogMissing이면 표가 아직 없음(404). 쓰기는 s.writes가 아닌 s.moveLogWrites에.
  s.moveLog||=[];s.moveLogWrites||=[];
  await page.route(`${SB}/rest/v1/app_library_move_log*`,route=>{
    const req=route.request(),url=new URL(req.url()),m=req.method(),body=bodyOf(req);
    if(s.moveLogMissing)return route.fulfill({status:404,contentType:'application/json',body:JSON.stringify({code:'PGRST205',message:'Could not find the table'})});
    if(m!=='GET')s.moveLogWrites.push({method:m,query:url.search,body});
    if(m==='GET')return route.fulfill({json:[...s.moveLog].sort((a,b)=>String(b.created_at).localeCompare(String(a.created_at)))});
    if(m==='POST'){const rows=Array.isArray(body)?body:[body];s.moveLog.push(...rows.map((r,i)=>({id:'log-'+s.moveLog.length+'-'+i,created_at:new Date().toISOString(),...r})));return route.fulfill({status:201,body:''})}
    if(m==='DELETE'){const b=eq(url,'batch_id'),lt=(url.searchParams.get('created_at')||'').replace(/^lt\./,'');s.moveLog=s.moveLog.filter(r=>!(b?r.batch_id===b:(lt&&String(r.created_at)<lt)));return route.fulfill({status:204,body:''})}
    return route.fulfill({status:405,body:''});
  });
  if(before)await before(page,s);
  await signIn(page,`${appOrigin}/app/?view=library`);
  await page.waitForFunction(()=>window.KPTUViewLoader?.isLoaded('library'));
  await expect(page.locator('#documentList details[data-lu-node]').first()).toBeAttached();
  if(group)await page.locator('#libraryGroupBy').selectOption({label:group});
  // 받는 폴더 설정(내 프로필)은 목록과 따로 늦게 읽힌다. 다 읽기 전에 폴더 메뉴를 열면 [폴더로 나누기] 같은 받는 폴더 줄이 아직 없다.
  // 받는 폴더가 맨 위 단에 있는 시험(접힌 하위 폴더면 표시가 그려지지 않음)은 그 표시(나무 머리 '받는 폴더' 또는 왼쪽 나무·두 칸 나무의 표)가 그려진 뒤 시작한다.
  if(s.receiveFolder&&s.folders.some(f=>f.id===s.receiveFolder&&!f.parent_id))await expect(page.locator('.lu-receive-mark,#libraryFolderNav .ft-tag,#documentList [data-lu-two] .ft-tag').first()).toBeAttached();
  return {s,errors};
}
export const treeKeys=page=>page.locator('#documentList details[data-lu-node]').evaluateAll(xs=>xs.map(x=>x.dataset.luNode));
export const childrenOf=(page,key)=>page.locator(`#documentList details[data-lu-node="${key}"] > .lu-node-body > *`).evaluateAll(xs=>xs.map(x=>x.dataset.luNode||x.dataset.luDocument).filter(Boolean));
// S73-137(C11): 손가락 기기는 머리 줄 ⋯, 마우스 기기(⋯ 없음)는 머리 줄 자체가 그 메뉴 자리 — press가 머리 줄이면 우클릭한다.
const rowMenuSpot=l=>Object.assign(l,{rowMenu:true}); // press가 알아보는 표시: ⋯가 아니라 줄·머리 줄이면 우클릭
export const menuButton=(page,key)=>rowMenuSpot(page.locator(`#documentList details[data-lu-node="${key}"] > summary [data-lu-node-menu], #documentList details[data-lu-node="${key}"] > summary[data-lu-head-menu]:not(:has([data-lu-node-menu]))`));
// S73-137(C11): 폴더 머리 줄 메뉴 열기 — 손가락 기기는 머리 줄 ⋯, 마우스 기기(⋯ 없음)는 머리 줄 우클릭.
export const openFolderMenu=(page,key)=>openRowMenuOn(page.locator(`#documentList details[data-lu-node="${key}"] > summary`),'[data-lu-node-menu]');
export const folderMenuItem=(page,name)=>page.locator('#luFolderMenu').getByRole('button',{name,exact:true});
// LIB-폴더로옮기기 → S69-62: 자료 ⋯ → [폴더로 옮기기 ›]로 여는 창은 [파일] '옮길 곳' 창과 같은 창(app/folder-dest-sheet.js, dialog[data-fd-sheet]).
// 줄 누르기 = 고르기 + 펼치기, [여기에 옮기기](data-fx-dest-go)로만 옮긴다. 고를 수 있는 줄 = 맨 위 줄·막힌 줄(.fd-blocked)·지금 여기 줄이 아닌 폴더 줄.
export const movePicker=page=>page.locator('dialog[data-fd-sheet][open]');
export const moveFolder=(page,id)=>movePicker(page).locator(`.fx-dest-tree [data-fx-dest-pick="${id}"]`);
export async function moveEnabledNames(page){
  const box=movePicker(page);
  for(let i=0;i<20;i++){const closed=box.locator('.fx-dest-tree [data-fx-dest-twist][aria-expanded="false"]');if(!(await closed.count()))break;await closed.first().click()}
  return box.locator('.fx-dest-tree .ft-row:not(.fx-root):not(.fd-blocked) [data-fx-dest-pick]:not([aria-current="true"]) .ft-name').allTextContents();
}
// 폴더 줄을 고르고 [여기에 옮기기]. 줄이 아직 접힌 위 폴더 안이면 부른 쪽이 위 폴더를 먼저 누른다.
export async function pickMove(page,id,width){await press(page,moveFolder(page,id),width);await press(page,movePicker(page).locator('[data-fx-dest-go]'),width)}
// S73-137(C11): 손가락 기기는 자료 줄 ⋯, 마우스 기기는 그 줄 우클릭(press가 줄이면 우클릭).
export const docMenu=(page,docId)=>rowMenuSpot(page.locator(`[data-lu-menu="${docId}"], #documentList .lu-row[data-lu-document="${docId}"]:not(:has([data-lu-menu]))`).first());
export async function openMove(page,docId,width){await press(page,docMenu(page,docId),width);await press(page,page.locator(`#luMorePanel [data-lu-move-open="${docId}"]`),width);await expect(movePicker(page)).toBeVisible()}
// menuButton·docMenu로 받은 메뉴 자리가 ⋯가 아니라 줄·머리 줄이면(마우스 기기, S73-137) 그 줄을 우클릭한다. 다른 줄 누르기는 그대로 누르기.
export async function press(page,locator,width){if(width<761)await locator.tap();else if(locator.rowMenu&&await locator.evaluate(el=>el.matches('summary,.lu-row')))await locator.click({button:'right',position:{x:12,y:6}});else await locator.click()}
