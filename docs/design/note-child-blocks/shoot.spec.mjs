// NTB1 시안 찍기(시험 아님 — CI는 tests/app-e2e 아래 시험만 고른다). 실제 앱 노트 화면을 가짜 서버로 띄워 묶음 노트를 열고,
// 본문 칸에 시안 블록(가 한 줄 · 나 접어 펼침 · 다 카드)만 얹어 찍는다. 글·이름은 모두 지어낸 것.
// 실행(저장소 맨 위에서):
//   python3 tests/app-e2e/helpers/static-server.py 8123 &
//   npx playwright test docs/design/note-child-blocks/shoot.spec.mjs --browser=chromium --workers=1
import { test, expect } from '@playwright/test';
import { openHome } from '../../../tests/app-e2e/helpers/home-entry.mjs';
import { basketKindButton, openKindMenu } from '../../../tests/app-e2e/helpers/basket-kind.mjs';
test.use({hasTouch:true});
test.setTimeout(180000);
const SB='https://xmlkxfjeagycwttklxjw.supabase.co',at='2026-12-08T01:00:00Z';
const OUT=new URL('./',import.meta.url).pathname;
const P='b1000000-0000-4000-8000-000000000001';
const kid=i=>`b1000000-0000-4000-8000-00000000001${i}`;
// 묶음 노트 아래 회차 8개(최신이 위). 날짜·차수는 지어낸 것.
const KIDS=[['2026-12-04','가상 정기 회의 8차',2],['2026-11-20','가상 정기 회의 7차',0],['2026-11-06','가상 정기 회의 6차',1],['2026-10-23','가상 정기 회의 5차',0],
 ['2026-10-09','가상 정기 회의 4차',0],['2026-09-25','가상 정기 회의 3차',0],['2026-09-11','가상 정기 회의 2차',3],['2026-08-28','가상 정기 회의 1차',0]];
const PREVIEW=['안건 1. 하반기 일정 확인 — 다음 달 둘째 주로 정함','안건 2. 예산 나눔 — 지난번 안대로','다음 할 일: 자료 모아 공유하기'];

