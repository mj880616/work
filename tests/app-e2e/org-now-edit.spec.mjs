// ORGNOW-수정(요청 #4608): 조직 상세 맨 위 '지금' 문단을 사용자가 직접 더하기·수정·삭제한다(사용자 결정 12/17 A안).
// 설계 docs/design/org-now-summary.md 3절. 지키는 것: 내 글은 AI 재정리로 덮이지 않음 · AI가 새로 정리하면 '새 정리 있음' → [그대로]/[바꾸기] ·
// ✎로 수정·삭제(삭제하면 AI 글로 돌아감) · 기록이 없을 때 더하기 · 고치는 중 뒤에서 AI 답이 와도 쓰던 글 그대로 · 내 글 칸이 없는 옛 DB에선 ✎ 없음(문단은 그대로).
// 가짜 서버는 tests/org-now-e2e-fixture.mjs(이름·글·id는 지어낸 것).
import {test,expect} from '@playwright/test';
import {makeState,fixture,openOrg,ORG,WS,okReply,NEW_PARTS} from '../org-now-e2e-fixture.mjs';
test.use({hasTouch:true,timezoneId:'Asia/Seoul'});
const nowBox=page=>page.locator('#wdNow');
const gate=()=>{let open;const p=new Promise(r=>{open=r});return {p,open}};
const MINE={now_edited:'내가 쓴 합성 문단.\n둘째 줄 합성.',now_edited_at:'2026-10-05T02:00:00Z',now_edited_seen:'2026-10-05T01:00:00Z'};
const minePatches=st=>st.writes.filter(w=>w.method==='PATCH');

