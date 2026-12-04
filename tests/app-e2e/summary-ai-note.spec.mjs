// SUMMARY-자료요약노트 ④: 자료 ⋯ [요약 받기] — 서버가 노트를 쓴다. 수정한 AI 요약이 있으면 먼저 묻고(취소가 기본), 안 고친 것·직접 쓴 것은 묻지 않는다.
// 시작 알림 → 끝나면 알림(만드는 중 줄은 자료실에 없고 노트 [자료 요약] 폴더 안에만 — summary-making-line.spec.mjs). 가짜 서버만(자료실 가짜 서버 + 노트·작업 표·document-actions). 폰 412·PC 1280.
import {test,expect} from '@playwright/test';
import {expandLibraryTree} from './helpers/library-tree.mjs';
import {bootLibrary,libDoc,libFolder,press,SB} from './helpers/library-folder-server.mjs';

const D1='c2000000-0000-4000-8000-0000000000a1';
const FOLDERS=[libFolder('fa','top-a',{name:'가상 A'})];
const ITEMS=[{document_id:D1,folder_id:'fa'}];
const fine=page=>page.evaluate(()=>matchMedia('(hover:hover) and (pointer:fine)').matches);
const docMenu=(page,id)=>page.locator(`#documentList [data-lu-menu="${id}"], #documentList .lu-row[data-lu-document="${id}"]:not(:has([data-lu-menu]))`);
async function openAt(page,loc,width){if(await fine(page))await loc.click({button:'right'});else await press(page,loc,width)}

// 노트 표 가짜: 이 자료를 원문으로 가진 요약 노트(읽기만). 글 지문은 앱 모델과 같은 값을 쓴다.
async function aiNote(raw,{by='ai',edited=false}={}){
  const {noteSig}=await import('../../app/summary-note-model.mjs');
  return {id:'e2000000-0000-4000-8000-0000000000e1',raw_text:edited?raw+' (고침)':raw,updated_at:'2026-12-03T01:00:00Z',metadata:{markdown:true,summary:{by,doc:D1,...(by==='ai'?{sig:noteSig(raw)}:{})}}};
}
async function boot(page,width,notes){
  const {s,errors}=await bootLibrary(page,width,{folders:FOLDERS,items:ITEMS,docs:[libDoc(D1,'top-a',{file_id:'FILE_abcdefghij',file_name:'예시 개정안.pdf',title:'예시 개정안'})]});
  const seen={starts:[],steps:[],jobs:[{id:'d2000000-0000-4000-8000-0000000000b1',document_id:D1,status:'running',stage:'chunk',step_no:1,step_total:3,updated_at:new Date().toISOString(),lease_until:new Date(Date.now()+60000).toISOString()}],ended:null};
  await page.route(`${SB}/rest/v1/app_notes?**`,r=>{const u=new URL(r.request().url());return u.searchParams.get('metadata->summary->>doc')?r.fulfill({json:notes}):r.fallback()});
  await page.route(`${SB}/rest/v1/app_document_briefs?**`,r=>{
    const u=new URL(r.request().url());
    if(u.searchParams.get('status')?.startsWith('in.'))return r.fulfill({json:seen.ended?[]:seen.jobs});
    return r.fulfill({json:seen.ended?[{id:seen.jobs[0].id,document_id:D1,status:seen.ended.status,error_code:seen.ended.code??null}]:[]});
  });
  await page.route(`${SB}/functions/v1/document-actions`,r=>{
    const b=r.request().postDataJSON()||{};
    if(b.action==='brief-start'){seen.starts.push(b);return r.fulfill({json:{ok:true,brief:seen.jobs[0]}})}
    if(b.action==='brief-step'){seen.steps.push(b);return r.fulfill({json:{ok:true}})}
    return r.fallback();
  });
  await expandLibraryTree(page);
  return {seen,errors};
}
const getBtn=(page)=>page.locator('#luMorePanel [data-lu-ai-summary]');

