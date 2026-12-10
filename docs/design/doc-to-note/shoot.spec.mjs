// DOCIMP1 시안 찍기(시험 아님 — CI는 tests/app-e2e 아래 시험만 고른다). 실제 앱 노트 화면을 가짜 서버로 띄우고,
// 시안 부분만 앱의 기존 부품(줄 메뉴 openRowMenu, 끌어 놓기 표시 .nx-file-drop, 노트 본문 renderDoc, '/' 메뉴)으로 얹어 찍는다.
// 글·이름은 모두 지어낸 것. 실행(저장소 맨 위에서):
//   python3 tests/app-e2e/helpers/static-server.py 8123 &
//   npx playwright test docs/design/doc-to-note/shoot.spec.mjs --browser=chromium --workers=1
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { openHome } from '../../../tests/app-e2e/helpers/home-entry.mjs';
import { basketKindButton, openKindMenu } from '../../../tests/app-e2e/helpers/basket-kind.mjs';
test.use({hasTouch:true});
test.setTimeout(120000);
const SB='https://xmlkxfjeagycwttklxjw.supabase.co',at='2026-12-08T01:00:00Z';
const OUT=new URL('./',import.meta.url).pathname;
const PHOTO='data:image/png;base64,'+readFileSync(new URL('../../../tests/fixtures/doc-to-note/figure-photo.png',import.meta.url)).toString('base64');
const CHART='data:image/png;base64,'+readFileSync(new URL('../../../tests/fixtures/doc-to-note/figure-chart.png',import.meta.url)).toString('base64');
const TITLE='가상 도시 자전거 이용 실태 연구';
const CHAPTERS=['제1장 서론','제2장 현황 분석','제3장 결론 및 제언'];

async function openNotes(page,width){
 await page.setViewportSize({width,height:width>800?820:860});
 const row=(id,title,u)=>({id,workspace_id:'w',kind:'note',title,raw_text:'예시',occurred_at:at,created_at:at,updated_at:u,archived_at:null,ai_export_allowed:true,attachments:[],metadata:{},doc:null});
 const notes=[row('n1','예시 회의 정리','2026-12-09T02:00:00Z'),row('n2','읽을 거리 모음','2026-12-08T02:00:00Z'),row('n3','예시 연구 노트','2026-12-07T02:00:00Z')];
 await openHome(page,{features:[]});
 await page.route(u=>u.origin===SB&&u.pathname==='/rest/v1/app_notes',r=>r.request().method()==='GET'?r.fulfill({json:new URL(r.request().url()).searchParams.get('metadata')?[]:notes}):r.fulfill({json:[]}));
 await page.route(SB+'/rest/v1/app_record_links?**',r=>r.fulfill({json:[]}));
 await page.evaluate(()=>window.KPTURouter.go('basket'));
 await openKindMenu(page,'note');await basketKindButton(page,'note').click();
 await expect(page.locator('[data-note-row="n1"]')).toBeVisible();
}
const shot=(page,name)=>page.screenshot({path:OUT+name+'.png'});
const W=[[1280,'pc'],[412,'phone']];
// 시안 글자 모양(앱 기준값 토큰만). 시안 전용이라 앱 CSS에는 넣지 않는다.
const MOCK_CSS=`.mk-bar{display:inline-flex;align-items:center;gap:6px;font-size:var(--ds-text-meta,12px);color:var(--kptu-muted)}
.mk-bar i{display:inline-block;width:56px;height:4px;border-radius:2px;background:var(--kptu-border);overflow:hidden}.mk-bar i b{display:block;height:100%;width:24%;background:var(--kptu-info)}
.mk-sub .basket-title{padding-left:14px}.mk-sub .basket-title-text::before{content:'└ ';color:var(--kptu-muted)}
.mk-strip{position:fixed;left:50%;transform:translateX(-50%);bottom:16px;z-index:50;display:flex;align-items:center;gap:10px;padding:8px 12px;border:1px solid var(--kptu-border);border-radius:var(--kptu-radius-md);background:var(--kptu-surface);box-shadow:0 2px 10px rgba(0,0,0,.08);font-size:var(--ds-text-meta,12px);color:var(--kptu-ink);white-space:nowrap}
.mk-label{position:fixed;right:12px;top:8px;z-index:99;padding:2px 8px;border-radius:6px;background:#334;color:#fff;font:12px sans-serif;opacity:.85}
.mk-note{max-width:760px;margin:0 auto;padding:16px;background:var(--kptu-surface);border:1px solid var(--kptu-border);border-radius:var(--kptu-radius-md);overflow:auto;max-height:calc(100vh - 140px)}
.mk-meta{font-size:var(--ds-text-meta,12px);color:var(--kptu-muted);margin:0 0 6px}
.mk-thumb .ed-photo{max-width:120px!important;padding:0;float:right;margin:0 0 6px 10px}
.mk-place .ed-photo{max-width:none;padding:10px}`;
async function label(page,text){
 await page.evaluate(([css,text])=>{if(!document.getElementById('mk-css')){const s=document.createElement('style');s.id='mk-css';s.textContent=css;document.head.append(s);}
  document.querySelector('.mk-label')?.remove();const l=document.createElement('div');l.className='mk-label';l.textContent=text;document.body.append(l);},[MOCK_CSS,text]);
}
const newButton=page=>page.locator('[data-note-new]:visible').first();