for(const width of [412,1280]){
  test(`${width}: 내 글은 AI가 다시 정리해도 덮이지 않고, '새 정리 있음' → [그대로]면 내 글이 남고 표시가 사라진다`,async({page})=>{
    const st=makeState({saved:'stale',mine:MINE}),g=gate();st.gateAi=g.p;st.aiReply={status:200,json:okReply()};
    const {errors}=await fixture(page,width,st);
    await openOrg(page);
    // 열 때 바로 내 글(줄바꿈 그대로) + '10.5. 수정'.
    const mineP=nowBox(page).locator('[data-now-mine]');
    await expect(mineP).toHaveText(MINE.now_edited);
    await expect(nowBox(page).locator('.wd-now-at')).toHaveText('10.5. 수정');
    await expect(nowBox(page).locator('[data-now-busy]')).toHaveText('정리 중');
    g.open();
    await expect(nowBox(page).locator('[data-now-busy]')).toHaveText('새 정리 있음');
    await expect(mineP).toHaveText(MINE.now_edited);
    await expect(nowBox(page).locator('[data-now-state]:not([data-now-mine])')).toHaveCount(0);
    expect(st.aiCalls).toEqual([{kind:'org_now',organization_id:ORG}]);
    expect(st.writes).toEqual([]);                    // AI 새 정리는 서버가 AI 칸에만 — 화면은 내 글을 고치지 않음
    expect(st.row.now_edited).toBe(MINE.now_edited);
    // 누르면 새 정리와 [그대로]/[바꾸기]
    const flag=nowBox(page).locator('[data-now-new]');
    await flag.focus();await page.keyboard.press('Enter');
    const box=nowBox(page).locator('[data-now-new-box]');
    await expect(box.locator('[data-now-state]')).toContainText(NEW_PARTS.state.text);
    await box.locator('[data-now-keep]').click();
    await expect(box).toHaveCount(0);
    await expect(nowBox(page).locator('[data-now-busy]')).toHaveText('');
    await expect(mineP).toHaveText(MINE.now_edited);
    expect(minePatches(st).map(w=>w.body)).toEqual([{now_edited_seen:okReply().at}]);
    expect(minePatches(st)[0].query).toMatchObject({organization_id:'eq.'+ORG,workspace_id:'eq.'+WS});
    expect(errors).toEqual([]);
  });

  test(`${width}: '새 정리 있음' → [바꾸기]면 내 글을 지우고 새 AI 정리로 돌아간다`,async({page})=>{
    const st=makeState({saved:'stale',mine:MINE});st.aiReply={status:200,json:okReply()};
    const {errors}=await fixture(page,width,st);
    await openOrg(page);
    await expect(nowBox(page).locator('[data-now-busy]')).toHaveText('새 정리 있음');
    await nowBox(page).locator('[data-now-new]').click();
    await nowBox(page).locator('[data-now-take]').click();
    await expect(nowBox(page).locator('[data-now-mine]')).toHaveCount(0);
    await expect(nowBox(page).locator('[data-now-state]')).toContainText(NEW_PARTS.state.text);
    await expect(nowBox(page).locator('.wd-now-at')).toHaveText('10.6. 정리');
    expect(minePatches(st).at(-1).body).toEqual({now_edited:null,now_edited_at:null,now_edited_seen:null});
    expect(st.row.now_text).toBe(NEW_PARTS.state.text);   // AI 글은 그대로 남음
    expect(errors).toEqual([]);
  });

  test(`${width}: ✎로 AI 문단을 수정해 저장하면 내 글이 되고, 다시 ✎ → [삭제]면 AI 글로 돌아간다`,async({page})=>{
    const st=makeState();const {errors}=await fixture(page,width,st);
    await openOrg(page);
    const before=await nowBox(page).evaluate(e=>Math.round(e.querySelector('[data-now-head]').getBoundingClientRect().height));
    // ✎(머리 끝)의 누르는 자리가 창 밖으로 나가 가로 넘침을 만들지 않는다.
    expect(await page.locator('#wdModal').evaluate(m=>{const c=m.querySelector('.modal-card');return {card:c.scrollWidth-c.clientWidth,page:document.documentElement.scrollWidth-innerWidth}})).toEqual({card:0,page:0});
    await nowBox(page).locator('[data-now-edit]').click();
    const input=nowBox(page).locator('[data-now-input]');
    await expect(input).toBeFocused();
    await expect(input).toHaveValue(/조정 신청 뒤 회의를 기다림/);   // 처음 글은 AI 글
    await input.fill('합성 가 지부: 내가 고친 지금 상태.');
    await nowBox(page).locator('[data-now-save]').click();
    await expect(nowBox(page).locator('[data-now-mine]')).toHaveText('합성 가 지부: 내가 고친 지금 상태.');
    await expect(nowBox(page).locator('.wd-now-at')).toHaveText(/ 수정$/);
    const w=minePatches(st)[0].body;
    expect(w.now_edited).toBe('합성 가 지부: 내가 고친 지금 상태.');
    expect(w.now_edited_seen).toBe('2026-10-05T01:00:00Z');       // 고칠 때 본 AI 정리 시각
    expect(Object.keys(w).sort()).toEqual(['now_edited','now_edited_at','now_edited_seen']);
    expect(st.row.now_text).toContain('조정 신청 뒤 회의를 기다림'); // AI 칸은 그대로
    expect(await nowBox(page).evaluate(e=>Math.round(e.querySelector('[data-now-head]').getBoundingClientRect().height))).toBe(before);
    // 삭제 → AI 글
    await nowBox(page).locator('[data-now-edit]').click();
    await expect(nowBox(page).locator('[data-now-input]')).toHaveValue('합성 가 지부: 내가 고친 지금 상태.');
    await nowBox(page).locator('[data-now-del]').click();
    await expect(nowBox(page).locator('[data-now-mine]')).toHaveCount(0);
    await expect(nowBox(page).locator('[data-now-state]')).toContainText('조정 신청 뒤 회의를 기다림');
    await expect(nowBox(page).locator('.wd-now-at')).toHaveText('10.5. 정리');
    expect(st.row.now_edited).toBeNull();
    await expect(nowBox(page).locator('[data-now-edit]')).toBeFocused();
    expect(errors).toEqual([]);
  });

  test(`${width}: 기록이 없을 때 ✎로 문단을 더하고, 지우면 행째 지워져 빈 한 줄로 돌아간다`,async({page})=>{
    const st=makeState({saved:null,updates:[],links:[]});const {errors}=await fixture(page,width,st);
    await openOrg(page);
    await expect(nowBox(page).locator('[data-now-empty]')).toBeVisible();
    await nowBox(page).locator('[data-now-edit]').click();
    await expect(nowBox(page).locator('[data-now-input]')).toHaveValue('');
    await nowBox(page).locator('[data-now-input]').fill('합성 메모로 더한 지금 상태');
    await nowBox(page).locator('[data-now-input]').press('Control+Enter');
    await expect(nowBox(page).locator('[data-now-mine]')).toHaveText('합성 메모로 더한 지금 상태');
    const post=st.writes.find(w=>w.method==='POST');
    expect(post.body).toMatchObject({organization_id:ORG,workspace_id:WS,now_edited:'합성 메모로 더한 지금 상태',now_edited_seen:null});
    expect(post.body.day).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    await nowBox(page).locator('[data-now-edit]').click();
    await nowBox(page).locator('[data-now-del]').click();
    await expect(nowBox(page).locator('[data-now-empty]')).toBeVisible();
    expect(st.row).toBeNull();
    expect(st.writes.at(-1).method).toBe('DELETE');
    expect(st.aiCalls).toHaveLength(0);
    expect(errors).toEqual([]);
  });

  test(`${width}: 고치는 중 뒤에서 AI 답이 와도 쓰던 글은 그대로고, [취소]·Esc면 아무것도 저장하지 않는다`,async({page})=>{
    const st=makeState({saved:'stale'}),g=gate();st.gateAi=g.p;st.aiReply={status:200,json:okReply()};
    const {errors}=await fixture(page,width,st);
    await openOrg(page);
    await expect(nowBox(page).locator('[data-now-busy]')).toHaveText('정리 중');
    await nowBox(page).locator('[data-now-edit]').click();
    await nowBox(page).locator('[data-now-input]').fill('쓰던 합성 글');
    g.open();
    await expect(nowBox(page).locator('[data-now-busy]')).toHaveText('');
    await expect(nowBox(page).locator('[data-now-input]')).toHaveValue('쓰던 합성 글');
    await nowBox(page).locator('[data-now-input]').press('Escape');
    await expect(nowBox(page).locator('[data-now-form]')).toHaveCount(0);
    await expect(nowBox(page).locator('[data-now-state]')).toContainText(NEW_PARTS.state.text);
    await nowBox(page).locator('[data-now-edit]').click();
    await nowBox(page).locator('[data-now-cancel]').click();
    await expect(nowBox(page).locator('[data-now-form]')).toHaveCount(0);
    expect(st.writes).toEqual([]);
    await expect(page.locator('#wdModal')).toBeVisible();
    expect(errors).toEqual([]);
  });
}

