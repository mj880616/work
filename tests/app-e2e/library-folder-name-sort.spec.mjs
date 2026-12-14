import {test,expect} from '@playwright/test';
import {bootLibrary,libFolder,menuButton,folderMenuItem,press} from './helpers/library-folder-server.mjs';
// FOLDSORT112: 업무 자료 폴더 ⋯ → [이름 순으로 정리]. 그 폴더 바로 안의 하위 폴더만 자연 정렬('2차' < '10차'), 순서 칸(sort_order) 저장,
// 새로고침해도 그대로, '… · 되돌리기'로 직전 순서. 하위 폴더가 하나뿐이면 그 줄이 없다. 이름은 모두 가짜.
const FOLDERS=[
  libFolder('par','top-a',{name:'가상 묶음',sort_order:1024}),
  libFolder('k10','top-a',{name:'가상 10차',parent_id:'par',sort_order:1024}),
  libFolder('k2','top-a',{name:'가상 2차',parent_id:'par',sort_order:2048}),
  libFolder('k1','top-a',{name:'가상 1차',parent_id:'par',sort_order:3072}),
  libFolder('kz','top-a',{name:'가상 하나',parent_id:'par',sort_order:4096}),
  libFolder('deep','top-a',{name:'가상 안쪽',parent_id:'k10',sort_order:1024}),
  libFolder('deep2','top-a',{name:'가상 가',parent_id:'k10',sort_order:2048}),
  libFolder('solo','top-a',{name:'가상 하나뿐',sort_order:2048}),
  libFolder('only','top-a',{name:'가상 혼자',parent_id:'solo',sort_order:1024}),
];
const kids=(s,pid)=>s.folders.filter(f=>f.parent_id===pid).sort((a,b)=>a.sort_order-b.sort_order).map(f=>f.id);
const line=page=>page.locator('#libraryFolderStatusLine');

for(const width of [1280,412])test.describe(`자료실 폴더 이름 순 정리 ${width}`,()=>{
  test.use({hasTouch:width<761});
  test(`메뉴 줄 → 자연 정렬 저장 → 새로고침 유지 → 되돌리기, 하위의 하위는 그대로 ${width}`,async({page})=>{
    const {s,errors}=await bootLibrary(page,width,{folders:FOLDERS,group:'폴더'});
    expect(kids(s,'par')).toEqual(['k10','k2','k1','kz']);
    const deepBefore=JSON.stringify(s.folders.filter(f=>f.parent_id==='k10'));
    await press(page,menuButton(page,'f:par'),width);
    const items=await page.locator('#luFolderMenu button').allInnerTexts();
    const i=items.findIndex(t=>t.includes('색 선택…'));expect(items[i+1].trim()).toBe('이름 순으로 정리');
    const n0=s.writes.length;
    await press(page,folderMenuItem(page,'이름 순으로 정리'),width);
    await expect.poll(()=>kids(s,'par')).toEqual(['k1','k2','k10','kz']);
    await expect(line(page)).toContainText('이름 순으로 정리했어요');
    expect(s.writes.slice(n0).every(w=>w.method==='PATCH'&&Object.keys(w.body).join()==='sort_order')).toBe(true);
    expect(JSON.stringify(s.folders.filter(f=>f.parent_id==='k10'))).toBe(deepBefore);
    // 새로고침해도 그대로(서버 값).
    await page.reload();await page.waitForFunction(()=>window.KPTUViewLoader?.isLoaded('library'));
    if((await page.locator('#libraryGroupBy').inputValue())!=='folder')await page.locator('#libraryGroupBy').selectOption({label:'폴더'});
    expect(kids(s,'par')).toEqual(['k1','k2','k10','kz']);
    // 이미 이름 순이면 저장하지 않고 한 줄만.
    await expect(menuButton(page,'f:par')).toBeVisible();
    await press(page,menuButton(page,'f:par'),width);const n1=s.writes.length;
    await press(page,folderMenuItem(page,'이름 순으로 정리'),width);
    await expect(line(page)).toContainText('이미 이름 순이에요');expect(s.writes.length).toBe(n1);
    expect(errors).toEqual([]);
  });

  test(`되돌리기: 직전 순서로 ${width}`,async({page})=>{
    const {s,errors}=await bootLibrary(page,width,{folders:FOLDERS,group:'폴더'});
    await press(page,menuButton(page,'f:par'),width);await press(page,folderMenuItem(page,'이름 순으로 정리'),width);
    await expect.poll(()=>kids(s,'par')).toEqual(['k1','k2','k10','kz']);
    await line(page).locator('.lu-undo').click();await expect(line(page)).toContainText('되돌렸어요');
    await expect.poll(()=>kids(s,'par')).toEqual(['k10','k2','k1','kz']);
    expect(errors).toEqual([]);
  });

  test(`하위 폴더가 하나뿐이면 메뉴에 그 줄이 없다 ${width}`,async({page})=>{
    await bootLibrary(page,width,{folders:FOLDERS,group:'폴더'});
    await press(page,menuButton(page,'f:solo'),width);
    await expect(page.locator('#luFolderMenu')).toBeVisible();
    await expect(folderMenuItem(page,'이름 순으로 정리')).toHaveCount(0);
  });
});
