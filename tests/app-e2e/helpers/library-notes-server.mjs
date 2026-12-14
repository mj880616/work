import {SB,libFolder,libDoc} from './library-folder-server.mjs';
// 업무 자료 + '업무 메모' 노트 가짜 서버(DRAGREG112: 실제 끌기 시험이 노트가 섞인 목록에서 돌게). library-notes-in-folders.spec.mjs 안 같은 가짜 서버를 본뜬 것 —
// 그 시험은 LIBDRAG 작업이 같은 때 고치고 있어 이번에는 옮기지 않았다(뒤에 이 도우미를 함께 쓰게 합칠 것). 이름은 모두 지어낸 것이다.
export const U=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
export const LA=U(1),LB=U(2),LB1=U(3); // 업무 자료 폴더
export const NR=U(101),NA=U(102),NB=U(103),NB1=U(104); // 노트 폴더(거울)
export const N1=U(201),N2=U(202),N3=U(203),N4=U(204);
export const FOLDERS=[libFolder(LA,null,{name:'가상 A',sort_order:1024}),libFolder(LB,null,{name:'가상 B',sort_order:2048}),libFolder(LB1,null,{name:'가상 B-1',parent_id:LB,sort_order:0})];
export const DOCS=[libDoc('d-a1',null,{title:'파일 가',document_date:'2026-12-01'}),libDoc('d-out',null,{title:'파일 밖',document_date:'2026-11-01'})];
export const ITEMS=[{document_id:'d-a1',folder_id:LA}];
export const NOTE_FOLDERS=[{id:NR,parent_id:null,name:'01. 업무 메모',record_role:'work_root',record_ref:null},{id:NA,parent_id:NR,name:'가상 A',record_role:'work',record_ref:LA},
  {id:NB,parent_id:NR,name:'가상 B',record_role:'work',record_ref:LB},{id:NB1,parent_id:NB,name:'가상 B-1',record_role:'work',record_ref:LB1}];
export const note=(id,folder,title,updated)=>({id,workspace_id:'workspace-1',kind:'note',title,raw_text:title+' 본문',doc:null,attachments:[],created_at:'2026-10-01T00:00:00Z',updated_at:updated,tags:[],metadata:{folder_id:folder,folder:'x'},parent_note_id:null,record_kind:null});
export const NOTES=()=>[note(N1,NA,'가상 노트 하나','2026-12-05T01:00:00Z'),note(N2,NR,'가상 노트 밖','2026-12-04T01:00:00Z'),note(N3,NB1,'가상 노트 셋','2026-12-03T01:00:00Z'),note(N4,NB,'가상 노트 넷','2026-11-20T01:00:00Z')];