// (가) 넣는 곳 ---------------------------------------------------------------
test('가 A: [+ 새 노트] 메뉴 — 새 노트 / 파일로 노트 만들기',async({page})=>{
 for(const [w,tag] of W){
  await openNotes(page,w);
  // 지금 [+ 새 노트]는 쓰기 창을 바로 연다. 시안은 같은 단추가 작은 메뉴(앱 줄 메뉴 부품)를 여는 모양.
  const box=await newButton(page).boundingBox();
  await page.evaluate(async ({x,y})=>{const m=await import('/app/row-menu.js');const t=document.querySelector('[data-note-new]');
   m.openRowMenu(t,{key:'mk',items:[{id:'edit',label:'새 노트'},{id:'upload',label:'파일로 노트 만들기'}],run:()=>{},at:{x,y}});},{x:box.x+box.width-4,y:w>800?box.y+box.height+2:box.y-4});
  await label(page,'(가) A · '+tag);await shot(page,`ga-a-${tag}`);
 }
});
test('가 B: 노트 편집기 / 메뉴 — 파일로 노트(이 노트 아래 하위 노트로)',async({page})=>{
 for(const [w,tag] of W){
  await openNotes(page,w);
  await newButton(page).click();
  const ed=page.locator('.ed-input:visible').first();await expect(ed).toBeVisible();
  await ed.click();await page.keyboard.type('/');
  const slash=page.locator('.ed-slash:visible');await expect(slash).toBeVisible();
  await page.evaluate(()=>{const box=document.querySelector('.ed-slash:not([hidden])');const sub=[...box.querySelectorAll('.ed-slash-opt')].find(b=>b.textContent.includes('하위 노트'));
   const photo=[...box.querySelectorAll('.ed-slash-opt')].find(b=>b.textContent.includes('사진'));const opt=(sub||photo||box.querySelector('.ed-slash-opt')).cloneNode(true);opt.classList.remove('is-active');opt.querySelector('.ed-slash-name').textContent='파일로 노트 (PDF·한글 → 하위 노트)';opt.querySelector('.ed-slash-hint')?.remove();
   const opts=box.querySelectorAll('.ed-slash-opt');opts[opts.length-1].after(opt);opt.classList.add('is-active');box.querySelectorAll('.ed-slash-opt.is-active').forEach(b=>b!==opt&&b.classList.remove('is-active'));opt.scrollIntoView({block:'nearest'});});
  await label(page,'(가) B · '+tag);await shot(page,`ga-b-${tag}`);
 }
});
test('가 C: 노트 목록에 파일 끌어 놓기 — 여기 놓으면 노트로 만들기',async({page})=>{
 for(const [w,tag] of W){
  await openNotes(page,w);
  // 앱의 끌어 놓기 표시(.nx-file-over + .nx-file-drop, note-file-drop.js)를 그대로 쓰고 글만 바꾼 모양. 폰은 끌기가 없어 '공유하기 → WORK ON+'로 받는 자리(참고).
  await page.evaluate(()=>{const rows=document.querySelector('[data-note-rows]');rows.classList.add('nx-file-over');const p=document.createElement('p');p.className='nx-file-drop';p.textContent='여기 놓으면 노트로 만들기 — PDF·한글은 글·표·그림 그대로';rows.prepend(p);});
  await label(page,'(가) C · '+tag+(tag==='phone'?' (폰은 다른 앱에서 공유로 받기)':''));await shot(page,`ga-c-${tag}`);
 }
});