async function openParent(page,width){
 await page.setViewportSize({width,height:width>800?820:900});
 const row=(id,title,u,extra={})=>({id,workspace_id:'w',kind:'note',title,raw_text:title,occurred_at:at,created_at:u,updated_at:u,archived_at:null,ai_export_allowed:true,attachments:[],metadata:{},doc:null,tags:[],parent_note_id:null,...extra});
 const notes=[row(P,'가상 정기 회의','2026-12-09T02:00:00Z',{raw_text:' ',doc:{v:'ed1',doc:{type:'doc',content:[{type:'paragraph'}]}}}),
  row('b1000000-0000-4000-8000-000000000002','읽을 거리 모음','2026-12-08T02:00:00Z'),row('b1000000-0000-4000-8000-000000000003','예시 연구 노트','2026-12-07T02:00:00Z'),
  ...KIDS.map(([d,t],i)=>row(kid(i),t,d+'T01:00:00Z',{parent_note_id:P}))];
 await openHome(page,{features:[]});
 await page.route(u=>u.origin===SB&&u.pathname==='/rest/v1/app_notes',r=>r.request().method()==='GET'?r.fulfill({json:new URL(r.request().url()).searchParams.get('metadata')?[]:(new URL(r.request().url()).searchParams.get('id')?notes.filter(n=>'eq.'+n.id===new URL(r.request().url()).searchParams.get('id')):notes)}):r.fulfill({json:[]}));
 await page.route(SB+'/rest/v1/app_record_links?**',r=>r.fulfill({json:[]}));
 await page.evaluate(()=>window.KPTURouter.go('basket'));
 await openKindMenu(page,'note');await basketKindButton(page,'note').click();
 await page.locator(`[data-note-row="${P}"]:visible`).first().click();
 await expect(page.locator('[data-note-read]')).toBeVisible();
}
const shot=(page,name)=>page.screenshot({path:OUT+name+'.png'});
const W=[[1280,'pc'],[412,'phone']];
const PAGE_ICON='<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path d="M4 1.5h5.5L13 5v9.5H4z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/><path d="M9.5 1.5V5H13" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg>';
// 시안 글자 모양(앱 기준값 토큰만). 시안 전용이라 앱 CSS에는 넣지 않는다.
const MOCK_CSS=`.mk-label{position:fixed;left:50%;transform:translateX(-50%);bottom:72px;z-index:99;padding:2px 8px;border-radius:6px;background:#334;color:#fff;font:12px sans-serif;opacity:.85}
.mk-body{font-size:var(--ds-text-row);color:var(--kptu-ink)}
.mk-body p{margin:0 0 6px}.mk-body h3{margin:12px 0 4px;font-size:var(--ds-text-section);color:var(--kptu-ink)}
.mk-pg{display:flex;align-items:center;gap:6px;min-height:30px;padding:0 4px;border-radius:var(--kptu-radius-sm,6px);color:var(--kptu-ink);cursor:pointer}
.mk-pg:hover{background:var(--kptu-surface-2,rgba(0,0,0,.04))}
.mk-pg svg{flex:none;color:var(--kptu-muted)}
.mk-pg .t{flex:1;min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;text-decoration:underline;text-decoration-color:var(--kptu-border);text-underline-offset:3px}
.mk-pg .m{flex:none;font-size:var(--ds-text-meta);color:var(--kptu-muted)}
.mk-tg{flex:none;width:14px;color:var(--kptu-muted);font-size:11px;text-align:center}
.mk-pv{margin:0 0 6px 24px;padding:4px 8px;border-left:2px solid var(--kptu-border);font-size:var(--ds-text-meta);color:var(--kptu-muted)}
.mk-pv p{margin:0 0 2px}.mk-pv button{margin-top:2px;font-size:var(--ds-text-meta)}
.mk-cards{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
@media (max-width:600px){.mk-cards{grid-template-columns:1fr}}
.mk-card{border:1px solid var(--kptu-border);border-radius:var(--kptu-radius-md);padding:10px 12px;background:var(--kptu-surface)}
.mk-card b{display:flex;gap:6px;align-items:center;font-size:var(--ds-text-row)}.mk-card p{margin:4px 0 0;font-size:var(--ds-text-meta);color:var(--kptu-muted);line-height:1.45}
.mk-ed .mk-pg{position:relative;padding-left:22px}
.mk-ed .mk-pg::before{content:'⋮⋮';position:absolute;left:2px;font-size:11px;letter-spacing:-2px;color:var(--kptu-muted)}
.mk-lift{opacity:.55;background:var(--kptu-surface-2,rgba(0,0,0,.05))}
.mk-drop{height:2px;margin:1px 0;background:var(--kptu-info,#3a6ea5);border-radius:1px}
.mk-ghost{position:relative;left:30px;width:min(70%,420px);margin:-4px 0 4px;box-shadow:0 2px 8px rgba(0,0,0,.15);background:var(--kptu-surface);border:1px solid var(--kptu-border)}
.mk-slash{width:200px;margin:2px 0 6px 22px;border:1px solid var(--kptu-border);border-radius:var(--kptu-radius-md);background:var(--kptu-surface);box-shadow:0 2px 10px rgba(0,0,0,.1);padding:4px;font-size:var(--ds-text-row)}
.mk-slash div{padding:5px 8px;border-radius:4px}.mk-slash .on{background:var(--kptu-surface-2,rgba(0,0,0,.06));font-weight:600}
.mk-cur{display:inline-block;width:1px;height:1em;background:var(--kptu-ink);vertical-align:-2px}`;
const esc=s=>String(s).replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));
const pg=([d,t,n],{tog='',meta=true}={})=>`<div class="mk-pg">${tog}${PAGE_ICON}<span class="t">${esc(t)}</span>${meta?`<span class="m">${n?`하위 ${n} · `:''}${d.slice(5).replace('-','/')}</span>`:''}</div>`;
async function paint(page,label,html){
 await page.evaluate(([css,label,html])=>{
  if(!document.getElementById('mk-css')){const s=document.createElement('style');s.id='mk-css';s.textContent=css;document.head.append(s);}
  document.querySelector('.mk-label')?.remove();const l=document.createElement('div');l.className='mk-label';l.textContent=label;document.body.append(l);
  if(html!==null){const box=[...document.querySelectorAll('[data-basket-read-text]')].find(e=>e.offsetParent);box.innerHTML=html;
   document.querySelectorAll('[data-note-subs]').forEach(e=>e.hidden=true);}
 },[MOCK_CSS,label,html]);
}
const A_HTML=`<div class="mk-body"><p>둘째 주 목요일마다 여는 정기 회의 묶음. 이번 분기 챙길 것은 아래 메모.</p>
<h3>최근 회의</h3>${KIDS.slice(0,3).map(k=>pg(k)).join('')}
<h3>메모</h3><p>· 회의 자료는 하루 전까지 올리기</p>
<h3>지난 회의</h3>${KIDS.slice(3).map(k=>pg(k)).join('')}</div>`;
const B_HTML=`<div class="mk-body"><p>둘째 주 목요일마다 여는 정기 회의 묶음.</p>
${pg(KIDS[0],{tog:'<span class="mk-tg">⌄</span>'})}<div class="mk-pv">${PREVIEW.map(p=>`<p>${esc(p)}</p>`).join('')}<button type="button" class="row-act">열기</button></div>
${KIDS.slice(1).map(k=>pg(k,{tog:'<span class="mk-tg">›</span>'})).join('')}</div>`;
const C_HTML=`<div class="mk-body"><p>둘째 주 목요일마다 여는 정기 회의 묶음.</p><div class="mk-cards">${KIDS.map(([d,t,n],i)=>`<div class="mk-card"><b>${PAGE_ICON}${esc(t)}</b><p>${esc(PREVIEW[i%3])}<br>${esc(PREVIEW[(i+1)%3])}</p><p>${d.replaceAll('-','.')}${n?` · 하위 ${n}`:''}</p></div>`).join('')}</div></div>`;
const EDIT_HTML=`<div class="mk-body mk-ed"><p>둘째 주 목요일마다 여는 정기 회의 묶음. 이번 분기 챙길 것은 아래 메모.</p>
<h3>최근 회의</h3>${pg(KIDS[0])}<div class="mk-drop"></div>${pg(KIDS[1]).replace('mk-pg','mk-pg mk-lift')}
<div class="mk-pg mk-ghost">${PAGE_ICON}<span class="t">${esc(KIDS[2][1])}</span></div>${pg(KIDS[3])}
<h3>메모</h3><p>/하위<span class="mk-cur"></span></p><div class="mk-slash"><div class="on">${PAGE_ICON.replace('15','13').replace('15','13')} 하위 노트</div><div>접기 블록</div></div>
<p>· 회의 자료는 하루 전까지 올리기</p></div>`;

test('지금 · 가 · 나 · 다 · 가 편집',async({page})=>{
 for(const [w,tag] of W){
  await openParent(page,w);
  await expect(page.locator('[data-note-subs]:visible')).toBeVisible();
  await paint(page,'지금 · '+tag,null);await shot(page,`now-${tag}`);
  await paint(page,'가. 한 줄 · '+tag,A_HTML);await shot(page,`a-${tag}`);
  await paint(page,'나. 접어 펼침 · '+tag,B_HTML);await shot(page,`b-${tag}`);
  await paint(page,'다. 카드 · '+tag,C_HTML);await shot(page,`c-${tag}`);
  await paint(page,'가. 편집 중(끌기·/ 하위 노트) · '+tag,EDIT_HTML);await shot(page,`a-edit-${tag}`);
 }
});
