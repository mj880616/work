import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';

// S86-09 (link preview card): share-page-read gives the Worker only what the link holder can see anyway:
// preview:true = title + first words as plain text + "has a first photo"; image:true = that one photo's picture bytes.
// Real handler, synthetic reader, fake values only.
const {createShareReadHandler,photoKey,docPreviewText,cleanPreviewText,PREVIEW_TEXT_MAX,MAX_IMAGE_BYTES}=await import('../../supabase/functions/share-page-read/handler.ts');
const URL_='https://example.supabase.co/functions/v1/share-page-read';
const P={note:'50000000-0000-4000-8000-000000000001',nophoto:'50000000-0000-4000-8000-000000000002',draft:'50000000-0000-4000-8000-000000000003',
 blocks:'50000000-0000-4000-8000-000000000004',html:'50000000-0000-4000-8000-000000000005'};
const N={a:'51000000-0000-4000-8000-000000000001',b:'51000000-0000-4000-8000-000000000002'};
const M={first:'52000000-0000-4000-8000-000000000001',second:'52000000-0000-4000-8000-000000000002',foreign:'52000000-0000-4000-8000-000000000003'};
const tok=Object.fromEntries(Object.keys(P).map((k,i)=>[k,(i+7).toString(16).padStart(2,'0').repeat(32)]));
const h=t=>createHash('sha256').update(Buffer.from(t,'hex')).digest('hex');
const doc=content=>({v:'ed1',doc:{type:'doc',content}});
const para=text=>({type:'paragraph',content:[{type:'text',text}]});
const PNG=new Uint8Array([137,80,78,71,13,10,26,10,1,2,3]);

async function harness({images={},mediaFail=false}={}){
 const mirrorBlocks=async(pageId,pairs)=>[{type:'doc',doc:doc(await Promise.all(pairs.map(async([src,id])=>({type:'image',attrs:{src:`share:${id}`,key:await photoKey(pageId,src)}}))))}];
 const links=new Map(Object.entries(P).map(([k,id])=>[h(tok[k]),{page_id:id,token_hash:h(tok[k]),expires_at:null,disabled_at:k==='html'?null:null}]));
 const pages=new Map([
  [P.note,{id:P.note,title:'사본 제목',status:'published',blocks:await mirrorBlocks(P.note,[['drive:SECONDFILE',M.second],['drive:FIRSTFILE',M.first]])}],
  [P.nophoto,{id:P.nophoto,title:'사본 제목',status:'published',blocks:[]}],
  [P.draft,{id:P.draft,title:'초안',status:'draft',blocks:[]}],
  [P.blocks,{id:P.blocks,title:'블록 페이지',status:'published',blocks:[{type:'doc',doc:doc([para('블록 첫 문장입니다.'),{type:'image',attrs:{src:`share:${M.first}`}}])}]}],
  [P.html,{id:P.html,title:'HTML 페이지',status:'published',blocks:[]}],
 ]);
 const pairs=new Map([[P.note,N.a],[P.nophoto,N.b]]);
 const notes=new Map([
  [N.a,{id:N.a,kind:'note',title:'회의 정리',raw_text:'',deleted_at:null,archived_at:null,doc:doc([
    {type:'image',attrs:{src:'drive:FIRSTFILE'}},
    para('첫 문장입니다. 두 번째 문장입니다.'),
    {type:'file',attrs:{name:'비밀첨부.pdf',size:10,src:'drive:FILEXYZ'}},
    para('셋째'),
    {type:'photo_row',content:[{type:'image',attrs:{src:'drive:SECONDFILE'}}]},
  ])}],
  [N.b,{id:N.b,kind:'note',title:'글만',raw_text:'줄바꿈\n있는 글',deleted_at:null,archived_at:null,doc:null}],
 ]);
 const calls={media:[],image:[]};
 const handler=createShareReadHandler({
  async linkByHash(x){return links.get(x)??null;},
  async pageById(id){return pages.get(id)??null;},
  async noteForPage(id){return pairs.has(id)?{note_id:pairs.get(id)}:null;},
  async noteById(id){return notes.get(id)??null;},
  async slugByHash(){return null;},
  async latestHtml(id){return id===P.html?'<p>html</p>':null;},
  async mediaForPage(pageId,ids){
   calls.media.push([pageId,ids]);
   if(mediaFail)throw new Error('db secret');
   // page_id filter like the real query: only this page's own photos, never the foreign one
   const own={[P.note]:[M.first,M.second],[P.blocks]:[M.first]}[pageId]??[];
   return ids.filter(i=>own.includes(i)).map(id=>({id,storage_path:`ws/${pageId}/${id}.jpg`}));
  },
  async imageForPath(path){calls.image.push(path);return images[path]??{bytes:PNG,type:'image/png'};},
 },{log:()=>{}});
 return {handler,calls};
}
const post=(handler,body)=>handler(new Request(URL_,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}));
const notFound=async r=>{assert.equal(r.status,404);assert.deepEqual(await r.json(),{error:'not_found'});};

test('preview of a published note: title, first words as plain text, and that a first photo exists — nothing else',async()=>{
 const {handler}=await harness();
 const r=await post(handler,{token:tok.note,preview:true});
 assert.equal(r.status,200);
 const body=await r.json();
 assert.deepEqual(body,{ok:true,page:{title:'회의 정리',description:'첫 문장입니다. 두 번째 문장입니다. 셋째',image:true}});
 assert.doesNotMatch(JSON.stringify(body),/FIRSTFILE|SECONDFILE|FILEXYZ|비밀첨부|drive:|ws\/|storage|\.jpg|share:/);
});

