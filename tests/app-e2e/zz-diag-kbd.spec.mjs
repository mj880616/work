import {test,expect} from '@playwright/test';
import {openHome} from './helpers/home-entry.mjs';
// UI-자판가림(2026-10-31 명진 결정): 폰에서 칸을 누르면 그 칸이 자판 위 보이는 자리에 오고, 화면 아래에 붙은 줄
// (홈 빠른 입력·[업데이트|할 일]·동그란 [+]·전환 줄·저장 줄·아래 탭)이 그 칸을 덮지 않는다. 자판을 내리면 줄이 돌아온다.
// 규칙은 한 곳(app/accessibility-dialog.js 감지·올리기, app/ui-standard.css UI-자판가림 숨김 목록).
// 자판은 두 가지로 흉내 낸다: 앱(interactive-widget=resizes-content)처럼 화면 높이가 줄어드는 것, 화면 위만 덮는 것.
test.use({hasTouch:true,timezoneId:'Asia/Seoul'});
const KB=330;

async function boot(page,width,height,query=''){
 await page.setViewportSize({width,height});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await openHome(page,{query});
 return errors;
}
// 앱의 자판: 레이아웃이 줄어든다(폰 앱·삼성 인터넷).
const resizeKeyboard=(page,width,height,open)=>page.setViewportSize({width,height:open?height-KB:height});
// 화면 위만 덮는 자판.
const overlayKeyboard=(page,open)=>page.evaluate(([open,kb])=>{if(open)Object.defineProperty(window.visualViewport,'height',{configurable:true,value:innerHeight-kb});else delete window.visualViewport.height;visualViewport.dispatchEvent(new Event('resize'));},[open,KB]);

// 지금 쓰는 칸이 보이는 자리(자판 위)에 있고, 그 칸을 품지 않은 붙박이(fixed/sticky)와 겹치지 않는지.
function coverCheck(){
 const field=document.activeElement,vv=window.visualViewport;
 const top=vv?vv.offsetTop:0,bottom=top+(vv?vv.height:innerHeight),r=field.getBoundingClientRect();
 const tall=r.height>bottom-top-60;
 const visible=tall?(r.top<bottom-20&&r.bottom>top+20):(r.top>=top-1&&r.bottom<=bottom+1);
 const seen={top:Math.max(r.top,top),bottom:Math.min(r.bottom,bottom)};
 const blockers=[];
 for(const el of document.querySelectorAll('body *')){
  const cs=getComputedStyle(el);
  if(cs.position!=='fixed'&&cs.position!=='sticky')continue;
  if(el.contains(field)||field.contains(el)||cs.pointerEvents==='none')continue;
  if(!el.checkVisibility({visibilityProperty:true,opacityProperty:true}))continue;
  const b=el.getBoundingClientRect();if(!b.width||!b.height)continue;
  const h=Math.min(b.bottom,seen.bottom)-Math.max(b.top,seen.top),w=Math.min(b.right,r.right)-Math.max(b.left,r.left);
  if(h>2&&w>2)blockers.push((el.id?'#'+el.id:el.tagName.toLowerCase())+'.'+[...el.classList].join('.'));
 }
 const name=field.id||field.getAttribute('aria-label')||field.getAttribute('placeholder')||field.className||field.tagName;
 return {name:String(name).slice(0,60),visible,blockers,marked:field.hasAttribute('data-keyboard-field'),rect:[Math.round(r.top),Math.round(r.bottom)],view:[Math.round(top),Math.round(bottom)]};
}
// 보이는 화면(또는 열린 팝업) 안의 칸들. 숨은 칸·한글 상자(iframe)는 뺀다.
const FIELDS='input:not([type=button]):not([type=submit]):not([type=reset]):not([type=checkbox]):not([type=radio]):not([type=file]):not([type=range]):not([type=color]):not([type=hidden]):not([disabled]),textarea:not([disabled]),[contenteditable="true"]';
async function sweep(page,scope,limit=10){
 const count=await page.evaluate(([scope,sel])=>{
  const root=document.querySelector(scope);if(!root)return 0;
  const list=[...root.querySelectorAll(sel)].filter(el=>el.checkVisibility({visibilityProperty:true})&&el.getClientRects().length);
  list.forEach((el,i)=>el.setAttribute('data-kb-sweep',String(i)));
  return list.length;
 },[scope,FIELDS]);
 const results=[];
 for(let i=0;i<Math.min(count,limit);i++){
  // 손가락으로 누른 것처럼 초점만 옮긴다(브라우저 스스로의 스크롤 없이: 올리기는 앱 규칙이 한다).
  const ok=await page.evaluate(i=>{const el=document.querySelector(`[data-kb-sweep="${i}"]`);if(!el||!el.checkVisibility())return false;el.focus({preventScroll:true});return document.activeElement===el;},i);
  if(!ok)continue;
  await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  results.push(await page.evaluate(coverCheck));
 }
 await page.evaluate(()=>document.querySelectorAll('[data-kb-sweep]').forEach(el=>el.removeAttribute('data-kb-sweep')));
 return results;
}
const bad=results=>results.filter(r=>!r.visible||r.blockers.length||!r.marked);


