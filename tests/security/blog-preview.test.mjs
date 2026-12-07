import test from 'node:test';
import assert from 'node:assert/strict';
import {store,reader,URL_,ORIGIN,KEYS,IDS} from './blog-read-harness.mjs';
const {createShareReadHandler}=await import('../../supabase/functions/share-page-read/handler.ts');
// BLOG-미리보기: 블로그 글 한 편의 링크 미리보기(제목·첫머리 글자·첫 사진). 글 읽기와 같은 '보이는 글' 검사를 거치고, 모든 '없음'은 같은 404다.
const PNG=new Uint8Array([137,80,78,71,13,10,26,10,1,2,3]);
function make(s){
 const imgs=[];
 const h=createShareReadHandler({...reader(s),async imageForPath(p){imgs.push(p);return {bytes:PNG,type:'image/png'};}},{log:()=>{}});
 const ask=body=>h(new Request(URL_,{method:'POST',headers:{Origin:ORIGIN,'Content-Type':'application/json'},body:JSON.stringify(body)}));
 return {ask,imgs};
}
test('preview of a visible post: title, first words, first photo flag only (no blocks, no media addresses, no ids)',async()=>{
 const s=store(),{ask}=make(s);
 const r=await ask({blog:'post',post:KEYS.postA,preview:true});
 assert.equal(r.status,200);
 const body=await r.json();
 assert.deepEqual(body,{ok:true,page:{title:'첫 글',description:'공개 본문',image:true}});
 assert.ok(!s.calls.some(c=>c[0]==='signMedia'),'no signed address is made for a preview');
 assert.ok(!JSON.stringify(body).includes('share/'));
});
test('a post without photos has no image flag; image mode gives the first photo bytes of that page only',async()=>{
 const s=store(),{ask,imgs}=make(s);
 assert.deepEqual((await (await ask({blog:'post',post:KEYS.postB,preview:true})).json()).page,{title:'둘째 글',description:'둘째 본문'});
 assert.equal((await ask({blog:'post',post:KEYS.postB,image:true})).status,404);
 const r=await ask({blog:'post',post:KEYS.postA,image:true});
 assert.equal(r.status,200);assert.equal(r.headers.get('Content-Type'),'image/png');
 assert.deepEqual([...new Uint8Array(await r.arrayBuffer())],[...PNG]);
 assert.deepEqual(imgs,['share/a.jpg']);
});
test('hidden, taken down, trashed, other workspace, unknown posts and wrong shapes all give the same 404',async()=>{
 const s=store(),{ask}=make(s);
 const unknown='1234567890';
 const bodies=[];
 for(const post of [KEYS.postDraft,KEYS.postTrash,KEYS.postOther,unknown]){
  for(const mode of ['preview','image']){
   const r=await ask({blog:'post',post,[mode]:true});assert.equal(r.status,404,post+mode);bodies.push(await r.text());
  }
 }
 assert.equal(new Set(bodies).size,1);
 for(const bad of [{blog:'home',preview:true},{blog:'board',board:KEYS.boardA,preview:true},{blog:'post',post:KEYS.postA,preview:false},
  {blog:'post',post:KEYS.postA,preview:true,image:true},{blog:'post',post:KEYS.postA,preview:true,extra:1}]){
  assert.equal((await ask(bad)).status,404,JSON.stringify(bad));
 }
});
test('the normal post read is unchanged by the preview modes',async()=>{
 const s=store(),{ask}=make(s);
 const r=await (await ask({blog:'post',post:KEYS.postA})).json();
 assert.equal(r.post.title,'첫 글');assert.deepEqual(Object.keys(r.media),[IDS.mediaA]);
});
