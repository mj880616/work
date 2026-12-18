// LIB-여러개삭제: 가짜 서버와 시나리오. @playwright/test에 의존하지 않아(검사는 check로 받음) 크롬 실측 스크립트도 같은 시나리오를 쓴다.
import {showAllLibraryCategories} from './library-categories.mjs';
import { openSignedIn } from './session-login.mjs';
import {documentTrashReply} from './document-trash-server.mjs';
import {libraryTopMenu,libraryExpandItem} from './library-tree.mjs';
const SB='https://xmlkxfjeagycwttklxjw.supabase.co';
const project={id:'p1',workspace_id:'ws',owner_id:'owner',name:'교섭 준비',status:'active',sort_order:1,metadata:{project_system:'v2'}};
const pad=n=>String(n).padStart(2,'0');
// S70: n으로 시작하는 자료는 [드라이브에서 가져오기]로 연결만 한 드라이브 원본(classification_note 표식).
const doc=(id,project_id,i)=>({id,workspace_id:'ws',project_id,file_name:id+'.pdf',title:id+'.pdf',category:'교섭',tags:[],mime_type:'application/pdf',file_id:'f-'+id,classification_note:id.startsWith('n')?'드라이브에서 가져옴 · 파일명 기반 자동분류':'파일명 기반 자동분류',created_at:`2026-10-${pad(i%28+1)}T00:00:${pad(i%60)}Z`,document_date:`2026-10-${pad(i%28+1)}`});
export const manyDocs=n=>Array.from({length:n},(_,i)=>doc((i%2?'n':'b')+i,'p1',i));
export async function setup(page,width,{failIds=[],docs=null}={}){
  await page.setViewportSize({width,height:900});
  const state={docs:docs||[doc('a1','p1',0),doc('a2','p1',1),doc('a3','p1',2),doc('n1',null,3),doc('n2',null,4)],deletes:[],docTrash:[],trashRpc:[],failIds,errors:[]};
  page.on('pageerror',e=>state.errors.push(e.message));
  await page.route(`${SB}/**`,async route=>{
    const req=route.request(),url=new URL(req.url()),path=url.pathname,ok=data=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(data)});
    if(path==='/auth/v1/token')return ok({access_token:'test-access',refresh_token:'test-refresh',expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600,user:{id:'owner'}});
    if(path==='/auth/v1/user')return ok({id:'owner',email:'owner@example.org'});
    if(path==='/rest/v1/app_workspace_members')return ok([{workspace_id:'ws',user_id:'owner',role:'owner',workspace:{id:'ws',name:'테스트'}}]);
    if(path==='/rest/v1/app_workspaces')return ok([{id:'ws',name:'테스트'}]);
    if(path==='/rest/v1/app_spaces')return ok([project]);
    if(path==='/rest/v1/app_documents'){const id=url.searchParams.get('id')?.replace(/^eq\./,'');return ok(state.docs.filter(d=>!id||d.id===id))}
    {const reply=await documentTrashReply(state,path,req.method()==='POST'?req.postDataJSON():null);if(reply!==undefined)return ok(reply)} // TRASH-자료실자료 ③: 휴지통으로·되살리기·영구 삭제
    if(path==='/functions/v1/google-calendar')return ok({connected:false,enabled:false,selected:[],calendars:[],events:[]});
    if(path==='/functions/v1/google-tasks')return ok({tasks:[]});
    if(path.startsWith('/rest/v1/rpc/'))return ok(null);
    return ok([]);
  });
  return state;
}
export async function openLibrary(page,base){
  await openSignedIn(page, base+'/app/?view=library', 'owner@example.org');
  await page.waitForFunction(()=>document.querySelector('#appView.kptu-ui-ready')&&window.KPTUViewLoader?.isLoaded('library')&&window.__KPTU_LIBRARY_UPLOAD_READY__,null,{timeout:20000});
  await page.evaluate(()=>window.__KPTU_LIBRARY_UPLOAD_READY__);
  // 분류 칩은 모두 켜고 트리는 모두 편다.
  await showAllLibraryCategories(page);// LIB-위쪽한줄: 분류는 [분류 ▾] 창(그려진 뒤까지 helper가 기다림)
  const now=await libraryExpandItem(page);
  if(!now.disabled&&now.text==='모두 펴기')await libraryTopMenu(page,'expand');
  await page.waitForFunction(()=>document.querySelectorAll('#documentList [data-lu-document]').length>0&&!document.querySelector('#documentList details[data-lu-node]:not([open])'));
}
const count=page=>page.locator('#librarySelectCount').textContent();
export async function run(page,base,width,check,{shot=null}={}){
  const state=await setup(page,width,{failIds:['a2']});
  await openLibrary(page,base);
  const rows=()=>page.locator('#documentList [data-lu-document]').count();
  check(await rows(),5,'rows');
  check(await page.locator('#documentList .lu-pick').count(),0,'no boxes before select');
  await libraryTopMenu(page,'select');
  check(await page.locator('#documentList [data-lu-pick]').count(),5,'row boxes');
  check(await page.locator('#librarySelectBar').isVisible(),true,'bar visible');
  check(await count(page),'0개 선택됨','count zero');
  check(await page.locator('#librarySelectDelete').isDisabled(),true,'delete disabled at zero');
  // 한 줄 고르기
  await page.locator('[data-lu-pick="n1"]').click();
  check(await count(page),'1개 선택됨','one');
  check(state.deletes.length,0,'row pick does not delete');
  check(await page.locator('#documentList [data-lu-pick-node]').count()>0,true,'folder boxes');
  // 폴더 칸 → 그 안 자료 모두
  const folderBox=page.locator('[data-lu-node="p:p1"] > summary [data-lu-pick-node]');
  await folderBox.click();
  check(await count(page),'4개 선택됨','folder selects its documents');
  check(await page.locator('[data-lu-pick="a1"]').isChecked(),true,'folder child checked');
  // 전체 칩: 모두 → 해제
  await page.locator('#librarySelectAll').click();
  check(await count(page),'5개 선택됨','all');
  check(await page.locator('#librarySelectAll').getAttribute('aria-checked'),'true','all chip on');
  if(shot)await page.screenshot({path:shot,fullPage:false});
  await page.locator('#librarySelectAll').click();
  check(await count(page),'0개 선택됨','all off');
  // K1 한 규칙(I-6): 지운 뒤 [되돌리기]가 있으니 여럿도 묻지 않는다. TRASH-자료실자료 ③: 바로 목록에서 빠지고 'n개를 휴지통으로 옮겼어요 · 되돌리기',
  // 서버에는 한 요청('delete-many')으로 곧바로 보낸다(기다리지 않음 — 되돌리기는 휴지통에서 꺼내기).
  await page.locator('#librarySelectAll').click();
  const dialogs=[];page.on('dialog',async d=>{dialogs.push(d.type());await d.dismiss()});
  const left=n=>page.waitForFunction(want=>document.querySelectorAll('#documentList [data-lu-document]').length===want,n,{timeout:10000});
  state.failIds=[];
  await page.locator('#librarySelectDelete').click();
  await left(0);
  check(await page.locator('.kptu-ask').count(),0,'no confirm (undo instead)');
  check(await page.locator('[data-undo-notice] [data-undo-text]').textContent(),'5개를 휴지통으로 옮겼어요.','undo notice');
  await page.waitForFunction(()=>document.querySelector('#libraryListCard .ft-trash .ft-num')?.textContent==='5',null,{timeout:10000});
  check(state.deletes,[{action:'delete-many',document_ids:['a3','a2','a1','n2','n1']}],'one server request for all, in screen order');
  // 되돌리기: 모두 되살린다
  await page.locator('[data-undo-notice] [data-undo-action]').click();
  await left(5);
  check(state.docTrash.length,0,'undo restores from the trash');
  // 다시 고르고 지우기: a2만 서버가 거절해 되살아난다
  state.failIds=['a2'];state.deletes.length=0;
  await libraryTopMenu(page,'select');
  await page.locator('#librarySelectAll').click();
  await page.locator('#librarySelectDelete').click();
  await left(1);
  check(state.deletes.length,1,'one server request for all');
  check(await page.locator('[data-lu-document="a2"]').count(),1,'refused row comes back');
  check(state.docTrash.map(d=>d.id).sort(),['a1','a3','n1','n2'],'the rest are in the trash');
  check(dialogs,[],'no browser dialogs');
  check(await page.locator('#documentList .lu-pick').count(),0,'select mode ends after delete');
  check(await page.locator('#librarySelectBar').isVisible(),false,'bar hidden');
  check(await page.locator('#libraryTopMenuBtn').isVisible(),true,'top menu still there');
  check(state.errors,[],'no page errors');
  return state;
}