const INIT=()=>{const t0=performance.now();const L=window.__kb=[];const s=()=>[Math.round(performance.now()-t0),innerHeight,Math.round(visualViewport.height),Math.round(scrollY),document.scrollingElement.scrollHeight];
 addEventListener('resize',()=>L.push(['win-resize',...s()]),true);
 visualViewport.addEventListener('resize',()=>L.push(['vv-resize',...s()]));
 addEventListener('scroll',()=>L.push(['scroll',...s()]),true);
 const siv=Element.prototype.scrollIntoView;Element.prototype.scrollIntoView=function(o){L.push(['sIV-before',...s(),JSON.stringify(o),this.style.scrollMarginTop,this.style.scrollMarginBottom,Math.round(this.getBoundingClientRect().top),Math.round(this.getBoundingClientRect().bottom)]);const r=siv.call(this,o);L.push(['sIV-after',...s()]);return r;};
 const sb=Element.prototype.scrollBy;Element.prototype.scrollBy=function(...a){L.push(['scrollBy',...s(),JSON.stringify(a)]);return sb.apply(this,a);};
 const st=window.scrollTo;window.scrollTo=function(...a){L.push(['scrollTo',...s(),JSON.stringify(a),new Error().stack.split('\n').slice(2,4).join('|')]);return st.apply(this,a);};
 new MutationObserver(m=>{const cls=document.body.classList.contains('kptu-mobile-keyboard');if(cls!==window.__c){window.__c=cls;L.push(['kbclass',cls,...s()]);}}).observe(document.documentElement,{subtree:true,attributes:true,attributeFilter:['class']});
};
for(let rep=0;rep<15;rep++)test(`DIAG 홈 412 ${rep}`,async({page})=>{
 await page.addInitScript(INIT);
 const width=412,height=915;
 await boot(page,width,height);
 const field=page.locator('#homeView [data-journal-input]');
 await expect(field).toBeVisible();
 await page.evaluate(()=>{window.__kb.length=0;});
 const pre=await field.evaluate(el=>{const r=el.getBoundingClientRect();scrollBy(0,r.top-(innerHeight-90));el.focus({preventScroll:true});return [Math.round(r.top),Math.round(r.bottom),innerHeight,scrollY,document.scrollingElement.scrollHeight];});
 await resizeKeyboard(page,width,height,true);
 await expect(page.locator('body')).toHaveClass(/kptu-mobile-keyboard/);
 await expect(field).toHaveAttribute('data-keyboard-field','');
 const at=await page.evaluate(coverCheck);
 await page.waitForTimeout(500);
 const at2=await page.evaluate(coverCheck);
 const log=await page.evaluate(()=>window.__kb);
 console.log('DIAG',JSON.stringify({pre,at,at2,margin:at.view[1]-at.rect[1],log}));
});
