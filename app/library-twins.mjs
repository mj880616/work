// LIB-정리보충 ⑤ 남은 일(빠짐10, 요청 2026-10-28 10:41 ⑤): 같은 글의 원본 두 개(웹 + PDF/HWP 등)를 자료실 목록에서 한 줄로 묶는 순수 규칙.
// 화면에서만 묶는다. 실제 자료 행(app_documents)은 그대로 두고 지우거나 합치지 않는다(DOM·네트워크 없음, 단위 시험 대상).
// 묶는 조건: 같은 토글(폴더·묶음) 안에서 제목(없으면 확장자 뺀 파일 이름)이 같고, 자료 날짜가 같고(둘 다 없으면 같다고 봄),
//           웹 원본(.html 등)이 하나 이상 + 웹이 아닌 원본(PDF·HWP 등)이 하나 이상. 사진 묶음 줄은 묶지 않는다.
// 대표 줄 = 토글 차례에서 처음 나오는 웹이 아닌 원본. 나머지는 '같은 글' 줄로 대표 줄 아래 접힌다(펼치면 모두 보임).

import {isPictureDoc} from './photo-fold-model.mjs';

const WEB=/\.(html?|mhtml?)$/i;
const EXT=/\.[A-Za-z0-9]{1,6}$/;
export const isWebOriginal=d=>WEB.test(String(d?.file_name||''))||/^text\/html\b/i.test(String(d?.mime_type||''));
const base=v=>String(v||'').replace(EXT,'');
// 같은 글인지 보는 열쇠(대소문자·띄어쓰기 차이는 무시).
export function twinKey(d){
  const name=base(String(d?.title||'').trim())||base(d?.file_name);
  const clean=name.normalize('NFC').replace(/\s+/g,' ').trim().toLowerCase();
  return clean?clean+'\u0000'+String(d?.document_date||''):'';
}

// files: 한 토글 안 자료 차례. 반환 Map(대표 자료 id → 같은 글 자료 목록[대표 먼저, 나머지는 토글 차례]). 두 개 이상만 담는다.
export function findTwins(files){
  const groups=new Map();
  for(const d of Array.isArray(files)?files:[]){
    if(!d?.id||d.photoset||d.note)continue; // WORKNOTE PR-3: 업무 메모 노트 줄은 묶지 않는다
    const key=twinKey(d);if(!key)continue;
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(d);
  }
  const out=new Map();
  for(const list of groups.values()){
    if(list.length<2)continue;
    const web=list.filter(isWebOriginal);
    if(!web.length||web.length===list.length)continue;
    const primary=list.find(d=>!isWebOriginal(d));
    out.set(primary.id,[primary,...list.filter(d=>d!==primary)]);
  }
  return out;
}

// LIB-같은시각그림묶기: 같은 시각(앞 그림과 PASTE_GAP_MS 안)에 올라온 그림 여러 장을 같은 토글 안에서 한 줄로 묶는다.
// 화면에서만(자료 행·원본 그대로, 새 저장소 없음). 사진 묶음 줄(사업 보고 사진)·같은 글 묶음에 든 자료는 빼고, 한 장뿐이면 묶지 않는다.
// MF1: Drive 파일이 있는 사진 자료(isPictureDoc)는 줄이 아니라 [사진 n] 안 작은 그림으로 그려지므로 묶지 않는다
//      (묶으면 작은 그림 하나를 고를 때 같은 시각 사진이 함께 골라지고 옮겨진다).

// 대표 줄 = 토글 차례에서 처음 나오는 그림. 나머지는 대표 줄 아래 접힌다([그림 n]으로 풀어 봄).
export const PASTE_GAP_MS=10000;
const IMAGE=/\.(png|jpe?g|gif|webp|heic|heif|bmp|svg|avif|tiff?)$/i;
export const isImageDoc=d=>/^image\//i.test(String(d?.mime_type||''))||IMAGE.test(String(d?.file_name||''));
export function findPasteSets(files,skip=new Set()){
  const list=(Array.isArray(files)?files:[]).filter(d=>d?.id&&!d.photoset&&!skip.has(d.id)&&isImageDoc(d)&&!isPictureDoc(d)&&Number.isFinite(Date.parse(d.created_at||'')));
  const byTime=[...list].sort((a,b)=>Date.parse(a.created_at)-Date.parse(b.created_at));
  const groups=[];let cur=[];
  for(const d of byTime){
    if(cur.length&&Date.parse(d.created_at)-Date.parse(cur.at(-1).created_at)>PASTE_GAP_MS){groups.push(cur);cur=[]}
    cur.push(d);
  }
  if(cur.length)groups.push(cur);
  const order=new Map(list.map((d,i)=>[d.id,i]));
  const out=new Map();
  for(const g of groups){
    if(g.length<2)continue;
    const members=[...g].sort((a,b)=>order.get(a.id)-order.get(b.id));
    out.set(members[0].id,members);
  }
  return out;
}

// 여러 토글을 한 번에: Map(자료 id → {primary, members, isPrimary}). 대표가 아닌 자료는 접힌 같은 글 줄.
// 같은 시각 그림 묶음은 같은 모양에 kind:'paste'를 더한다(접기·고르기·옮기기는 같은 글 묶음과 같은 길).
export function twinPlan(nodes){
  const plan=new Map();
  const walk=list=>{for(const n of list||[]){
    for(const [pid,members] of findTwins(n.files))for(const d of members)plan.set(d.id,{primary:pid,members:members.map(x=>x.id),isPrimary:d.id===pid});
    for(const [pid,members] of findPasteSets(n.files,plan))for(const d of members)plan.set(d.id,{primary:pid,members:members.map(x=>x.id),isPrimary:d.id===pid,kind:'paste'});
    walk(n.children)}};
  walk(nodes);
  return plan;
}

// 고르기: 접힌 대표 줄을 고르면 그 안의 같은 글 자료도 함께(한 줄로 보이므로). 펼친 묶음은 줄마다 따로.
export function withTwins(ids,plan,isOpen=()=>false){
  const out=[];
  for(const id of ids||[]){
    const t=plan?.get(id);
    if(t&&t.isPrimary&&!isOpen(t.primary)){for(const m of t.members)if(!out.includes(m))out.push(m)}
    else if(!out.includes(id))out.push(id);
  }
  return out;
}

// 고른 개수 글자. hidden = 고른 것 중 지금 목록에 줄로 보이지 않는 것(접힌 토글·'n건 더'·접힌 같은 글).
export function pickCountText(total,hidden){
  return hidden>0?`${total}개 선택됨 — 접힌 ${hidden}개 포함`:`${total}개 선택됨`;
}