test('412: 저장이 실패하면 쓰던 글을 남기고 한 줄 알린다',async({page})=>{
  const st=makeState();st.failWrite=true;const {errors}=await fixture(page,412,st);
  await openOrg(page);
  await nowBox(page).locator('[data-now-edit]').click();
  await nowBox(page).locator('[data-now-input]').fill('저장 안 될 합성 글');
  await nowBox(page).locator('[data-now-save]').click();
  await expect(nowBox(page).locator('[data-now-edit-state]')).toHaveText('저장하지 못했어요. 다시 해 주세요.');
  await expect(nowBox(page).locator('[data-now-input]')).toHaveValue('저장 안 될 합성 글');
  expect(errors).toEqual([]);
});

test('412: 600자를 넘으면 저장하지 않고 알린다',async({page})=>{
  const st=makeState();const {errors}=await fixture(page,412,st);
  await openOrg(page);
  await nowBox(page).locator('[data-now-edit]').click();
  await nowBox(page).locator('[data-now-input]').evaluate(e=>{e.removeAttribute('maxlength');e.value='가'.repeat(601)});
  await nowBox(page).locator('[data-now-save]').click();
  await expect(nowBox(page).locator('[data-now-edit-state]')).toHaveText('600자까지 쓸 수 있어요.');
  expect(st.writes).toEqual([]);
  expect(errors).toEqual([]);
});

test('1280: 내 글 칸이 아직 없는 DB(배포 순서 사이)에서는 ✎ 없이 AI 문단을 그대로 그린다',async({page})=>{
  const st=makeState();st.noMineCols=true;const {errors}=await fixture(page,1280,st);
  await openOrg(page);
  await expect(nowBox(page).locator('[data-now-state]')).toContainText('조정 신청 뒤 회의를 기다림');
  await expect(nowBox(page).locator('[data-now-edit]')).toHaveCount(0);
  expect(st.aiCalls).toHaveLength(0);
  expect(errors).toEqual([]);
});
