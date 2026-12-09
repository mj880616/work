import {test,expect} from '@playwright/test';
import {expandLibraryTree,libraryTopMenu} from './helpers/library-tree.mjs';
import {bootLibrary,libFolder,libDoc,press} from './helpers/library-folder-server.mjs';
import {treeEnter} from './helpers/tree-enter.mjs';
// LIB-같은시각그림묶기: 같은 시각(몇 초 안)에 붙여 넣은 그림 여러 장은 업무 자료 목록에서 한 줄(대표 = 첫 그림) + [그림 n]으로 묶고,
// [그림 n]을 누르면 풀어 보인다. 자료 행은 그대로(화면에서만 묶음). 따로 붙여 넣은 그림·한 장뿐인 그림은 묶지 않는다.
const FOLDERS=[libFolder('fa','top-a',{name:'가상 받는 곳',sort_order:1024}),libFolder('fb',null,{name:'가상 다른 폴더',sort_order:2048})];
const img=(id,at,extra={})=>libDoc(id,'top-a',{title:'붙여넣은 그림 '+id,file_name:'image-'+id+'.png',mime_type:'image/png',created_at:at,...extra});
const DOCS=[img('g-1','2026-12-09T01:00:00Z'),img('g-2','2026-12-09T01:00:03Z'),img('g-3','2026-12-09T01:00:05Z'),
  img('s-1','2026-12-09T03:00:00Z'),libDoc('p-1','top-a',{created_at:'2026-12-09T01:00:02Z'})];
const ITEMS=DOCS.map(d=>({document_id:d.id,folder_id:'fa'}));
const rowSel=id=>`#documentList [data-lu-document="${id}"]`;

for(const width of [412,1280])test.describe(`같은 시각 그림 묶기 ${width}`,()=>{
  test.use({hasTouch:width<761});
  test(`같은 시각 그림 3장은 한 줄 + [그림 3], 풀어 보기·다시 접기, 한 장뿐·그림 아닌 자료는 그대로 ${width}`,async({page})=>{
    const {errors}=await bootLibrary(page,width,{folders:FOLDERS,items:ITEMS,docs:DOCS,group:'폴더'});
    if(width>=600)await treeEnter(page.locator('#libraryFolderNav [data-lu-nav="fa"]'));else await expandLibraryTree(page);
    await expect(page.locator(rowSel('g-1'))).toBeVisible();
    await expect(page.locator(rowSel('g-2'))).toHaveCount(0);await expect(page.locator(rowSel('g-3'))).toHaveCount(0);
    // 따로 붙여 넣은 그림 한 장·그림 아닌 자료는 묶지 않는다.
    await expect(page.locator(rowSel('s-1'))).toBeVisible();await expect(page.locator(rowSel('p-1'))).toBeVisible();
    await expect(page.locator('#documentList [data-lu-twin="s-1"],#documentList [data-lu-twin="p-1"]')).toHaveCount(0);
    const set=page.locator('#documentList [data-lu-twin="g-1"]');
    await expect(set).toHaveText('그림 3');await expect(set).toHaveAttribute('aria-expanded','false');
    await expect(set).toHaveAttribute('aria-label','같은 시각 그림 3장 펼치기');
    await press(page,set,width);
    for(const id of ['g-2','g-3']){await expect(page.locator(rowSel(id))).toBeVisible();await expect(page.locator(rowSel(id))).toHaveClass(/lu-row-twin/)}
    await expect(page.locator('#documentList [data-lu-twin="g-1"]')).toHaveAttribute('aria-expanded','true');
    await expect(page.locator('#libraryView')).toBeVisible(); // 묶음 단추는 펼치기만(자료를 열지 않음)
    await press(page,page.locator('#documentList [data-lu-twin="g-1"]'),width);
    await expect(page.locator(rowSel('g-2'))).toHaveCount(0);
    // 접힌 묶음 줄을 고르면 묶음 안 그림 모두.
    await libraryTopMenu(page,'select',{tap:width<761});
    await page.locator('[data-lu-pick="g-1"]').check();
    await expect(page.locator('#librarySelectCount')).toHaveText('3개 선택됨 — 접힌 2개 포함');
    expect(errors).toEqual([]);
  });
});

test('PC 1280: 접힌 그림 묶음 줄을 끌어 다른 폴더로 옮기면 묶음 안 그림 모두 함께 옮겨진다',async({page})=>{
  const {s,errors}=await bootLibrary(page,1280,{folders:FOLDERS,items:ITEMS,docs:DOCS,group:'폴더'});
  await treeEnter(page.locator('#libraryFolderNav [data-lu-nav="fa"]'));await expect(page.locator(rowSel('g-1'))).toBeVisible();
  await page.evaluate(()=>{
    const src=document.querySelector('#documentList [data-lu-document="g-1"]'),dst=document.querySelector('#libraryFolderNav [data-lu-nav="fb"]'),dt=new DataTransfer(),r=dst.getBoundingClientRect();
    const x=r.left+r.width/2,y=r.top+r.height/2;
    src.dispatchEvent(new DragEvent('dragstart',{bubbles:true,cancelable:true,dataTransfer:dt}));
    dst.dispatchEvent(new DragEvent('dragover',{bubbles:true,cancelable:true,dataTransfer:dt,clientX:x,clientY:y}));
    dst.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:dt,clientX:x,clientY:y}));
    src.dispatchEvent(new DragEvent('dragend',{bubbles:true,dataTransfer:dt}));
  });
  await expect.poll(()=>s.items.filter(x=>x.folder_id==='fb').map(x=>x.document_id).sort()).toEqual(['g-1','g-2','g-3']);
  expect(errors).toEqual([]);
});
