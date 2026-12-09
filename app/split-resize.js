import { viewPrefs } from './view-prefs.js';
import { isDoubleTap } from './col-widths-model.mjs';
import { claimGesture } from './gesture-claim.js';
// UI-칸폭조절(2026-10-22 사용자 요청·승인): the draggable boundaries between the columns of a PC screen (a left list and its right detail pane).
// Shared part: the 할 일·프로젝트·담당조직 screens mount it now, and later screens (공유 페이지 편집 폭) reuse it as is.
// MTG-3칸폭끌기(2026-10-26): the same part now takes any number of columns (`columns`), one boundary between each pair; the 사업 보고
// 3단 (회의 종류 | 차수 | 결과) mounts three. Without `columns` it is the two-column part it always was (`list`/`pane`).
// - The grid stays owned by each screen's CSS (grid-template-columns uses one var(--ds-split-*) per column, theme-tokens.css). This part
//   only sets those variables on the container as fr values, so the ratio is kept when the container grows or shrinks (PC sidebar
//   hidden/shown, UI-상단줄) and nothing else of the layout changes.
// - Default 1/3 : 2/3 for two columns (a screen may give its own default shares). Each column keeps a minimum width (a CSS variable
//   per column, e.g. --ds-split-list-min / --ds-split-detail-min); a stored ratio that no longer fits is only clamped for drawing and
//   stays stored. A boundary moves only the two columns next to it.
// - The chosen ratio is remembered per screen on the server (view-prefs.js, profile view_prefs.split_ratio.<name>; SET-보기선택서버저장).
//   An unread or missing value only means the default ratio. The server accepts one number per screen name, so a three-column screen
//   keeps its two boundaries in that one number (pair codec below); no new name or device storage is used.
// - Mouse/pen/finger drag, double click or double tap returns that boundary to its default, keyboard: focus a boundary, ←/→ (Home/End = ends).
//   role=separator with aria-valuenow (the share left of the boundary, in %).
// S73-119 칸폭끌기 폴드 손가락(사용자 요청 "업무 자료에 그 손으로 드래그해서 폭 조절하는 게 안 되네 … 조절 안 되는 곳도 있는지 확인해서"):
//   손가락 기준을 표 머리 칸 손잡이(col-resize.js, 짝 부품)와 같게 맞춘다 — 화면마다 따로 고치지 않고 여기 한 곳에서.
//   ① 손가락 화면(pointer:coarse)에서 잡는 범위 24px(손가락 크기). 예전에는 칸 사이 틈(8~12px)만큼이라 손가락 끝이 조금만 비껴도 칸 안 글을 눌렀다.
//      마우스 화면은 그대로 12px — 넓히면 칸 끝에 대고 끌어 굴리기(drag-edge-scroll.js, 결정 D3)의 끝 자리를 손잡이가 가렸다.
//   ② 손가락 화면(hover 없음)에서는 경계 금이 늘 옅게 보인다(마우스 화면은 지금처럼 올렸을 때만). 어디를 잡을지 보여야 잡는다.
//   ③ 손가락 두 번 톡 = 기본 자리를 이 부품이 직접 센다(dblclick에 기대지 않음 — 표 머리 칸·높이 손잡이와 같은 방식). 3px 안 떨림은 끌기가 아니라 톡.
//   ④ 손잡이를 잡은 손가락은 다른 손짓이 가져가지 않는다. 원인(사실): [파일] 하위 탭 줄(업무 자료·브리핑 룸, 폴드 펼침 폰 틀)과
//      조직·사업 탭 줄(담당조직·사업 보고·사업영역)은 칸 안 어디서든 옆으로 밀면 옆 화면으로 넘기는데(tab-swipe.js), 손잡이를 옆으로 끄는
//      손가락도 그 밀기로 잡혀 업무 자료에서 끌면 [파일] 화면으로 넘어갔다(노트는 탭 밀기가 없어 됐다). 손잡이에 data-no-tab-swipe를 둔다.
//      폰 앱 '당겨서 새로고침'도 마찬가지로 가져가지 않게 data-no-pull(phone-pull-refresh.js — 가져가면 웹에는 pointercancel이라 끌기가 끊긴다).
//   ⑤ 손잡이를 보일지는 화면의 active()(지금 두 칸 이상이 보이는가) 하나가 정한다. 예전에는 화면이 o.query를 빠뜨리면 760px 이하에서
//      CSS가 손잡이를 숨겨, 폴드 펼침에서 두 칸이 보이는데도 끌 수 없는 화면이 생길 수 있었다.
// S73-119 후속(같은 요청, 손가락 시험 split-resize-fold-touch.spec.mjs가 찾은 남은 두 곳):
//   ⑥ 손잡이 자리·여백은 이 부품이 요소에 직접 둔다. 원인(사실): 업무 자료 한 칸(폴더 나무 | 목록)은 폴드 펼침 폰 틀(760px 이하)에서 화면 CSS
//      '#libraryListCard > :not(#documentList){margin-left:12px}'가 손잡이에도 걸려 손잡이가 12px 오른쪽(목록 위)으로 밀렸고, 보이는 경계에
//      손가락을 대면 손잡이가 아니라 목록을 눌렀다. 손잡이는 두 칸 사이 실제 빈 곳의 가운데에 둔다(격자 틈 셈이 아니라 두 칸의 실제 가장자리).
//      두 칸이 나란하지 않으면(위아래로 쌓임·한 칸 숨김) 손잡이를 숨긴다 — active()와 함께 '두 칸이 보일 때만'을 지킨다.
//   ⑦ 끄는 손가락은 손짓 주인 표(gesture-claim.js)에 적는다. data-no-tab-swipe는 tab-swipe.js만 보므로, 화면이 따로 둔 좌우 밀기
//      (읽을 거리 탭·저장한 글 칩·노트 보기)는 경계를 끌어도 탭을 넘겼다(사실: 폴드 700·884 읽을 거리). 그 밀기들은 모두 손을 뗄 때
//      claimedSince를 물으므로 여기 한 줄로 함께 막힌다. 칸 너비·높이 손잡이(col-resize.js·height-resize.js)도 같은 표에 적는다.
//      (V93-SW1부터는 네 밀기 모두 공용 side-swipe.js라 data-no-tab-swipe도 함께 본다 — 두 겹 모두 그대로 둔다.)
//   ⑧ 끌기는 잡은 자리를 유지한다(손잡이가 넓어져 경계에서 몇 px 떨어진 곳을 잡아도 첫 움직임에 경계가 손가락으로 튀지 않음).
// S73-123 UI-칸접기(사용자 2026-12-01 "그리고 저 목록 사이드바 접었다 펼수있게 해줘" — 브리핑 룸 왼쪽 목록 칸):
//   두 칸 화면이 o.fold를 주면 왼쪽 칸을 접었다 펼 수 있다. 화면마다 따로 만들지 않고 이 부품 한 곳에서(두 칸 화면 어디서나 같은 단추·같은 기억).
//   ① 단추 하나(화면 머리 줄의 작은 아이콘 단추, o.fold.at()이 준 자리 맨 앞): 누르면 접기·펼치기, aria-expanded·aria-controls, 키보드는 단추 그대로(Enter·Space).
//      두 칸이 보일 때만 보인다(o.active() — 한 칸 폭(폰)에서는 단추 없음). 오른쪽 칸이 비어 있으면(보일 것이 없음) 접지 않고 단추도 숨긴다.
//   ② 접으면 왼쪽 칸 격자 변수를 0, 오른쪽을 전부로 두고 칸 사이 틈을 없앤다(화면 CSS의 격자는 그대로). 왼쪽 칸은 보이지 않게·누를 수 없게(inert).
//      끌어 놓은 폭(split_ratio)은 건드리지 않아 펼치면 그 폭으로 돌아온다. 접은 동안 경계 손잡이는 숨는다.
//   ③ 접힘은 서버 view_prefs.split_shut(화면 이름 배열, 모든 기기 같음)에 기억한다. DB 적용 전에는 서버가 거절하므로 이번 접속(탭 메모리)만 기억한다. 기기 저장 없음.
//   ④ 화면을 열 때 서버 값을 읽은 뒤 처음 그리는 그 자리에서 접힘까지 그린다(나중에 덮어쓰지 않음 — 서버 화면 기억은 화면 모듈보다 먼저 읽힌다).
const DEFAULT_RATIO=1/3,STEP=0.02,GRIP=12,GRIP_TOUCH=24,SLOP=3;
const shutMem=new Map(); // ③ 이번 접속에서 바꾼 접힘(서버가 아직 칸을 모를 때도 접속 동안 유지)
export const splitShut=name=>shutMem.has(name)?shutMem.get(name):!!viewPrefs.getSplitShut?.(name);
const FOLD_ICON='<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 5h16v14H4zM9 5v14"/></svg>';
const coarse=()=>!!window.matchMedia?.('(pointer:coarse)').matches;
const mounted=new WeakMap();
// Screens asked to mount while not in the multi-column layout; retried when the window size changes (the screen's own active()
// decides, so a screen that starts its columns below PC width — the unfolded Fold — needs no width rule here). One listener.
const pending=new Map();let waiting=false;
function waitForColumns(o){
  pending.set(o.container,o);
  if(waiting)return;waiting=true;
  let frame=0;
  window.addEventListener('resize',()=>{if(frame)return;frame=requestAnimationFrame(()=>{frame=0;for(const [c,cfg] of [...pending]){if(!c.isConnected){pending.delete(c);continue}if(cfg.active?.())mountSplitResize(cfg)}})});
}
let sheet=false;