test('가 D: 새 노트 창의 가져오기 줄 — 주소 또는 [파일]',async({page})=>{
 for(const [w,tag] of W){
  await openNotes(page,w);
  await newButton(page).click();
  const btn=page.locator('button:visible',{hasText:'가져오기'}).first();await expect(btn).toBeVisible();
  // 이미 있는 '주소로 가져오기' 줄(note-import.js)에 [파일] 단추 하나를 더한 모양. 같은 목적의 기존 자리를 넓힌다(AGENTS.md 4절).
  await page.evaluate(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.offsetParent&&x.textContent.trim()==='가져오기');const f=b.cloneNode(true);f.textContent='파일';f.title='PDF·한글 파일로 노트 만들기';b.before(f);f.style.marginRight='6px';
   const inp=b.parentElement.querySelector('input');if(inp)inp.placeholder='주소를 넣거나 [파일]로 PDF·한글을 고르면 글을 가져와요';});
  await label(page,'(가) D · '+tag);await shot(page,`ga-d-${tag}`);
 }
});

// (나) 진행·결과 -------------------------------------------------------------
async function addRows(page,{progress=false,children=0,childProgress=false}={}){
 await page.evaluate(([TITLE,CH,progress,children,childProgress])=>{
  const base=document.querySelector('[data-note-row="n1"]').closest('.nx-row');
  // 앱 노트 줄(.nx-row)을 그대로 복제한다. 하위 노트는 앱의 들여쓰기 값(--nx-indent·--ft-depth)으로.
  const make=(title,cls,tail,depth=0)=>{const r=base.cloneNode(true);r.removeAttribute('data-nx-note');r.style.setProperty('--nx-indent',depth);r.style.setProperty('--ft-depth',depth);r.classList.add(...cls);
   r.querySelector('.basket-title-text').textContent=title;const d=r.querySelector('[data-nl-cell="day"]')||r.querySelector('time');if(d)d.innerHTML=tail||'12.10';const c=r.querySelector('[data-nl-cell="clip"]');if(c)c.textContent=cls.includes('mk-top')?'📎':'';return r;};
  const list=[make(TITLE,['mk-top'],progress?'<span class="mk-bar">만드는 중 12/50쪽 <i><b></b></i></span>':'12.10')];
  CH.slice(0,children).forEach((t,i)=>list.push(make(t,['mk-sub'],childProgress&&i===children-1?'<span class="mk-bar">만드는 중</span>':'12.10',1)));
  base.before(...list);
 },[TITLE,CHAPTERS,progress,children,childProgress]);
}
test('나 A: 목록 줄 안 작은 막대 → 끝나면 맨 위 노트 + 하위 노트',async({page})=>{
 for(const [w,tag] of W){
  await openNotes(page,w);await addRows(page,{progress:true});
  await label(page,'(나) A 만드는 중 · '+tag);await shot(page,`na-a-making-${tag}`);
  await openNotes(page,w);await addRows(page,{children:3});
  await page.evaluate(async()=>{const m=await import('/app/small-notice.js');m.notify?.('노트 4개를 만들었어요 (맨 위 노트 + 장 3개)');});
  await label(page,'(나) A 끝 · '+tag);await shot(page,`na-a-done-${tag}`);
 }
});
test('나 B: 화면 아래 진행 띠',async({page})=>{
 for(const [w,tag] of W){
  await openNotes(page,w);await addRows(page);
  await page.evaluate(([TITLE,phone])=>{const s=document.createElement('div');s.className='mk-strip';if(phone)s.style.bottom='104px';s.innerHTML=`<span>📄 ${TITLE.slice(0,10)}… 노트로 만드는 중</span><span class="mk-bar">12/50쪽 <i><b></b></i></span><button type="button" class="row-act">멈추기</button>`;document.body.append(s);},[TITLE,w<800]);
  await label(page,'(나) B · '+tag);await shot(page,`na-b-${tag}`);
 }
});
test('나 C: 하위 노트 줄이 하나씩 생김',async({page})=>{
 for(const [w,tag] of W){
  await openNotes(page,w);await addRows(page,{children:2,childProgress:true});
  await label(page,'(나) C · '+tag);await shot(page,`na-c-${tag}`);
 }
});

