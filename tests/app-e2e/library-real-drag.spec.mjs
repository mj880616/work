import {test,expect} from '@playwright/test';
import {bootLibrary} from './helpers/library-folder-server.mjs';
import {treeEnter} from './helpers/tree-enter.mjs';
import {LA,LB,LB1,N1,FOLDERS,DOCS,ITEMS,noteServer} from './helpers/library-notes-server.mjs';
// DRAGREG112(2026-12-15 사용자: 업무 자료에서 파일·폴더 끌어 옮기기가 안 된다): 실제 입력으로 끈다.
// 원인(사실): 지금까지의 업무 자료 끌기 시험은 모두 DragEvent를 손으로 만들어 dispatchEvent로 보냈다(library-folder-drag 등).
// 그러면 브라우저가 끌기를 시작할지 정하는 단계 — 줄의 draggable 표시, 누른 자리가 잡는 곳(아이콘·이름 글자)인지,
// mousedown 기본 동작을 막는 다른 부품(끌어 고르기 marquee-select.js), 덮인 칸(elementFromPoint) — 를 건너뛰어, 그 단계가 깨져도 시험은 통과했다.
// 이 파일은 마우스 누르기·움직이기·떼기(PC, 브라우저가 진짜 HTML 끌기를 만든다)와 손가락 길게 눌러 끌기(폰·폴드, CDP 터치)로
// '업무 메모' 노트가 섞인 실제 화면(한 칸 탐색기·두 칸·폰 나무)에서 파일·폴더를 옮기고 서버에 쓴 것까지 본다. 이름은 모두 지어낸 것이다.
const boot=async(page,width,{two=false}={})=>{
  const r=await bootLibrary(page,width,{folders:FOLDERS,items:ITEMS,docs:DOCS,init:{viewPrefs:two?null:{library_two:false}},before:noteServer()});
  await page.locator('#libraryGroupBy').selectOption({label:'폴더'});
  await expect(page.locator(`#documentList [data-lu-nav="${LA}"], #documentList details[data-lu-node="f:${LA}"], #libraryFolderNav [data-lu-nav="${LA}"]`).first()).toBeAttached(); // 폴더 묶기 화면(노트는 폴더 읽기와 함께 받은 뒤 한 번에 그림)
  return r;
};
const line=page=>page.locator('#libraryFolderStatusLine');
const itemOf=(s,id)=>s.items.find(x=>x.document_id===id)?.folder_id||null;
const parentOf=(s,id)=>s.folders.find(x=>x.id===id)?.parent_id||null;
// 잡는 곳(STD-끌기시작: 아이콘 + 이름 글자 위) — 이름 글자가 그려진 자리의 왼쪽 안.
const gripPoint=loc=>loc.evaluate(row=>{
  const el=row.querySelector('.lu-row-title,.lu-node-name,.ft-name')||row,r=document.createRange();r.selectNodeContents(el);
  const b=r.getBoundingClientRect(),box=b.width?b:el.getBoundingClientRect();return {x:box.left+Math.min(8,box.width/2),y:box.top+box.height/2};
});
const centerOf=async loc=>{const b=await loc.boundingBox();return {x:b.x+b.width/2,y:b.y+b.height/2}};
async function mouseDrag(page,from,to){
  await from.scrollIntoViewIfNeeded();
  const a=await gripPoint(from),b=await centerOf(to);
  await page.mouse.move(a.x,a.y);await page.mouse.down();
  for(let i=1;i<=8;i++)await page.mouse.move(a.x+(b.x-a.x)*i/8,a.y+(b.y-a.y)*i/8);
  await page.mouse.up();
}
const touch=(cdp,type,pts)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:pts.map((p,i)=>({x:p.x,y:p.y,id:i}))});
async function holdDrag(page,cdp,from,to){
  await from.scrollIntoViewIfNeeded();
  const a=await gripPoint(from);
  await touch(cdp,'touchStart',[a]);await page.waitForTimeout(650);
  await expect(page.locator('.lu-grabbed')).toHaveCount(1);
  const b=await centerOf(to);
  for(const f of [0.25,0.5,0.75,1])await touch(cdp,'touchMove',[{x:a.x+(b.x-a.x)*f,y:a.y+(b.y-a.y)*f}]);
  await expect(to).toHaveClass(/lu-drop-into/);
  await touch(cdp,'touchEnd',[]);
}

