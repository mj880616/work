import {test,expect} from '@playwright/test';
import {openHome} from './helpers/home-entry.mjs';
// HOME-기한지남펼침(2026-11-29 사용자 요청): 홈 할 일 칸의 '기한 지난 것'은 늘 펼친 목록(접는 단추 없음), 머리 '오늘 할 일' 숫자는 그날 할 일만,
// 할 일 ⋯ 메뉴(task-inline 공용)는 기한이 오늘보다 앞인 할 일에만 맨 위 [오늘로]. 모의 자료만 쓴다(openHome, 오늘 = 2026-10-06). 이름은 합성 값.
const SB='https://xmlkxfjeagycwttklxjw.supabase.co';
async function taskCalls(page,c){
 const calls={update:[]};
 await page.route(SB+'/functions/v1/google-tasks?**',route=>{
  const req=route.request(),a=new URL(req.url()).searchParams.get('action'),body=req.method()==='POST'?req.postDataJSON():null;
  if(a==='update'){calls.update.push(body);const t=c.tasks.find(x=>x.id===body.task_id);Object.assign(t,{title:body.title,notes:body.notes,due:body.due});return route.fulfill({json:{ok:true,task:{...t,due:body.due+'T00:00:00.000Z'}}});}
  return route.fallback();
 });
 return calls;
}
for(const width of [412,1280])test(`홈 기한 지난 것 늘 펼침 · ⋯ [오늘로] · 머리 숫자 ${width}`,async({page},info)=>{
 await page.setViewportSize({width,height:1000});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 const c=await openHome(page);const calls=await taskCalls(page,c);
 const card=page.locator('#homeView [data-journal-group="todo"]'),menu=page.locator('#journalTaskMenu');
 const lateBox=card.locator('[data-journal-overdue]'),late=lateBox.locator('li[data-journal-task="overdue"]'),today=card.locator('li[data-journal-task="today"]');
 // 늘 펼침: 접는 단추(details·summary) 없이 머리 줄 + 줄이 바로 보인다.
 await expect(lateBox.locator('[data-journal-overdue-head]')).toHaveText('기한 지난 것 1');
 await expect(card.locator('details, summary')).toHaveCount(0);
 await expect(late).toBeVisible();
 // 머리 숫자는 그날 할 일만(오늘 항목 1개).
 await expect(card.locator('[data-journal-todo-count]')).toHaveText('1');
 await page.screenshot({path:info.outputPath(`home-overdue-${width}.png`)});
 // 오늘 기한 할 일 ⋯에는 [오늘로] 없음.
 await today.hover();await today.locator('[data-journal-task-menu]').click();
 await expect(menu.getByRole('button')).toHaveText(['내일로','기한 바꾸기','수정','삭제']);
 await page.keyboard.press('Escape');await expect(menu).toBeHidden();
 // 기한 지난 할 일 ⋯: 맨 위 [오늘로] → 그 아래 [내일로].
 await late.hover();await late.locator('[data-journal-task-menu]').click();
 await expect(menu.getByRole('button')).toHaveText(['오늘로','내일로','기한 바꾸기','수정','삭제']);
 await page.screenshot({path:info.outputPath(`home-overdue-menu-${width}.png`)});
 await menu.getByRole('button',{name:'오늘로'}).click();
 await expect.poll(()=>calls.update.length).toBe(1);
 expect(calls.update[0]).toEqual({action:'update',task_id:'overdue',task_list_id:'default',title:'지연 항목',notes:'',due:'2026-10-06'});
 await expect(page.locator('#toast')).toHaveText("'지연 항목' 기한을 오늘로 옮겼어요.");
 // '오늘 할 일'로 올라가고 기한 지난 것 목록은 사라진다.
 const moved=card.locator(':scope > ul.journal-items li[data-journal-task="overdue"]');
 await expect(moved).toBeVisible();await expect(lateBox).toHaveCount(0);
 await expect(card.locator('[data-journal-todo-count]')).toHaveText('2');
 // 새로고침 뒤에도 그대로(구글 할 일 서버 저장 — 모의 서버가 바뀐 기한을 돌려준다).
 await page.reload();
 await expect(moved).toBeVisible();await expect(lateBox).toHaveCount(0);
 await expect(card.locator('[data-journal-todo-count]')).toHaveText('2');
 // 이제 오늘 기한이므로 ⋯에 [오늘로] 없음.
 await moved.hover();await moved.locator('[data-journal-task-menu]').click();
 await expect(menu.getByRole('button')).toHaveText(['내일로','기한 바꾸기','수정','삭제']);
 expect(errors).toEqual([]);
});
