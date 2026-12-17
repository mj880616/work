// 주간 사용 점검 E(요청 #4386, docs/qa/weekly-use-20261213-calendar-tasks.md #6·#7).
//  #7 달력에서 찾는 말이 어디에도 없으면 빈 달력만 남지 않고 화면 이름 옆에 '맞는 일정 없음' 한 줄.
//  #6 PC 할 일 줄의 잘린 제목에 마우스를 올리면 전체 제목(title).
// 폰 412·PC 1280. 이름·글은 지어낸 것.
import {test,expect} from '@playwright/test';
import {openEmphasisFixture} from './helpers/calendar-task-emphasis.mjs';
import {screenFind} from './helpers/screen-find.mjs';

const EVENTS=[{id:'ev-a',calendarId:'qa-cal',source:'google',title:'가상 국토부 협의',start:'2026-10-21',end:'2026-10-22',allDay:true,color:'#4285f4'}];
const LONG='가나다라마바사아자차카타파하 아주 긴 할 일 제목 시험용 '.repeat(4).trim();
const NOW=Date.parse('2026-10-08T03:00:00Z');
const task=(id,title)=>({id,title,taskListId:'@default',taskListTitle:'내 할 일',due:'2026-10-08T00:00:00Z',status:'needsAction',notes:''});

for(const width of [412,1280]){
  test.describe(`폭 ${width}`,()=>{
    test.use({viewport:{width,height:860}});

    test('달력 찾기 결과 없음: 맞는 일정 없음 한 줄, 지우면 사라짐',async({page})=>{
      await openEmphasisFixture(page,{view:'list',now:NOW,events:EVENTS});
      const find=await screenFind(page);
      const note=page.locator('.sf-note[data-sf-note="calendar"]');
      await find.fill('국토부');
      await expect(note).toBeHidden(); // 맞는 것이 있으면 안내 없음
      await find.fill('전혀없는말쿵');
      await expect(note).toHaveText('맞는 일정 없음');
      await expect(note).toBeVisible();
      await find.fill('');
      await expect(note).toBeHidden();
    });

    test('할 일 줄의 제목에 전체 제목 title',async({page})=>{
      await openEmphasisFixture(page,{view:'list',now:NOW,events:[],tasks:[task('long',LONG)]});
      await page.evaluate(()=>window.KPTURouter.go('tasks'));
      const main=page.locator('#gtTaskBody [data-google-task="long"] .gt-main');
      await expect(main).toBeVisible();
      await expect(main).toHaveAttribute('title',LONG);
    });
  });
}