test.describe('PC 1280 마우스 실제 끌기(노트가 섞인 업무 자료)',()=>{
  const nav=id=>`#libraryFolderNav [data-lu-nav="${id}"]`;
  test('한 칸 탐색기: 폴더 안 파일을 왼쪽 나무 폴더로, 나무 폴더를 다른 폴더 안으로',async({page})=>{
    const {s,errors}=await boot(page,1280);
    await treeEnter(page.locator(nav(LA)));
    await expect(page.locator(`#documentList .lu-row[data-lu-note="${N1}"]`)).toBeVisible();
    await mouseDrag(page,page.locator('#documentList [data-lu-document="d-a1"]'),page.locator(nav(LB)));
    await expect.poll(()=>itemOf(s,'d-a1')).toBe(LB);
    await expect(line(page)).toContainText('옮겼어요');
    await mouseDrag(page,page.locator(nav(LB)),page.locator(nav(LA)));
    await expect.poll(()=>parentOf(s,LB)).toBe(LA);
    await expect(line(page)).toContainText('폴더를 옮겼어요');
    expect(errors).toEqual([]);
  });
  test('두 칸(처음 보기): 오른쪽 칸 파일을 왼쪽 칸 폴더로, 왼쪽 칸 폴더를 다른 폴더 안으로',async({page})=>{
    const {s,errors}=await boot(page,1280,{two:true});
    const pane=i=>`#documentList [data-lu-pane-i="${i}"]`;
    await expect(page.locator(`${pane(1)} [data-lu-nav="${LA}"]`)).toBeVisible();
    await page.locator(`${pane(1)} [data-lu-nav="${LA}"]`).click();
    await expect(page.locator(`${pane(1)} [data-lu-document="d-a1"]`)).toBeVisible();
    await expect(page.locator(`${pane(1)} .lu-row[data-lu-note="${N1}"]`)).toBeVisible(); // 노트가 섞인 칸
    await mouseDrag(page,page.locator(`${pane(1)} [data-lu-document="d-a1"]`),page.locator(`${pane(0)} [data-lu-nav="${LB}"]`));
    await expect.poll(()=>itemOf(s,'d-a1')).toBe(LB);
    await expect(line(page)).toContainText('옮겼어요');
    await mouseDrag(page,page.locator(`${pane(0)} [data-lu-nav="${LA}"]`),page.locator(`${pane(0)} [data-lu-nav="${LB}"]`));
    await expect.poll(()=>parentOf(s,LA)).toBe(LB);
    await expect(line(page)).toContainText('폴더를 옮겼어요');
    expect(errors).toEqual([]);
  });
});

test.describe('손가락 길게 눌러 끌기(노트가 섞인 업무 자료)',()=>{
  test.use({hasTouch:true});
  test('폰 412 나무: 펼친 폴더 안 파일을 다른 폴더로, 폴더 머리를 다른 폴더로',async({page})=>{
    const {s,errors}=await boot(page,412);
    const cdp=await page.context().newCDPSession(page);
    const head=id=>page.locator(`#documentList details[data-lu-node="f:${id}"] > summary`);
    await head(LA).click();await expect(page.locator(`#documentList details[data-lu-node="f:${LA}"]`)).toHaveAttribute('open','');
    await expect(page.locator(`#documentList .lu-row[data-lu-note="${N1}"]`)).toBeVisible(); // 노트가 섞인 폴더
    await holdDrag(page,cdp,page.locator('#documentList [data-lu-document="d-a1"]'),head(LB));
    await expect.poll(()=>itemOf(s,'d-a1')).toBe(LB);
    await expect(line(page)).toContainText('옮겼어요');
    await holdDrag(page,cdp,head(LA),head(LB));
    await expect.poll(()=>parentOf(s,LA)).toBe(LB);
    await expect(line(page)).toContainText('폴더를 옮겼어요');
    expect(errors).toEqual([]);
  });
  test('폴드 884 두 칸: 칸 폴더 줄을 같은 칸 다른 폴더로',async({page})=>{
    const {s,errors}=await boot(page,884,{two:true});
    const cdp=await page.context().newCDPSession(page);
    const row=id=>page.locator(`#documentList [data-lu-pane-i="0"] [data-lu-nav="${id}"]`).locator('xpath=ancestor::*[contains(concat(" ",normalize-space(@class)," ")," ft-row ")][1]');
    await expect(page.locator('#documentList [data-lu-two]')).toBeVisible();
    await holdDrag(page,cdp,row(LA),row(LB));
    await expect.poll(()=>parentOf(s,LA)).toBe(LB);
    await expect(line(page)).toContainText('폴더를 옮겼어요');
    expect(errors).toEqual([]);
  });
});