// S70 LIB-묶음삭제: 한 묶음에 320개 — [전체]가 접힌 것까지 모두 고르고 정확한 수를 보이며, [삭제] 한 번에 모두 휴지통으로 간다(서버 40개씩, 빠짐·겹침 없음).
export async function runMany(page,base,width,check,n=320){
  const state=await setup(page,width,{docs:manyDocs(n)});
  await openLibrary(page,base);
  await libraryTopMenu(page,'select');
  await page.locator('#librarySelectAll').click();
  check(/^320개 선택됨/.test(await count(page)),true,'all picks every document in the group, folded ones too');
  await page.locator('#librarySelectDelete').click(); // K1 한 규칙(I-6): [되돌리기]가 있으니 묻지 않는다
  await page.waitForFunction(()=>document.querySelector('[data-undo-notice] [data-undo-text]')?.textContent==='320개를 휴지통으로 옮겼어요.',null,{timeout:15000});
  check(await page.locator('#documentList [data-lu-document]').count(),0,'rows leave at once');
  check(await page.locator('.kptu-ask').count(),0,'no confirm (undo instead)');
  await page.waitForFunction(()=>document.querySelector('#libraryListCard .ft-trash .ft-num')?.textContent==='320',null,{timeout:30000});
  const sent=state.deletes.flatMap(x=>x.document_ids||[]);
  check(state.deletes.every(x=>x.action==='delete-many'&&x.document_ids.length<=50),true,'bulk requests of at most 50');
  check(sent.length,n,'every id sent once');
  check(new Set(sent).size,n,'no id twice');
  check(state.docs.length,0,'server list empty');
  check(await page.locator('#documentList [data-lu-document]').count(),0,'nothing comes back');
  check(state.errors,[],'no page errors');
  return state;
}