// ── Pure helpers (also used by tests/split-resize-math.test.mjs) ──
const sum=(a,from=0,to=a.length)=>{let t=0;for(let i=from;i<to;i++)t+=a[i];return t};
/**
 * Shares (fractions that add up to 1) as they can be drawn: every column at least its minimum (also a fraction of the shared width),
 * the rest kept in the stored proportion. Columns under their minimum are pinned to it and the others share what is left.
 * When the minimums alone do not fit, the columns split the width in proportion to their minimums.
 */
export function fitShares(shares,mins){
  const n=shares.length,total=sum(mins);
  if(total>=1)return mins.map(m=>m/total);
  const s=shares.slice(),locked=new Array(n).fill(false);
  for(let pass=0;pass<n;pass++){
    let changed=false;
    for(let i=0;i<n;i++)if(!locked[i]&&s[i]<mins[i]){s[i]=mins[i];locked[i]=true;changed=true}
    if(!changed)break;
    let fixed=0,base=0,free=0;
    for(let i=0;i<n;i++){if(locked[i])fixed+=s[i];else{base+=shares[i];free++}}
    for(let i=0;i<n;i++)if(!locked[i])s[i]=base>0?shares[i]/base*(1-fixed):(1-fixed)/free;
  }
  return s;
}
/** Move boundary `i` (between columns i and i+1) so the shares left of it add up to `cum`; the other columns keep their share. */
export function moveBoundary(shares,mins,i,cum){
  const pair=shares[i]+shares[i+1],lo=mins[i],hi=pair-mins[i+1];
  if(lo>hi)return shares.slice();
  const si=Math.min(hi,Math.max(lo,cum-sum(shares,0,i))),next=shares.slice();
  next[i]=si;next[i+1]=pair-si;return next;
}
// Three columns in the one number the server keeps per screen (0 < v < 1): v = (L·1000 + K)/1e6 with L = share left of the second
// boundary and K = share of the first column inside L, both in thousandths. A two-column value (rounded to 4 decimals) has K a
// multiple of 100, so such a K means "no K stored" (default); a stored K is nudged off the multiples of 100.
export function encodeTriple(shares){
  const L=shares[0]+shares[1],Lq=Math.min(998,Math.max(1,Math.round(L*1000)));
  let Kq=Math.min(998,Math.max(1,Math.round(shares[0]/L*1000)));if(Kq%100===0)Kq+=1;
  return (Lq*1000+Kq)/1e6;
}
export function decodeTriple(v,defaults){
  if(!(v>0&&v<1))return null;
  const n=Math.round(v*1e6),Lq=Math.floor(n/1000),Kq=n%1000;if(Lq<1)return null;
  const L=Lq/1000,K=Kq===0||Kq%100===0?defaults[0]/(defaults[0]+defaults[1]):Kq/1000;
  return [L*K,L*(1-K),1-L];
}

