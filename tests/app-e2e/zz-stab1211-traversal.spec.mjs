import {test,expect} from '@playwright/test';
// STAB-1211 진단 전용(merge 금지, #4112): CI 러너의 Chromium에서, 페이지 안 약속을 기다리는 page.evaluate 도중에
// 같은 문서 안 기록 이동(history.back → popstate)이 끝나면 evaluate가 깨지는지 본다. 앱 화면은 쓰지 않는다.
const BASE=process.env.APP_E2E_ORIGIN||'http://127.0.0.1:8123';
for(const n of [1,2,3,4,5])test(`같은 문서 뒤로가기 도중 evaluate ${n}`,async({page})=>{
  await page.goto(BASE+'/404.html');
  const out=[];
  for(let i=0;i<20;i++){
    await page.evaluate(()=>history.pushState({a:1},'',location.href));
    // A: evaluate 안에서 뒤로가기를 걸고 popstate 뒤까지 기다린다.
    try{await page.evaluate(()=>new Promise(r=>{history.back();addEventListener('popstate',()=>setTimeout(()=>r(1),20),{once:true})}));out.push('A ok')}catch(e){out.push('A '+e.message.split('\n')[0])}
    await page.evaluate(()=>history.pushState({b:1},'',location.href));
    // B: 앞 evaluate에서 뒤로가기만 걸고(앱의 창 닫기처럼), 바로 다음 evaluate가 약속을 기다리는 동안 이동이 끝난다.
    await page.evaluate(()=>{history.back()});
    try{await page.evaluate(()=>new Promise(r=>setTimeout(()=>r(1),30)));out.push('B ok')}catch(e){out.push('B '+e.message.split('\n')[0])}
  }
  const bad=out.filter(x=>!x.endsWith(' ok'));
  console.log('TRAVERSAL',n,JSON.stringify({total:out.length,bad:bad.length,first:bad[0]||null}));
  expect(bad).toEqual([]);
});
