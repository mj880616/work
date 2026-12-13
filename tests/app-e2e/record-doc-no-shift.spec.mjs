// STAB108: 사업 보고 입력 창의 글 칸(결과 원문·특이사항)은 편집기가 뜨기 전 자리와 뜬 뒤 높이가 같다 — 편집기가 늦게 떠도 창 높이·내려 본 자리가 바뀌지 않는다
// (AGENTS.md 4절 '화면은 열 때 한 번에 최종 모양'). 옛 자리(7em)는 9px 모자라 늦게 뜨면 창이 길어지고 안쪽 스크롤 칸이 새로 생겨 keep-open-on-resume 시험이 흔들렸다.
// 편집기 프로그램을 일부러 늦춰 '뜨기 전'을 확실히 잡는다.
import {test,expect} from '@playwright/test';
import {openHome} from './helpers/home-entry.mjs';

test('사업 보고 입력 창: 글 칸 편집기가 늦게 떠도 높이가 같다',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.route(/\/app\/ed-editor\.js/,async route=>{await new Promise(r=>setTimeout(r,1500));await route.continue();});
  await openHome(page);
  await page.locator('#appView>.app-topline [data-quick-add]').evaluate(b=>b.click());
  await page.locator('#toplineAddMenu [data-topline-add="report"]').evaluate(b=>b.click());
  await page.locator('#reportKindSheet [data-sheet-value="meeting"]').click();
  await expect(page.locator('#meetingModal')).toBeVisible();
  const ids=['meetingTranscriptDoc','meetingNotesDoc'];
  const heights=()=>page.evaluate(ids=>ids.map(id=>{const e=document.getElementById(id);return e?{ready:!!e.dataset.recordDocReady,h:e.getBoundingClientRect().height}:null}),ids);
  // 칸 자리는 붙었는데 편집기는 아직인 때.
  await expect.poll(async()=>(await heights()).every(x=>x&&!x.ready),{timeout:10000}).toBe(true);
  const before=await heights();
  await expect(page.locator('#meetingTranscriptDoc[data-record-doc-ready]')).toBeVisible({timeout:15000});
  await expect(page.locator('#meetingNotesDoc[data-record-doc-ready]')).toBeVisible({timeout:15000});
  const after=await heights();
  expect(after.map(x=>x.h),'편집기가 뜬 뒤에도 칸 높이가 그대로다').toEqual(before.map(x=>x.h));
});