// The stored value of a screen as shares (null = default). Two columns: the left share itself; three: the pair above.
// UI-작은결정묶음 ④: a screen that used to share another screen's value (o.inherit) starts from that value until its own is saved;
// it only ever writes its own name.
function readShares(name,n,defaults,inherit){
  let v=viewPrefs.getSplit(name);if(!(v>0&&v<1)&&inherit)v=viewPrefs.getSplit(inherit);if(!(v>0&&v<1))return null;
  if(n===2)return [v,1-v];
  if(n===3)return decodeTriple(v,defaults);
  return null;
}
function writeShares(name,n,shares){
  if(n===2)viewPrefs.setSplit(name,shares==null?null:Math.round(shares[0]*10000)/10000);
  else if(n===3)viewPrefs.setSplit(name,shares==null?null:encodeTriple(shares));
}
// ⑥ The boundary between two columns as drawn: null unless both have a width and the right one starts at or after the left one's
// right edge (side by side; stacked or hidden = one column, no boundary). mid = centre of the space between them, span = its width,
// top = the left column's top (where the boundary starts, as before).
export function boundaryOf(l,r){
  if(!l||!r||!(l.width>0)||!(r.width>0)||r.left<l.right-1)return null;
  return {mid:(l.right+r.left)/2,span:Math.max(0,r.left-l.right),top:l.top};
}
const px=(el,prop,fallback)=>{const v=parseFloat(getComputedStyle(el).getPropertyValue(prop));return Number.isFinite(v)?v:fallback};