for(const width of [412,1280])test.describe(`요약 받기 ${width}`,()=>{
  test.use({hasTouch:width<761});

  test('처음 받기: 묻지 않고 시작 → 만드는 중 1건 줄 → 끝나면 알림·줄 사라짐 · 보낸 값은 자료 id뿐',async({page})=>{
    const {seen,errors}=await boot(page,width,[]);
    await openAt(page,docMenu(page,D1),width);
    await expect(getBtn(page)).toHaveText('요약 받기');
    await press(page,getBtn(page),width);
    await expect.poll(()=>seen.starts.length).toBe(1);
    expect(seen.starts[0]).toEqual({action:'brief-start',document_id:D1});
    await expect(page.locator('.kptu-notice-text')).toContainText('요약을 만들고 있어요');
    // 만드는 중 줄은 자료실에 없다(노트 [자료 요약] 폴더 안 맨 위에만 — summary-making-line.spec.mjs).
    await expect(page.locator('#libraryListCard [data-summary-making]')).toHaveCount(0);
    seen.ended={status:'done'};
    await expect(page.locator('.kptu-notice-text')).toContainText('요약 노트가 만들어졌어요 — 예시 개정안',{timeout:15000});
    expect(errors).toEqual([]);
  });

  test('못 만들면 이유 한 줄(노트 없음) · 줄 사라짐',async({page})=>{
    const {seen,errors}=await boot(page,width,[]);
    await openAt(page,docMenu(page,D1),width);await press(page,getBtn(page),width);
    await expect.poll(()=>seen.starts.length).toBe(1);
    seen.ended={status:'failed',code:'note_failed'};
    await expect(page.locator('.kptu-notice-text')).toContainText('요약 노트를 만들지 못했어요',{timeout:15000});
    await expect(page.locator('#libraryListCard [data-summary-making]')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  for(const [label,mk] of [['안 수정한 AI 요약',()=>aiNote('AI가 쓴 글')],['직접 쓴 요약',()=>aiNote('내가 쓴 글',{by:'user'})]])
  test(`${label}은 묻지 않고 바로 시작(redo 없음)`,async({page})=>{
    const {seen}=await boot(page,width,[await mk()]);
    await openAt(page,docMenu(page,D1),width);await press(page,getBtn(page),width);
    await expect.poll(()=>seen.starts.length).toBe(1);
    expect(seen.starts[0]).toEqual({action:'brief-start',document_id:D1});
    await expect(page.locator('[role="alertdialog"]:has-text("수정한 요약이 있어요")')).toHaveCount(0);
  });

  test('수정한 AI 요약: 먼저 묻는다 — [취소]·닫기는 아무것도 안 함, [새 노트로 만들기]=new, [덮어쓰기]=overwrite',async({page})=>{
    const {seen,errors}=await boot(page,width,[await aiNote('AI가 쓴 글',{edited:true})]);
    const ask=page.locator('[role="alertdialog"]:has-text("수정한 요약이 있어요")');
    // 1) 취소
    await openAt(page,docMenu(page,D1),width);await press(page,getBtn(page),width);
    await expect(ask).toBeVisible();
    await expect(ask.getByRole('button',{name:'새 노트로 만들기'})).toBeVisible();
    await expect(ask.getByRole('button',{name:'덮어쓰기'})).toBeVisible();
    const box=await ask.boundingBox();expect(box.x).toBeGreaterThanOrEqual(0);expect(box.x+box.width).toBeLessThanOrEqual(width+1);
    await press(page,ask.getByRole('button',{name:'취소'}),width);
    await expect(ask).toBeHidden();
    expect(seen.starts).toEqual([]);
    // 2) Esc로 닫기도 취소
    await openAt(page,docMenu(page,D1),width);await press(page,getBtn(page),width);
    await expect(ask).toBeVisible();await page.keyboard.press('Escape');await expect(ask).toBeHidden();
    expect(seen.starts).toEqual([]);
    // 3) 새 노트로 만들기
    await openAt(page,docMenu(page,D1),width);await press(page,getBtn(page),width);
    await press(page,ask.getByRole('button',{name:'새 노트로 만들기'}),width);
    await expect.poll(()=>seen.starts.length).toBe(1);
    expect(seen.starts[0]).toEqual({action:'brief-start',document_id:D1,redo:'new'});
    expect(errors).toEqual([]);
  });

  test('수정한 AI 요약: [덮어쓰기]를 고르면 redo=overwrite',async({page})=>{
    const {seen,errors}=await boot(page,width,[await aiNote('AI가 쓴 글',{edited:true})]);
    const ask=page.locator('[role="alertdialog"]:has-text("수정한 요약이 있어요")');
    await openAt(page,docMenu(page,D1),width);await press(page,getBtn(page),width);
    await expect(ask).toBeVisible();
    await expect(ask.getByRole('button',{name:'덮어쓰기'})).toBeVisible();
    await press(page,ask.getByRole('button',{name:'덮어쓰기'}),width);
    await expect.poll(()=>seen.starts.length).toBe(1);
    expect(seen.starts[0]).toEqual({action:'brief-start',document_id:D1,redo:'overwrite'});
    expect(errors).toEqual([]);
  });
});