// (다) 그림 자리 — 실제 노트 본문 그리기(renderDoc)로 만든 장 노트 -----------------
const chapterDoc=()=>({v:'ed1',doc:{type:'doc',content:[
 {type:'paragraph',content:[{type:'text',text:'원문 3~4쪽 · '+TITLE+'.pdf'}]},
 {type:'heading',attrs:{level:2},content:[{type:'text',text:'2.1 이용 현황'}]},
 {type:'paragraph',content:[{type:'text',text:'아래 표는 지어낸 숫자로 만든 동네별·시간대별 대여 건수다.'}]},
 {type:'table',content:[
  {type:'table_row',content:[{type:'table_header',attrs:{rowspan:2},content:[{type:'paragraph',content:[{type:'text',text:'동네'}]}]},{type:'table_header',attrs:{colspan:2},content:[{type:'paragraph',content:[{type:'text',text:'평일'}]}]},{type:'table_header',attrs:{rowspan:2},content:[{type:'paragraph',content:[{type:'text',text:'주말'}]}]}]},
  {type:'table_row',content:[{type:'table_header',content:[{type:'paragraph',content:[{type:'text',text:'출근'}]}]},{type:'table_header',content:[{type:'paragraph',content:[{type:'text',text:'퇴근'}]}]}]},
  ...[['가동','1,200','1,050','640'],['나동','830','910','1,120']].map(r=>({type:'table_row',content:r.map(t=>({type:'table_cell',content:[{type:'paragraph',content:[{type:'text',text:t}]}]}))}))]},
 {type:'paragraph',content:[{type:'text',text:'가동은 출근 시간 이용이 가장 많고, 나동은 주말 이용이 평일보다 많다.[2]'}]},
 {type:'blockquote',content:[{type:'paragraph',content:[{type:'text',text:'[각주 2] 주말 숫자는 토요일과 일요일을 더한 값이다(지어낸 숫자).'}]}]},
 {type:'image',attrs:{src:'drive:mockChart',alt:'그림 1. 시간대별 대여 건수(지어낸 숫자)'}},
 {type:'paragraph',content:[{type:'text',text:'그림 1에서 보듯 오전 8시와 오후 6시 무렵에 대여가 몰린다.'}]},
 {type:'heading',attrs:{level:2},content:[{type:'text',text:'2.2 이용자 설문'}]},
 {type:'image',attrs:{src:'drive:mockPhoto',alt:'그림 2. 대여소 모습(지어낸 그림)'}},
 {type:'paragraph',content:[{type:'text',text:'대여소 둘레의 보도 폭이 좁은 곳에서는 반납이 늦어진다는 답이 많았다.[3]'}]},
]}});
for(const [key,name,mode] of [['a','본문 폭 사진 + 아래 설명','full'],['b','작은 썸네일(눌러 크게)','thumb'],['c','사진 없이 그림 자리(눌러 원문 쪽)','place']]){
 test(`다 ${key.toUpperCase()}: ${name}`,async({page})=>{
  for(const [w,tag] of W){
   await openNotes(page,w);
   await page.evaluate(async ([doc,PHOTO,CHART,mode,title])=>{
    const {renderDoc}=await import('/app/ed-render.mjs');const box=renderDoc(doc);
    box.querySelectorAll('figure[data-ed-drive]').forEach(f=>{const src=f.dataset.edDrive==='mockChart'?CHART:PHOTO,cap=f.querySelector('figcaption');
     if(mode==='place'){f.querySelector('.ed-photo-mark').textContent='그림 — 눌러 원문 쪽 보기';return;}
     f.classList.remove('is-place');f.querySelector('.ed-photo-mark')?.remove();const img=document.createElement('img');img.className='ed-photo-img';img.src=src;img.alt=cap?.textContent||'';f.prepend(img);});
    const wrap=document.createElement('div');wrap.className='mk-note'+(mode==='thumb'?' mk-thumb':mode==='place'?' mk-place':'');
    wrap.innerHTML=`<p class="mk-meta">${title} › </p><h2 style="margin:0 0 8px;font-size:var(--ds-text-title,18px)">제2장 현황 분석</h2>`;wrap.append(box);
    const host=document.querySelector('[data-note-list]');host.replaceChildren(wrap);
   },[chapterDoc(),PHOTO,CHART,mode,TITLE]);
   await label(page,`(다) ${key.toUpperCase()} · `+tag);await shot(page,`da-${key}-${tag}`);
  }
 });
}