// The handle's look lives here so every screen that mounts it gets the same boundary without loading another stylesheet.
function ensureStyle(){
  if(sheet)return;sheet=true;
  const style=document.createElement('style');style.dataset.kptuSplitResize='';
  style.textContent=`.split-resize-handle{position:absolute;z-index:3;box-sizing:border-box;margin:0;padding:0;border:0;background:transparent;cursor:col-resize;touch-action:none;outline:none;-webkit-tap-highlight-color:transparent}
.split-resize-handle[hidden]{display:none}
.split-resize-handle::before{content:"";position:absolute;top:0;bottom:0;left:50%;width:2px;margin-left:-1px;border-radius:2px;background:transparent;transition:background-color .12s}
@media(hover:none){.split-resize-handle::before{background:var(--kptu-border)}}
.split-resize-handle:hover::before,.split-resize-handle.is-dragging::before{background:var(--kptu-border-strong)}
.split-resize-handle:focus-visible::before{background:var(--kptu-info);width:3px;margin-left:-1.5px}
html.split-resizing,html.split-resizing *{cursor:col-resize!important;user-select:none!important}
[data-split-shut]>.split-folded{visibility:hidden;overflow:hidden;min-width:0}
.split-fold-btn{position:relative;box-sizing:border-box;display:inline-grid;place-items:center;flex:none;width:var(--ds-compact-height,32px);min-width:var(--ds-compact-height,32px);height:var(--ds-compact-height,32px);min-height:0;margin:0;padding:0;border:0;border-radius:var(--kptu-radius-md);background:transparent;box-shadow:none;color:var(--kptu-muted);line-height:1;cursor:pointer}
.split-fold-btn[hidden]{display:none}
.split-fold-btn:hover{background:var(--kptu-surface-subtle);color:var(--kptu-ink)}
.split-fold-btn[aria-expanded="false"]{color:var(--kptu-primary-ink,var(--kptu-ink))}
.split-fold-btn:focus-visible{outline:2px solid var(--kptu-primary-ink);outline-offset:1px}
.split-fold-btn::after{content:"";position:absolute;left:0;right:0;top:calc(50% - var(--kptu-touch-target,44px) / 2);height:var(--kptu-touch-target,44px)}
.split-fold-btn svg{width:var(--ds-icon-size,18px);height:var(--ds-icon-size,18px);fill:none;stroke:currentColor;stroke-width:1.7;stroke-linejoin:round}`;
  document.head.append(style);
}

