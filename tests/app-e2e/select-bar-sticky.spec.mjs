import {test,expect} from '@playwright/test';
import {readFileSync,readdirSync} from 'node:fs';
import {setup,openLibrary,manyDocs} from './helpers/library-multi-delete-scenario.mjs';
import {libraryTopMenu} from './helpers/library-tree.mjs';
// SELBAR112(사용자 2026-12-15 "꾹 눌러 선택 됐을 때 저 맨 위 메뉴가 틀고정되어야할듯"): 고르기 중 위 막대는 목록을 끝까지 내려도 화면 위(앱 머리 줄 밑)에 붙어 보이고 눌린다.
// 붙는 규칙은 공용 base-ui.css 한 곳(:where(#appView) .kptu-selbar). 화면마다 따로 쓰지 않는다. 새 막대 화면이 생기면 아래 STICKY_SCREENS에 한 줄 더한다.
const BASE=process.env.APP_E2E_ORIGIN||'http://127.0.0.1:8123';
// 맨 위 줄 아래 붙는 자리(PC = 줄 높이 + 간격, 폰 = 0)를 같은 변수로 잰다.
const stickTop=page=>page.evaluate(()=>{const p=document.createElement('div');p.style.cssText='position:fixed;left:0;top:var(--kptu-stick-top,0px);width:1px;height:1px';document.querySelector('#appView').append(p);const t=p.getBoundingClientRect().top;p.remove();return t});
const scrollAll=page=>page.evaluate(async()=>{
  window.scrollTo(0,1e7);
  for(const e of document.querySelectorAll('#libraryListCard, #libraryListCard *'))if(e.scrollHeight>e.clientHeight+2&&/auto|scroll/.test(getComputedStyle(e).overflowY))e.scrollTop=1e7;
  await new Promise(r=>setTimeout(r,250));
});
for(const width of [390,412,884,1280])test(`SELBAR112 업무 자료 ${width}: 고르기 중 목록을 끝까지 내려도 위 막대가 위에 붙어 보이고 눌린다`,async({page})=>{
  test.setTimeout(60000);
  await setup(page,width,{docs:manyDocs(240)});
  await openLibrary(page,BASE);
  await libraryTopMenu(page,'select');
  const bar=page.locator('#librarySelectBar');
  await expect(bar).toBeVisible();
  const top=await stickTop(page);
  await scrollAll(page);
  const r=await bar.boundingBox();
  // 위 줄 밑에 붙음(폰 0, PC 줄 아래) — 화면 밖으로 사라지지 않고, 위 줄 안으로 파고들지도 않는다.
  expect(r.y).toBeGreaterThanOrEqual(top-1);
  expect(r.y+r.height).toBeLessThanOrEqual(page.viewportSize().height);
  if(width<=760)expect(Math.abs(r.y-top)).toBeLessThanOrEqual(1); // 폰: 길게 내리면 정확히 맨 위에 붙는다
  // 하단바(폰)와 겹치지 않음
  const tabs=page.locator('#appView .mobile-tabs');
  if(width<=760&&await tabs.count()){const t=await tabs.first().boundingBox();if(t)expect(r.y+r.height).toBeLessThanOrEqual(t.y+1)}
  // 눌림: [전체 선택]이 가려지지 않고 실제로 먹는다.
  await page.locator('#librarySelectAll').click({trial:true});
  await page.locator('#librarySelectAll').click();
  await expect(page.locator('#librarySelectAll')).toHaveAttribute('aria-checked','true');
  // 고르기를 끝내면(전체 해제 뒤 막대가 숨겨지면) 자리를 차지하지 않는다 — 숨김 막대는 붙지도 않는다.
  await expect(bar).toHaveCSS('position','sticky');
});
// 구조 지킴: 붙기는 공용 규칙 한 곳. 화면 CSS가 고르기 막대에 position:sticky를 따로 쓰기 시작하면(화면마다 땜질) 실패한다. 파일 두 칸 화면(맨 위 줄 높이만큼 더 아래)만 예외.
test('SELBAR112 공용 규칙 한 곳: 화면 CSS가 막대 sticky를 따로 쓰지 않는다',()=>{
  const dir=new URL('../../app/',import.meta.url);
  const base=readFileSync(new URL('base-ui.css',dir),'utf8');
  expect(base).toMatch(/:where\(#appView\) \.kptu-selbar:not\(\[hidden\],\.tr-bar\)\{position:sticky;top:var\(--kptu-stick-top,0px\)/);
  const own=[];
  for(const f of readdirSync(dir).filter(n=>n.endsWith('.css')&&n!=='base-ui.css'))
    for(const line of readFileSync(new URL(f,dir),'utf8').split('\n'))
      if(/(select-bar|selbar|pickbar|photos-sel|fx-bar|lu-select)/.test(line.split('{')[0])&&/position:\s*sticky/.test(line)&&!/fx-split-scroll/.test(line))own.push(f+': '+line.trim().slice(0,100));
  expect(own).toEqual([]);
  // 막대 하나만 품은 자료실 상자는 붙을 곳이 없으니 상자를 없앤다(display:contents), 목록 카드는 스크롤 상자가 아니다(overflow:clip).
  const lib=readFileSync(new URL('library-upload.css',dir),'utf8');
  expect(lib).toMatch(/\.lu-select-row\{display:contents\}/);
  expect(lib).toMatch(/#libraryListCard\{padding:0;overflow:hidden;overflow:clip\}/);
});
