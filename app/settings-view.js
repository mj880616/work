// UIU3 설정 화면(요청 3638 ① B, 2026-12-10 13:01 사용자 결정 — docs/design/ui-unify-3638.md, 결정 장부 E):
// 계정 메뉴의 '설정' 줄(PC 오른쪽 위 [계정 ▾]·폰 [메뉴] 창 — MENU-폰막대②에서 [⚙ 설정] 단추를 없앰)을 누르면 내 프로필처럼 전체 화면 줄 목록(?view=settings). 이 모듈이 #settingsView의 유일한 그리기 주인이다.
// 줄은 계정 메뉴에 있던 설정 줄을 옮긴 것이다(두 곳에 두지 않는다): [화면] 화면 색·메뉴 수정 / [도움] 의견 보내기·앱 정보 /
// [운영자] 가입자 현황·받은 의견. 운영자 줄은 서버 허용 표(dev_inbox)일 때만 목록에 있다(숨김이 아니라 빼기 — 읽기는 각 서버 함수가 운영자만 허용).
// 줄 모양은 공용 설정 줄 부품(settings-list.mjs, ui-standard.css UI-설정줄) 하나. 누르면 하는 일은 지금까지와 같은 여는 길 하나를 부른다:
// 창(화면 색·메뉴 수정·의견 보내기·앱 정보)은 topbar-actions.js의 KPTUAccountActions, 화면(가입자 현황·받은 의견)은 라우터.
// MENU-폰막대②(2026-12-11 사용자 "업데이트 소식은 메인 메뉴로 빼줘 … 설정 밑에"): '업데이트'(옛 업데이트 소식) 줄은 계정 메뉴로 옮겼다(두 곳에 두지 않음).
// 한 번에 그리기(AGENTS.md 4절): 운영자 판정을 받은 뒤 한 번 그린다(첫 그림 약속 __KPTU_SETTINGS_READY__ — view-loader.js screen()이 기다린다).
// 줄 이름·데이터 표시(data-theme-open 등)는 옛 계정 메뉴 줄과 같게 둔다(시험·도움말이 같은 표시로 찾는다).
import {navRow,groupHtml} from './settings-list.mjs';
import {canReadReleaseNotes} from './release-notes-read.js';
import {shellOf} from './app-info-model.mjs';

const rt=()=>window.KPTURuntime;
const $=sel=>document.querySelector(sel);

/** 줄 목록(그리는 곳 하나가 이 표만 본다). ops=true인 묶음은 운영자일 때만. */
export const SETTINGS_GROUPS=Object.freeze([
  {title:'화면',rows:[
    {act:'theme',label:'화면 색',attrs:{'data-theme-open':true,'aria-haspopup':'dialog','aria-controls':'themeModal'}},
    {act:'menu-edit',label:'메뉴 수정',attrs:{'data-menu-edit-open':true,'aria-haspopup':'dialog','aria-controls':'menuEditModal'}},
  ]},
  {title:'도움',rows:[
    {act:'feedback',label:'의견 보내기',attrs:{'data-feedback-open':true,'aria-haspopup':'dialog'}},
    {act:'app-info',label:'앱 정보',attrs:{'data-app-info-open':true,'aria-haspopup':'dialog'},sum:'appVersion'},
  ]},
  {title:'운영자',ops:true,rows:[
    {act:'signups',label:'가입자 현황',attrs:{'data-signups-open':true}},
    {act:'inbox',label:'받은 의견',attrs:{'data-feedback-inbox':true},sum:'inboxCount'},
  ]},
]);
const GO={signups:'signups',inbox:'feedback'};

let operator=null,inboxCount='';
const appVersion=()=>{const shell=shellOf(navigator.userAgent||'');return shell.kind==='web'?'':shell.version};
const sumOf=key=>key==='appVersion'?appVersion():key==='inboxCount'?inboxCount:'';
const sumAttrsOf=key=>key==='inboxCount'?{'data-feedback-count':true}:key==='appVersion'?{'data-app-info-ver':true}:undefined;

function install(){
  if($('#settingsView'))return;
  $('#appView')?.insertAdjacentHTML('beforeend','<section id="settingsView" class="view-panel hidden" aria-label="설정"><div class="sl-page st-root" data-st-root></div></section>');
}
function render(){
  const root=$('#settingsView [data-st-root]');if(!root||operator===null)return;
  root.innerHTML=SETTINGS_GROUPS.filter(g=>!g.ops||operator).map(g=>groupHtml(g.rows.map(r=>navRow({
    label:r.label,sum:sumOf(r.sum),sumAttrs:sumAttrsOf(r.sum),
    // 요청 4021(2026-12-10 사용자 '운영자 줄 회색 음영 없애기'): 운영자 줄은 [운영자] 묶음 제목이 구분한다 — 음영(.ds-ops-only)을 붙이지 않는다.
    attrs:{...r.attrs,'data-st-act':r.act},
  })),{title:g.title})).join('');
}
// 운영자 '받은 의견' 옆 처리 전 숫자(서버 app_feedback_open_count — 운영자 아니면 거절). 0이면 비움. 그 칸만 고친다(줄 구성은 그대로).
async function fillInboxCount(){
  if(!operator)return;
  let n=null;try{n=await rt().api('/rest/v1/rpc/app_feedback_open_count',{method:'POST',body:{},singleFlight:false})}catch{n=null}
  inboxCount=Number(n)>0?String(n):'';
  const cell=$('#settingsView [data-feedback-count]');if(cell)cell.textContent=inboxCount;
}
async function load(){
  operator=!!(await canReadReleaseNotes());
  render();
  void fillInboxCount();
}
function run(button){
  const act=button.dataset.stAct;
  if(GO[act]){window.KPTURouter?.go(GO[act],{source:'delegated'});return}
  const actions=window.KPTUAccountActions;
  if(act==='theme')actions?.openTheme(button);
  else if(act==='menu-edit')actions?.openMenuEdit(button);
  else if(act==='feedback')actions?.openFeedback(button);
  else if(act==='app-info')actions?.openAppInfo(button);
}

install();
$('#settingsView')?.addEventListener('click',event=>{const button=event.target.closest?.('[data-st-act]');if(button&&!button.disabled)run(button)});
window.KPTURouter?.on?.('settings',()=>{void fillInboxCount()});
window.addEventListener('kptu:feedback-changed',()=>{void fillInboxCount()});
window.addEventListener('kptu:session-changed',()=>{operator=null;inboxCount='';$('#settingsView [data-st-root]')?.replaceChildren();void load()});
window.__KPTU_SETTINGS_READY__=load().catch(error=>{console.error('settings view',error?.name||'Error');operator=false;render()});