/**
 * Mount (or refresh) the boundaries on a column grid. Calling it again on the same container only refreshes it, so a screen
 * may call it from every render (a container emptied by innerHTML gets new handles).
 * @param {object} o
 * @param {HTMLElement} o.container grid whose columns use one variable each
 * @param {string} o.name screen name, also the storage key part
 * @param {string} [o.inherit] screen name whose stored value is used until this screen saves its own (UI-작은결정묶음 ④)
 * @param {() => Element|null} [o.list] two columns: left column element (its top is where the boundary starts)
 * @param {() => Element|null} [o.pane] two columns: right column element (its left edge is where the boundary sits)
 * @param {Array<{el:() => Element|null, varName:string, minVar?:string, minFallback?:number, share?:number, id?:string}>} [o.columns]
 *   two or more columns left to right instead of list/pane: the element, the grid variable set as fr, the minimum-width variable and
 *   its fallback in px, the default share (relative to the others) and the id for aria-controls
 * @param {() => boolean} o.active true while the multi-column layout is shown
 * @param {string} [o.label] accessible name
 * @param {string} [o.controls] id of the left column, for aria-controls (two columns)
 * @param {string} [o.query] old option, no longer read: whether the boundaries show is decided by o.active alone (S73-119 ⑤)
 * @param {{width:() => number, left:() => number, apply:(shares:number[], width:number) => void}} [o.layout] S69-29: a screen whose
 *   columns are not grid columns (the 자료실 한 칸 tree is a float beside the list) gives the shared width in px, the page x where the
 *   first column starts, and draws the shares itself; without it the grid variables above are set.
 * @param {{read:() => number|null, write:(ratio:number|null) => void}} [o.store] S69-29: two columns kept somewhere other than
 *   split_ratio.<name> (a px width in col_widths): read gives the left share (null = default), write gets it (null = default).
 * @param {{at:() => Element|null, label?:string}} [o.fold] S73-123 칸 접기(두 칸만): at = 접기 단추를 넣을 자리(화면 머리 줄 단추 상자, 맨 앞에 넣음),
 *   label = 왼쪽 칸 이름(예 '목록 칸'). 접힘은 서버 view_prefs.split_shut에 화면 이름으로 기억(위 ①~④).
 */
