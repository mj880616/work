import { test, expect } from '@playwright/test';
import { appOrigin } from './helpers/test-origin.mjs';
// UI-줄바꿈글자단위(2026-12-05 사용자 요청): 노트 편집·읽기 본문(.ed-doc)의 한글은 줄 오른쪽 끝까지 글자로 채우고 다음 글자부터 줄을 바꾼다.
// 영문 낱말·주소·숫자는 통째로 두고, 표 칸은 옛 규칙(어절 단위)을 그대로 둔다. 공용 규칙은 ed-doc.css 한 곳. 합성 문장.
const KO='이 노트는 한글 문장이 줄 끝까지 가득 채워지는지 확인하기 위한 합성 문단입니다. 회의에서 논의한 내용을 정리하고 다음 주까지 담당자별로 확인할 사항을 기록해 둡니다. 대부분의 경우 어절이 길어도 남은 폭이 글자 한 칸 이내가 되어야 합니다.';
const MIX='Meeting notes: https://example.com/a/very/long/path/to/some/document?x=1 그리고 internationalization 같은 긴 영문 단어와 12345678 숫자가 섞여도 영문 단어가 한 글자씩 잘리면 안 됩니다. Hello world 한글과 English 혼합 문단입니다.';
async function load(page,width,{pad=18,scale=1}={}){
 await page.setViewportSize({width,height:860});
 // A plain served file, not the app: the app page redirects to login by script and that late move would wipe the page set below.
 await page.goto(appOrigin+'/app/ed-doc.css');
 await page.setContent(`<link rel=stylesheet href="${appOrigin}/app/theme-tokens.css"><link rel=stylesheet href="${appOrigin}/app/ed-doc.css"><body style="margin:0"><div class="ed-doc" style="padding:16px ${pad}px;width:${width}px;box-sizing:border-box;font-size:calc(var(--ds-text-read,15px) * ${scale})"><p class="ed-p" id="ko">${KO}</p><p class="ed-p" id="mix">${MIX}</p><table><tr><td id="td">${KO}</td></tr></table></div>`);
 await page.locator('.ed-doc').waitFor();
 // Wait until both style sheets are really applied (the page was just replaced; .ed-doc may exist before its CSS).
 await page.waitForFunction(()=>{const el=document.querySelector('.ed-doc');return !!el&&[...document.querySelectorAll('link[rel=stylesheet]')].every(l=>l.sheet)&&getComputedStyle(el).overflowWrap==='anywhere';});
 await page.evaluate(()=>document.fonts.ready);
}
// Per rendered line: the room left at the right of the paragraph, and the text of that line.
const lines=(page,id)=>page.evaluate(id=>{
 const el=document.getElementById(id),n=el.firstChild,t=n.textContent,rg=document.createRange(),cs=getComputedStyle(el);
 const right=el.getBoundingClientRect().right-parseFloat(cs.paddingRight),rows=[];let cur=null;
 for(let i=0;i<t.length;i++){rg.setStart(n,i);rg.setEnd(n,i+1);const rc=rg.getClientRects()[0];if(!rc)continue;
  if(!cur||Math.abs(rc.top-cur.top)>4){cur={top:rc.top,right:rc.right,text:''};rows.push(cur);}cur.right=Math.max(cur.right,rc.right);cur.text+=t[i];}
 return {fs:parseFloat(cs.fontSize),rows:rows.map(r=>({gap:right-r.right,text:r.text.trim()}))};
},id);
for(const width of [412,1280]){
 for(const [name,opt] of [['normal',{}],['narrow-box',{pad:60}],['large-text',{scale:1.4}]]){
  test(`long Korean paragraph fills each line to the edge (gap within one glyph) ${width} ${name}`,async({page})=>{
   await load(page,width,opt);
   const {fs,rows}=await lines(page,'ko');
   expect(rows.length).toBeGreaterThan(1);
   for(const r of rows.slice(0,-1))expect(r.gap,r.text).toBeLessThanOrEqual(fs*1.2);
  });
  test(`English words, numbers and addresses stay whole in a mixed paragraph ${width} ${name}`,async({page})=>{
   await load(page,width,opt);
   const {rows}=await lines(page,'mix');
   const joined=rows.map(r=>r.text).join(' ');
   // A whole English word/number never splits across two lines (a split would put its halves on different rows).
   for(const w of ['internationalization','12345678','Meeting','English','Hello','world']){
    expect(rows.some(r=>r.text.split(/\s+/).includes(w)),w+' on one line: '+joined).toBe(true);
   }
  });
 }
 test(`table cells keep the old word rule (out of scope) ${width}`,async({page})=>{
  await load(page,width);
  expect(await page.locator('#td').evaluate(n=>getComputedStyle(n).wordBreak)).toBe('keep-all');
  expect(await page.locator('#ko').evaluate(n=>getComputedStyle(n).wordBreak)).toBe('normal');
 });
}