// 노트 쪽 가짜 서버: 노트 폴더(서버 표시)·노트(휴지통은 RLS처럼 숨김)·노트 휴지통·업무 자료 폴더 노트 질문 함수.
// opt.mirror=false: 표시 없는 서버(적용 전·끈 작업공간). opt.rpc=false: 폴더 노트 함수가 아직 없음(404 PGRST202). opt.lock: 잠근 노트 폴더 id들.
export function noteServer(opt={}){
  return async(page,s)=>{
    s.notes=NOTES();s.noteTrash=[];s.noteWrites=[];s.folderRpc=[];
    await page.route(`${SB}/rest/v1/app_note_folders*`,route=>{
      const url=new URL(route.request().url());
      if(url.searchParams.get('record_role'))return route.fulfill({json:opt.mirror===false?[]:NOTE_FOLDERS});
      return route.fulfill({json:[]});
    });
    await page.route(`${SB}/rest/v1/app_notes*`,async route=>{
      const req=route.request(),url=new URL(req.url()),m=req.method(),id=String(url.searchParams.get('id')||'').replace(/^eq\./,'');
      const live=()=>s.notes.filter(n=>!s.noteTrash.includes(n.id));
      if(m==='GET'){
        if(url.searchParams.get('metadata->>folder_id')){s.onNoteRead?.();if(s.noteReadHold)await s.noteReadHold}
        const fq=url.searchParams.get('metadata->>folder_id');
        if(fq){const ids=fq.replace(/^in\.\(|\)$/g,'').split(',');return route.fulfill({json:live().filter(n=>ids.includes(n.metadata.folder_id))})}
        if(id)return route.fulfill({json:live().filter(n=>n.id===id)});
        return route.fulfill({json:[]});
      }
      const body=(()=>{try{return req.postDataJSON()}catch{return null}})();s.noteWrites.push({method:m,id,body});
      const n=live().find(x=>x.id===id);
      if(m==='PATCH'){if(!n)return route.fulfill({json:[]});const ver=String(url.searchParams.get('updated_at')||'').replace(/^eq\./,'');if(ver&&ver!==n.updated_at)return route.fulfill({json:[]});
        Object.assign(n,body,{updated_at:new Date(Date.parse(n.updated_at)+1000).toISOString()});return route.fulfill({json:[n]})}
      if(m==='DELETE'){if(!n)return route.fulfill({json:[]});s.noteTrash.push(n.id);return route.fulfill({json:[]})}
      return route.fulfill({json:[]});
    });
    await page.route(`${SB}/rest/v1/rpc/app_trash_*`,route=>{
      const req=route.request(),fn=new URL(req.url()).pathname.split('/').pop(),body=req.postDataJSON()||{};
      if(body.p_kind!=='note')return route.fallback();
      if(fn==='app_trash_list')return route.fulfill({json:s.noteTrash.map(id=>({kind:'note',id,note_kind:'note',title:'x',deleted_at:'2026-12-14T00:00:00Z'}))});
      if(fn==='app_trash_restore'){s.noteTrash=s.noteTrash.filter(x=>x!==body.p_id);return route.fulfill({json:{ok:true,kind:'note',id:body.p_id}})}
      return route.fulfill({json:{ok:true}});
    });
    await page.route(`${SB}/rest/v1/rpc/app_library_folder_*`,route=>{
      const req=route.request(),fn=new URL(req.url()).pathname.split('/').pop(),body=req.postDataJSON()||{};
      if(fn!=='app_library_folder_note_count'&&fn!=='app_library_folder_trash')return route.fallback();
      s.folderRpc.push({fn,...body});
      if(opt.rpc===false)return route.fulfill({status:404,contentType:'application/json',body:JSON.stringify({code:'PGRST202',message:'Could not find the function'})});
      const sub=[body.p_id];for(let i=0;i<sub.length;i++)for(const f of s.folders.filter(x=>x.parent_id===sub[i]))sub.push(f.id);
      const mirrors=NOTE_FOLDERS.filter(f=>sub.includes(f.record_ref)).map(f=>f.id);
      if(fn==='app_library_folder_note_count')return route.fulfill({json:{ok:true,id:body.p_id,notes:s.notes.filter(n=>!s.noteTrash.includes(n.id)&&mirrors.includes(n.metadata.folder_id)).length,on:true}});
      // 휴지통 넣기: 폴더(와 아래)를 휴지통으로, 노트는 trash면 노트 휴지통, keep이면 '업무 메모' 맨 위로.
      const group=s.folders.filter(f=>sub.includes(f.id));s.trash.push({root:body.p_id,folders:group,deleted_at:'2026-12-14T05:00:00Z'});s.folders=s.folders.filter(f=>!sub.includes(f.id));
      for(const n of s.notes)if(mirrors.includes(n.metadata.folder_id)){if(body.p_notes==='trash')s.noteTrash.push(n.id);else n.metadata={...n.metadata,folder_id:NR}}
      return route.fulfill({json:{ok:true,id:body.p_id,notes:body.p_notes,pending:false}});
    });
    if(opt.lock){
      await page.route(`${SB}/rest/v1/rpc/app_lock_read`,route=>route.fulfill({json:{has_pin:true,features:[],relock:'5m',left:5,blocked_until:null}}));
      await page.route(`${SB}/rest/v1/rpc/app_lock_note_folders`,route=>route.fulfill({json:{folders:opt.lock,covered:opt.lock,top_names:[]}}));
    }
  };
}