export function mountSplitResize(o){
  const {container}=o;if(!container)return null;
  const known=mounted.get(container);
  if(known){
    if(known.handles[0].isConnected&&known.handles[0].parentElement===container){known.update();return known.api}
    known.dispose();
  }
  // Nothing is added to the page until the multi-column layout is shown (phones stay untouched); a later size change that
  // makes the screen's active() true mounts it then.
  if(!o.active?.()){waitForColumns(o);return null}
  pending.delete(container);
  ensureStyle();
  const cols=o.columns||[
    {el:o.list,varName:o.listVar||'--ds-split-list',minVar:'--ds-split-list-min',minFallback:240,share:1,id:o.controls},
    {el:o.pane,varName:o.detailVar||'--ds-split-detail',minVar:'--ds-split-detail-min',minFallback:360,share:2},
  ];
  const n=cols.length;if(n<2)return null;
  const weight=cols.reduce((t,c)=>t+(c.share||1),0),defaults=cols.map(c=>(c.share||1)/weight);
  const handles=[];
  for(let i=0;i<n-1;i++){
    const handle=document.createElement('div');
    handle.className='split-resize-handle';handle.tabIndex=0;handle.hidden=true;handle.dataset.noPull='';handle.dataset.noTabSwipe='';
    handle.style.position='absolute';handle.style.margin='0'; // ⑥ 화면 CSS의 자식 규칙이 손잡이를 옮기지 못하게
    handle.setAttribute('role','separator');handle.setAttribute('aria-orientation','vertical');
    handle.setAttribute('aria-label',n===2?(o.label||'목록과 상세 칸 폭 조절'):`${o.label||'칸 폭 조절'} ${i+1}`);
    handle.setAttribute('aria-valuemin','0');handle.setAttribute('aria-valuemax','100');
    if(cols[i].id)handle.setAttribute('aria-controls',cols[i].id);
    handle.title=n===2?'끌어서 폭 조절 · 두 번 누르면 기본(1/3)':'끌어서 폭 조절 · 두 번 누르면 기본';
    container.append(handle);handles.push(handle);
  }
  if(getComputedStyle(container).position==='static')container.style.position='relative';
  const lay=o.layout||null,store=n===2?o.store||null:null;
  const read=()=>{if(!store)return readShares(o.name,n,defaults,o.inherit);const v=store.read();return v>0&&v<1?[v,1-v]:null};
  const write=s=>{if(store)store.write(s==null?null:Math.round(s[0]*10000)/10000);else writeShares(o.name,n,s)};
  let shares=read()??defaults.slice(),drag=null,frame=0;
  // ── 칸 접기(S73-123) ──
  const fold=n===2&&o.fold&&!o.layout?o.fold:null; // 자리를 스스로 그리는 화면(o.layout)은 접기 없음
  let foldBtn=null;
  const shown=el=>!!el&&el.getClientRects().length>0;
  // 실제로 접은 모양인가: 서버·이번 접속 값이 접힘이고, 두 칸 모양이며, 오른쪽 칸에 보일 것이 있을 때만(오른쪽이 비면 왼쪽을 그대로 보인다).
  const folded=()=>!!fold&&splitShut(o.name)&&!!o.active?.()&&shown(cols[1].el?.());
  function paintFold(on){
    const left=cols[0].el?.();
    // 같은 값이면 쓰지 않는다(다시 그릴 때마다 속성이 다시 쓰이지 않게).
    if(on!==container.hasAttribute('data-split-shut')){if(on){container.dataset.splitShut='';container.style.columnGap='0px'}else{delete container.dataset.splitShut;container.style.removeProperty('column-gap')}}
    if(left&&on!==left.hasAttribute('inert')){left.classList.toggle('split-folded',on);if(on)left.setAttribute('inert','');else left.removeAttribute('inert')}
    if(!fold)return;
    const at=fold.at?.();
    if(!foldBtn&&at){
      foldBtn=document.createElement('button');foldBtn.type='button';foldBtn.className='icon-btn split-fold-btn';foldBtn.dataset.splitFold=o.name;foldBtn.innerHTML=FOLD_ICON;
      if(cols[0].id)foldBtn.setAttribute('aria-controls',cols[0].id);
      foldBtn.addEventListener('click',()=>{const next=!splitShut(o.name);shutMem.set(o.name,next);viewPrefs.setSplitShut?.(o.name,next);update()});
    }
    if(foldBtn&&at&&foldBtn.parentElement!==at)at.prepend(foldBtn);
    if(!foldBtn)return;
    const name=fold.label||'왼쪽 칸',label=`${name} ${on?'펼치기':'접기'}`;
    // 두 칸이 보이고(접힘이면 오른쪽 칸만 보여도) 왼쪽 칸도 보일 수 있을 때만 단추를 보인다 — 한 칸 폭·오른쪽이 빈 두 칸은 단추 없음.
    foldBtn.hidden=!(o.active?.()&&shown(cols[1].el?.())&&(on||shown(left)));
    foldBtn.setAttribute('aria-expanded',String(!on));foldBtn.setAttribute('aria-label',label);foldBtn.title=label;
  }

  const gap=()=>{const v=parseFloat(getComputedStyle(container).columnGap);return Number.isFinite(v)?v:0};
  // Width the columns share: the content box minus the gaps between them.
  const width=()=>{if(lay)return lay.width();const s=getComputedStyle(container);return container.clientWidth-(parseFloat(s.paddingLeft)||0)-(parseFloat(s.paddingRight)||0)-gap()*(n-1)};
  const mins=w=>cols.map(c=>px(container,c.minVar,c.minFallback??0)/w);
  // Shares as drawn at the current width; the minimum widths win over the stored shares.
  const fitted=()=>{const w=width();return w>0?fitShares(shares,mins(w)):shares.slice()};
  function apply(){
    const shut=folded();paintFold(shut);
    // ② 접힘: 왼쪽 0 · 오른쪽 전부(끌어 놓은 비율 shares는 그대로 두어 펼치면 돌아온다).
    if(shut&&!lay){container.style.setProperty(cols[0].varName,'0fr');container.style.setProperty(cols[1].varName,'100fr');handles.forEach(h=>{h.setAttribute('aria-valuenow','0');h.setAttribute('aria-valuetext','왼쪽 칸 접힘')});return}
    const s=fitted();
    // fr values that add up to 100 (a sum below 1 would leave part of the row empty); a screen with its own layout draws them itself.
    if(lay)lay.apply(s,width());else cols.forEach((c,k)=>container.style.setProperty(c.varName,`${(s[k]*100).toFixed(2)}fr`));
    handles.forEach((h,i)=>{const pct=Math.round(sum(s,0,i+1)*100);h.setAttribute('aria-valuenow',String(pct));h.setAttribute('aria-valuetext',`왼쪽 ${pct}%`)});
  }
  function position(){
    const on=!!o.active?.();if(!on){handles.forEach(h=>{h.hidden=true});return}
    const box=container.getBoundingClientRect(),least=coarse()?GRIP_TOUCH:GRIP;
    handles.forEach((h,i)=>{
      const left=cols[i].el?.(),right=cols[i+1].el?.(),edge=left&&right?boundaryOf(left.getBoundingClientRect(),right.getBoundingClientRect()):null;
      h.hidden=!edge;if(!edge)return; // ⑥ 두 칸이 나란할 때만
      const w=Math.max(least,edge.span),top=Math.max(0,edge.top-box.top);
      // Left as a share of the grid width, so a position left over from a wider layout (before the next frame hides it) can never
      // reach past the grid's right edge and make the page scroll sideways.
      const share=box.width>0?Math.min(0.98,Math.max(0,(edge.mid-box.left)/box.width)):0;
      h.style.left=`calc(${(share*100).toFixed(3)}% - ${w/2}px)`;h.style.width=`${w}px`;
      h.style.top=`${top}px`;h.style.height=`${Math.max(0,box.height-top)}px`;
    });
  }
  function update(){apply();position();cols.forEach(c=>watch(c.el?.()))}
  let disposed=false;
  const schedule=()=>{if(frame)return;frame=requestAnimationFrame(()=>{frame=0;if(!container.isConnected){dispose();return}update()})};
  // Move boundary i so `cum` (share left of it) is reached; the other boundaries keep their place.
  function move(i,cum){const w=width();if(!(w>0))return;shares=moveBoundary(fitted(),mins(w),i,cum);update()}
  // Back to the default place of boundary i, whatever the width allows right now (a stored default is simply "nothing stored").
  function resetBoundary(i){
    const pair=shares[i]+shares[i+1],si=Math.min(pair-0.0005,Math.max(0.0005,sum(defaults,0,i+1)-sum(shares,0,i))),next=shares.slice();
    next[i]=si;next[i+1]=pair-si;shares=next;update();
  }
  const persist=()=>write(shares.every((v,k)=>Math.abs(v-defaults[k])<1e-6)?null:shares);
  function set(r,{save=true}={}){
    if(n===2){const w=width(),m=w>0?mins(w):[0,0];shares=r==null?defaults.slice():fitShares([r,1-r],m)}
    else if(r==null)shares=defaults.slice();
    update();if(save)write(r==null?null:shares);
  }

  let lastTap=null;
  const begin=(handle,i,e)=>{
    e.preventDefault();
    const box=container.getBoundingClientRect(),s=getComputedStyle(container);
    const left=lay?lay.left():box.left+(parseFloat(s.paddingLeft)||0),w=width();
    // ⑧ Where the boundary is now in the drag's own measure; the pointer keeps that distance to it while moving.
    const at=w>0?left+sum(fitted(),0,i+1)*w+gap()*(i+0.5):e.clientX;
    drag={id:e.pointerId,left,off:e.clientX-at,x:e.clientX,type:e.pointerType,moved:false};
    try{handle.setPointerCapture(e.pointerId)}catch{}
    handle.classList.add('is-dragging');document.documentElement.classList.add('split-resizing');handle.focus({preventScroll:true});
  };
  handles.forEach((handle,i)=>{
    handle.addEventListener('pointerdown',e=>{if((e.pointerType==='mouse'&&e.button!==0)||handle.hidden)return;begin(handle,i,e)});
    handle.addEventListener('pointermove',e=>{
      if(!drag||e.pointerId!==drag.id)return;
      const w=width();if(!(w>0))return;
      if(!drag.moved&&Math.abs(e.clientX-drag.x)<SLOP)return; // 손가락 떨림은 톡으로 본다
      drag.moved=true;claimGesture();move(i,(e.clientX-drag.off-drag.left-gap()*(i+0.5))/w); // ⑦ 이 손짓은 경계 것
    });
    const end=e=>{
      if(!drag||(e&&e.pointerId!==drag.id))return;
      const {moved,type}=drag;drag=null;
      handle.classList.remove('is-dragging');document.documentElement.classList.remove('split-resizing');
      if(moved){lastTap=null;persist();return}
      // 손가락·펜 두 번 톡 = 기본 자리(마우스는 아래 dblclick).
      if(e?.type!=='pointerup'||type==='mouse')return;
      const now={key:i,at:Date.now()};
      if(isDoubleTap(lastTap,now)){lastTap=null;resetBoundary(i);persist()}else lastTap=now;
    };
    handle.addEventListener('pointerup',end);handle.addEventListener('pointercancel',end);handle.addEventListener('lostpointercapture',end);
    // Double click: this boundary goes back to its default place (the others stay).
    handle.addEventListener('dblclick',e=>{e.preventDefault();resetBoundary(i);persist()});
    handle.addEventListener('keydown',e=>{
      const w=width();if(!(w>0))return;
      const s=fitted(),m=mins(w),cur=sum(s,0,i+1),before=sum(s,0,i);let next=null;
      if(e.key==='ArrowLeft')next=cur-STEP;else if(e.key==='ArrowRight')next=cur+STEP;
      else if(e.key==='Home')next=before+m[i];else if(e.key==='End')next=before+s[i]+s[i+1]-m[i+1];
      if(next==null)return;e.preventDefault();move(i,next);persist();
    });
  });

  // Size changes (window, PC sidebar hidden/shown, a pane appearing) only move the handles; the screen calls mount again after
  // its own render, which refreshes them too. No observer rewrites the screen's content.
  const ro=typeof ResizeObserver==='function'?new ResizeObserver(schedule):null,watched=new Set();
  const watch=el=>{if(ro&&el&&!watched.has(el)){watched.add(el);ro.observe(el)}};
  watch(container);
  window.addEventListener('resize',schedule);
  // A container the screen emptied and drew again is a new element with its own handles; the old one stops listening here.
  function dispose(){if(disposed)return;disposed=true;window.removeEventListener('resize',schedule);ro?.disconnect();if(mounted.get(container)?.handles===handles)mounted.delete(container)}
  const api={set,reset:()=>set(null),get ratio(){return fitted()[0]},get shares(){return fitted()},update,handle:handles[0],handles};
  mounted.set(container,{handles,update,api,dispose});
  update();
  return api;
}
export const SPLIT_DEFAULT_RATIO=DEFAULT_RATIO;
// 이미 붙인 두 칸 경계의 api(없으면 null). 다른 부품(본문 폭 [↔])이 같은 경계 값을 쓰게 하려고 연다 — 칸 폭을 정하는 곳은 이 부품 하나.
export const splitOf=container=>mounted.get(container)?.api??null;