test('image: the FIRST photo of the text (not of the mirror list) as bytes, with the picture type; no address in the answer',async()=>{
 const {handler,calls}=await harness();
 const r=await post(handler,{token:tok.note,image:true});
 assert.equal(r.status,200);
 assert.equal(r.headers.get('Content-Type'),'image/png');
 assert.deepEqual(new Uint8Array(await r.arrayBuffer()),PNG);
 assert.deepEqual(calls.image,[`ws/${P.note}/${M.first}.jpg`],'the first photo in the text, from this page only');
 assert.equal(r.headers.get('Cache-Control'),'no-store, max-age=0');
});

test('no photo / photo lookup failing: preview has no image flag and image is the same 404',async()=>{
 const none=await harness();
 assert.deepEqual(await (await post(none.handler,{token:tok.nophoto,preview:true})).json(),{ok:true,page:{title:'글만',description:'줄바꿈 있는 글'}});
 await notFound(await post(none.handler,{token:tok.nophoto,image:true}));
 const failing=await harness({mediaFail:true});
 assert.deepEqual(await (await post(failing.handler,{token:tok.note,preview:true})).json(),{ok:true,page:{title:'회의 정리',description:'첫 문장입니다. 두 번째 문장입니다. 셋째'}});
 await notFound(await post(failing.handler,{token:tok.note,image:true}));
});

test('bad picture answers from the reader (wrong type, empty, too big, throwing) are 404, never passed on',async()=>{
 const path=`ws/${P.note}/${M.first}.jpg`;
 for(const img of [{bytes:PNG,type:'text/html'},{bytes:new Uint8Array(0),type:'image/png'},{bytes:new Uint8Array(MAX_IMAGE_BYTES+1),type:'image/jpeg'},{bytes:PNG,type:'image/svg+xml'}]){
  const {handler}=await harness({images:{[path]:img}});
  await notFound(await post(handler,{token:tok.note,image:true}));
 }
 const throwing=createShareReadHandler({
  async linkByHash(x){return x===h(tok.note)?{page_id:P.note,token_hash:x,expires_at:null,disabled_at:null}:null;},
  async pageById(){return {id:P.note,title:'t',status:'published',blocks:[{type:'doc',doc:doc([{type:'image',attrs:{src:`share:${M.first}`}}])}]};},
  async mediaForPage(_p,ids){return ids.map(id=>({id,storage_path:'p'}));},
  async imageForPath(){throw new Error('storage secret');},
 },{log:()=>{}});
 await notFound(await post(throwing,{token:tok.note,image:true}));
});

test('without a valid link (unknown, draft, malformed) preview and image are the same 404 as everything else',async()=>{
 const {handler,calls}=await harness();
 for(const mode of ['preview','image']){
  await notFound(await post(handler,{token:'ab'.repeat(32),[mode]:true}));
  await notFound(await post(handler,{token:tok.draft,[mode]:true}));
  await notFound(await post(handler,{token:'zz',[mode]:true}));
  await notFound(await post(handler,{slug:'no-such-k7q2m9xa',[mode]:true}));
 }
 assert.deepEqual(calls.image,[],'no picture was read for any of them');
});

test('bad shapes are 400: two modes together, false/non-true values, extra keys, no link value',async()=>{
 const {handler}=await harness();
 for(const body of [{token:tok.note,preview:true,image:true},{token:tok.note,preview:true,head:true},{token:tok.note,preview:false},{token:tok.note,image:'1'},
   {token:tok.note,image:true,x:1},{preview:true},{image:true}]){
  const r=await post(handler,body);
  assert.equal(r.status,400,JSON.stringify(Object.keys(body)));
 }
});

test('a page of blocks (not a note) gives its doc text and its own photo; an HTML page gives the title only',async()=>{
 const {handler}=await harness();
 assert.deepEqual(await (await post(handler,{token:tok.blocks,preview:true})).json(),{ok:true,page:{title:'블록 페이지',description:'블록 첫 문장입니다.',image:true}});
 assert.deepEqual(await (await post(handler,{token:tok.html,preview:true})).json(),{ok:true,page:{title:'HTML 페이지'}});
 await notFound(await post(handler,{token:tok.html,image:true}));
});

test('the card text is plain: blocks/files skipped, one line, control characters gone, cut near 120 characters',()=>{
 assert.equal(docPreviewText({type:'doc',content:[para('가'),{type:'file',content:[para('숨김')]},{type:'table',content:[para('표')]},para('나\n다\u0000')]}),'가 나 다');
 assert.equal(docPreviewText({type:'doc',content:[{type:'image',attrs:{src:'x'}}]}),null);
 assert.equal(cleanPreviewText('  \n\t '),null);
 const long=cleanPreviewText('가'.repeat(500));
 assert.equal(Array.from(long).length,PREVIEW_TEXT_MAX);
 assert.ok(long.endsWith('…'));
 assert.equal(cleanPreviewText('<b>글자</b> & "그대로"'),'<b>글자</b> & "그대로"','text stays text; the Worker escapes it');
});