// DRAGAPP113(2026-12-15 사용자: 끌기가 안 되는 곳은 폰 앱): 위 손가락 시험은 일반 브라우저라 폰 앱에서만 붙는 웹 코드
// (loader-v2.js가 KPTUAndroid 표시를 보고 불러오는 phone-pull-refresh.js 등)가 빠져 있었다. 폰 앱과 같은 표시·앱 다리(가짜 KPTUAppShell)로
// 같은 길게 눌러 끌기를 하고, 앱 껍데기(당겨서 새로고침)가 손가락을 빼앗지 않도록 웹이 '잡기 전에' pull:off를 보냈는지 본다
// (ShellRules.pullBlocked: 앱은 움직이는 순간마다 이 값을 본다 — 잡은 뒤 아래로 끌 때 pull:on이면 껍데기가 끌기를 끊는다).
test.describe('폰 앱 안(KPTUAndroid 표시 + 앱 다리) 길게 눌러 끌기',()=>{
  test.use({hasTouch:true,userAgent:'Mozilla/5.0 (Linux; Android 14; SM-F946N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 KPTUAndroid/0.5.53'});
  test.beforeEach(async({page})=>{
    await page.addInitScript(()=>{
      // 앱 다리가 받은 당기기 글자와, 웹이 손가락을 잡은 때(lu-grabbed가 붙은 때)를 한 줄로 적는다.
      const log=window.__shell=[];
      window.KPTUAppShell={postMessage:m=>{if(/^pull:/.test(String(m)))log.push(String(m))}};
      new MutationObserver(ms=>{for(const m of ms)if(m.target.classList?.contains('lu-grabbed')&&!String(m.oldValue||'').includes('lu-grabbed'))log.push('grab')})
        .observe(document,{subtree:true,attributes:true,attributeFilter:['class'],attributeOldValue:true});
    });
  });
  test('폰 412 나무: 펼친 폴더 안 파일을 아래 폴더로(맨 위에서 시작, 당기기는 잡기 전에 꺼짐)',async({page})=>{
    const {s,errors}=await boot(page,412);
    await expect.poll(()=>page.evaluate(()=>window.__KPTU_PULL_REFRESH__)).toBe(true); // 폰 앱에서만 붙는 당겨서 새로고침(첫 화면 뒤에 붙음)이 붙은 화면
    const cdp=await page.context().newCDPSession(page);
    const head=id=>page.locator(`#documentList details[data-lu-node="f:${id}"] > summary`);
    await head(LA).click();await expect(page.locator(`#documentList details[data-lu-node="f:${LA}"]`)).toHaveAttribute('open','');
    await page.evaluate(()=>{window.scrollTo(0,0);window.__shell.length=0});
    await holdDrag(page,cdp,page.locator('#documentList [data-lu-document="d-a1"]'),head(LB));
    await expect.poll(()=>itemOf(s,'d-a1')).toBe(LB);
    await expect(line(page)).toContainText('옮겼어요');
    const log=await page.evaluate(()=>window.__shell.slice());
    expect(log[0]).toBe('pull:on'); // 맨 위에서 댄 손가락이라 앱은 처음에 당기기를 받을 수 있다
    expect(log.indexOf('pull:off')).toBeGreaterThan(-1);
    expect(log.indexOf('pull:off')).toBeLessThan(log.indexOf('grab')); // 잡기 전에 껍데기에 당기기를 끈다
    expect(log.slice(log.indexOf('pull:off'))).not.toContain('pull:on');
    expect(errors).toEqual([]);
  });
});
