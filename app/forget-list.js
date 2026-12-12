// S52-20 HOME-잊지말기한목록(요청함 11/07 14:37, 시안 docs/design/mockups/forget-one-list.html, 명진 14:44 '좋은데'): 정리함 화면 안의 한 목록.
// 텔레그램 요청·챙길 것·가족(잊지 말기 제안)·업데이트는 들어오는 곳만 다를 뿐 같은 결정이라, 칸을 나누지 않고 같은 줄·같은 버튼으로 한 목록(새 것이 위)에 둔다.
// - 줄 = 공용 부품 notice-box.mjs rowHtml 하나(새 모양 없음). 다른 점은 아래 작은 줄 맨 앞 흐린 출처 꼬리표뿐.
// - 출처와 상관없이 모든 줄이 같은 버튼. FORGET-줄단추정리(2026-11-29 사용자 결정 20:27, 모든 폭 같은 규칙 — 옛 UI-잊지말기줄단추의 폭별 접기를 대체):
//   줄에 늘 [이미 함][참고함][무시] ⋯. MU2-2 FORGET-보낼곳(2026-12-08 사용자 결정): ⋯ = [할 일로][보낼 곳…](+ 챙길 것 줄 [내 일 아님]),
//   [보낼 곳…] 하위 창(공용 고르기 창) = [업무 노트에][가족 노트에][일정으로][다른 노트에](notice-box.mjs NB_ROW_ACTS·forgetMenu 한 표).
//   줄 버튼·메뉴 항목·하위 창 항목은 같은 길 rowAct 하나.
// - FORGET-참고함(2026-11-29 사용자 결정 "참고함은 무시와 구분하기 위한 개념. 도움은 됐다는 소리. 무시는 도움도 안 됐다는 소리. 조직 사업 삭제 잘 안 씀"):
//   [참고함] = 옮기진 않지만 알려 준 게 도움이 됨. 줄이 빠지고 '참고했어요' + [되돌리기]. 저장은 출처마다 [무시]와 다른 값(후보: 결과 기록 noted,
//   소식: 상태 noted, 가족: 상태 noted, 업데이트: [이미 함]과 같은 보류). AI 찾기(서버)는 결과 기록 noted를 '이런 건 알려 주면 도움' 예시로 읽는다(가족 줄은 그 기록을 남기지 않음).
//   옛 [조직][사업](고르기 창 → 담당조직·사업 기록)은 잊지 말기 줄에서 없앴다(기록 길 자체는 다른 화면이 그대로 쓴다).
// - FORGET-처리전만(S71-58, 사용자 결정 2026-11-26 "들어온 걸 쳐내는 게 중요하지 기록 관리는 별로 안 중요함"): 보기·출처 거르기([처리 전 ▾])는 없다.
//   목록은 늘 처리 전 줄만(출처 구분 없이 한 목록, 새 것이 위). 처리하면 그 줄은 바로 빠지고, 아래 공용 되돌리기 알림 하나(offerUndoNotice)로만 되돌린다.
//   처리한 줄을 다시 모아 보는 화면·메뉴는 두지 않는다(처리 상태 값·출처 데이터는 서버에 그대로).
// - 서버·원본·버튼 동작은 그대로다. 챙길 것·텔레그램 줄은 기존 후보 길(todo-radar-data.js, 소유자 RLS 표), 가족 줄은 기존 잊지 말기 길
//   (family-notes-data.js, 서버 운영자 기능 family + 소유자 RLS — 화면 숨김은 보안이 아니다), 업데이트 줄은 정리함(basket.js)의 기존 길에 맡긴다
//   (basket.js가 줄 재료를 set으로 넘기고, 업데이트 줄의 버튼은 onUpdateAct로 돌려준다).
// - FORGET-소식합치기(11/08): 업무일지 '기억할 통화·텔레그램' 줄도 출처 '소식'(꼬리표 '소식 · 텔레그램'/'소식 · 통화')으로 이 목록에 둔다.
//   읽기·쓰기는 forget-news-data.js(서버 표 app_journal_memorable 그대로). 버튼은 다른 줄과 같다(×가 무시).
//   운영자 기능(통화·텔레그램)은 서버 판정 그대로다.
// - 가족 줄은 이 화면에 보이기만 한다. 업데이트·원장·주간보고·업무일지·AI 길에는 넘기지 않는다(docs/design/tg-personal.md 7절).
// - FORGET-업무노트(2026-11-28 사용자 결정 "아예 업무 노트로·가정 노트로 나눠 달라"): 줄의 [노트로] 자리는 [업무 노트에]·[가족 노트에](NB_NOTE_ACTS).
//   고르기 창 없이 그 노트(family-note-send.js addLineHere — 업무 노트, 가족 '잊지 말기' 노트) 맨 아래에 '☐ 내용 (출처 날짜)' 한 줄을 더하고 그 줄을 처리한 것으로 뺀다.
//   되돌리기는 노트의 그 줄까지 뺀다. 가족 줄은 [가족 노트에]만(가족 줄은 업무 노트로 보내지 않음), [가족 노트에]는 가족 기능(서버 family)이 있을 때만.
//   노트를 골라 넣는 옛 길(노트 창)은 줄 ⋯ [보낼 곳…] → [다른 노트에]로 남는다.
// 이 파일이 이 목록 자리의 유일한 renderer다. 기기 저장 없음.
import {createAnchoredMenu, keepMenus} from './anchored-menu.js';
import {bindRowMenuInput} from './row-menu.js';
import {rowDotsShown} from './input-kind.mjs'; // PCM2: 넓은 화면이면 줄 ⋯ 없이 줄 우클릭·꾹 누르기
import {setHomeAsks} from './home-asks.js';
import {openCandidates, forgetOpenCount} from './inbox-count.js';
import {esc, rowHtml, groupHtml, forgetMenu, menuHtml, sendHtml, openFromMeta, plainText, NB_NOTE_ACTS, NB_SEND_ACT} from './notice-box.mjs';
import {createChoiceSheet} from './choice-sheet.js';
import {listLine} from './family-note-send.mjs';
import {waitHtml, emptyHtml} from './wait-state.js';
import {viewPrefs, FORGET_GROUPS} from './view-prefs.js';
import {copyText} from './copy-text.js';
import {offerUndoNotice} from './basket-record-delete.js';
import {quickAct, freshRead} from './quick-act.js'; // UI-바로반영(이슈 3885)
import {seoulDateKey} from './meeting-time.js';
import {compileFind} from './find-match-model.mjs'; // S70-67 SEARCH-비슷한것찾기: 공용 판정(화면에서는 screen-find.js findFor, 순수 시험에서는 같은 규칙 그대로)
import {dueLabel} from './task-due.mjs';
import {readInboxCandidates, dismissCandidate, reopenCandidate, markDone, markTasked, markNotMine, undoNotMine,
  radarScope, RADAR_SOURCE_LABEL, logFeedback, dropFeedback, ledgerRequestText, unlinkCandidate, taskLinks, sourceText, starredCandidate, bundleDay} from './todo-radar-data.js';
import {FIRM_LABEL, draftOf, metaLine, noteLine} from './family-notes-model.mjs';
import {decide as decideFamily, hasFamily, readNotes} from './family-notes-data.js';
import {newsOn, readNews, pickTodayNews, decideNews, openNews, promiseNews, newsText, openNewsSource, NEWS_SOURCE_TAG} from './forget-news-data.js';

const CHANGED = 'kptu:todo-radar-changed';
// FORGET-노트고르기: 업무 줄 [노트]의 처음 폴더(맨 위 폴더 이름, 없으면 폴더 없음).
export const WORK_NOTE_FOLDER = '01. 업무메모';
// 줄 앞 흐린 출처 꼬리표(거르기가 아니라 어디서 왔는지 보이기만).
export const SOURCE_TAG = Object.freeze({telegram: '텔레그램', news: '소식', family: '가족', update: '', todo: 'AI 제안', promise: '상대 약속'});
// 소식 줄은 처리 전(suggested) 중 새 기준(AI가 종류를 정한) 줄만 — 빨간 숫자와 같은 기준(forget-news-data.js openNews).
// AI가 정한 종류 → 굵게 보일 버튼(같은 이름). 누르는 건 사람이다. 서버가 아직 고르는 종류 org·area는 버튼이 없어 굵게 할 것이 없다(FORGET-참고함).
export const NEWS_HINT = Object.freeze({task: 'task', event: 'event', note: 'note'});
// S61-11: 상대 약속 소식 줄의 버튼. 받음 = 상대가 해 줌(소식 '처리함'), 무시 = 소식 '무시'. 둘 다 되돌리기 있음.
export const PROMISE_NEWS_ACTS = Object.freeze([['ledger', '원장으로'], ['done', '받음'], ['dismissed', '무시']]);
// 상대 약속 소식 → 원장 쓰기요청 글(챙길 것 약속과 같은 모양, 근거는 출처 이름만 — 사람 이름·연락처 없음).
export const promiseNewsLedger = r => ledgerRequestText({summary: newsText(r), due: '', evidence: '', source_kind: '', source_day: r?.day || ''})
  .replace('- 출처: WORK ON+ 기록', `- 출처: WORK ON+ 소식(${r?.source === 'telegram' ? '텔레그램' : '통화'})`);

const shortDay = v => { const m = String(v ?? '').match(/^\d{4}-(\d{2})-(\d{2})/); return m ? `${Number(m[1])}/${Number(m[2])}` : ''; };
const cut = (v, n) => [...String(v ?? '')].slice(0, n).join('');
// FORGET-업무노트: 줄의 노트 갈래 버튼(row 종류 첫 글자 c·n·u·f, familyOn = 가족 기능). 가족 줄은 가족 노트만.
export const noteActsFor = (kind, familyOn) => kind === 'f' ? [NB_NOTE_ACTS.family] : familyOn ? [NB_NOTE_ACTS.work, NB_NOTE_ACTS.family] : [NB_NOTE_ACTS.work];
export const NOTE_KIND = Object.freeze({'note-work': 'work', 'note-family': 'family'});
export const candidateSource = c => c?.source_kind === 'telegram' ? 'telegram' : 'todo';
// 아래 작은 줄 왼쪽 글(출처 꼬리표 뒤). 텔레그램: 방 이름 · 날짜 · 기한. 챙길 것: '업데이트에서' 같은 원래 기록 · 날짜 · 기한.
export function candidateMeta(c) {
  const from = c?.source_kind === 'telegram' ? (c?.tg?.room_label || '') : RADAR_SOURCE_LABEL[c?.source_kind] ? `${RADAR_SOURCE_LABEL[c.source_kind]}에서` : '';
  return [from, shortDay(c?.source_day), dueLabel(c?.due) ? `기한 ${dueLabel(c.due)}` : ''].filter(Boolean).join(' · ');
}
// 할 일·일정·노트 창에 미리 채울 글. 날짜는 바꾸지 않는다(명진이 창에서 고름).
export const candidateDraft = c => ({title: cut(plainText(c?.summary), 100), // S59-20: 제목에는 마크다운 기호(`**`)를 넣지 않는다
  memo: [c?.source_kind === 'telegram' ? '텔레그램' : RADAR_SOURCE_LABEL[c?.source_kind] || '', c?.tg?.room_label || '', shortDay(c?.source_day)].filter(Boolean).join(' · ')});
// 처리 전 후보(새 것이 위, 만든 때). 이미 할 일 목록에 같은 제목이 있는 줄은 뺀다(notPlanned).
// 처리 전 제안 줄 거르기·처리 전 줄 수는 공용 한 곳(inbox-count.js)이 정한다 — 홈 점·PC 숫자와 같은 함수(HOME-점잊지말기만).
export {openCandidates};
// 여러 출처의 줄을 새 것이 위로 하나로(같은 때는 들어온 순서 그대로).
export const newestFirst = items => items.map((x, i) => [x, i]).sort((a, b) => String(b[0].at || '').localeCompare(String(a[0].at || '')) || a[1] - b[1]).map(([x]) => x);
const taskTitles = () => (window.KPTUGoogleTasks?.peekTasks?.()?.tasks || []).filter(t => t?.status !== 'completed').map(t => t.title);

// MU2-2 FORGET-보낼곳: 잊지 말기 줄 ⋯ [보낼 곳…] 하위 창 하나 — 처리 전 줄(이 파일)과 업데이트 줄(basket.js 줄 메뉴)이 같이 쓴다.
// 창은 공용 고르기 창(choice-sheet.js: 폰은 누른 ⋯ 아래 작은 창·자리가 없으면 아래에서 올라오는 판, PC는 ⋯ 옆 작은 창, Esc·뒤로가기·바깥 누름으로 닫힘) 그대로.
// send: forgetMenu().send, hint: AI가 고른 동작(창 안에서도 굵게), onPick(act)는 창이 닫힌 뒤(뒤로가기 기록 정리·초점 복귀 뒤) 불린다 — 줄 메뉴 항목과 같은 길.
let sendSheet = null, sendNow = null;
export function openForgetSend(trigger, {send = [], hint = '', onPick = () => {}} = {}) {
  sendSheet ||= createChoiceSheet({id: 'forgetSendSheet', titleId: 'forgetSendSheetTitle', historyKey: 'kptuForgetSend', canOpen: () => !!sendNow, choices: async () => {},
    render: () => ({title: '보낼 곳', html: sendHtml(sendNow?.send || [], sendNow?.hint || '')}),
    onSelect: (kind, act) => { const pick = sendNow?.onPick; if ((sendNow?.send || []).some(it => it.act === act)) queueMicrotask(() => sendSheet.close().then(() => pick?.(act))); }});
  sendNow = {send, hint, onPick};
  return sendSheet.open('send', trigger);
}

// host: 줄을 그릴 <ul>(바깥 칸은 notice-box 'list' 톤). statusEl: 목록 아래 상태 줄.
// updates(): {loading, items:[{id, at, body, meta, below, tail, attrs, open}]} — basket.js가 처리 전(미분류) 업데이트 줄 재료를 준다.
// onUpdateAct(id, act, button): 업데이트 줄 버튼(task·event·note·note-work·note-family·done·noted·dismissed).
// radarPromises(): 찾기가 돌려준 상대 약속(저장하지 않음, todo-radar.js) — 처리 전 맨 아래 같은 줄로, 버튼은 [원장으로](쓰기요청 글 복사) 하나. 세지 않는다.
export function mountForgetList(host, {rt = window.KPTURuntime, win = window, statusEl = null, updates = () => ({loading: false, items: []}), onUpdateAct = () => {}, radarPromises = () => [], openSource = () => {}, updateCount = () => null} = {}) {
  if (!host) return null;
  let rows = [], cState = 'loading', notes = [], fOn = false, fWs = '', run = 0, status = '', scope = radarScope(rt);
  let query = ''; // S70-57 UI-메뉴별검색: '잊지 말기에서 찾기' 글자(맨 위 칸, basket.js가 setQuery로 넘김). 메모리만, 거르기는 아래 items() 한 곳.
  let news = [], nOn = false, nPicks = false, nRun = 0; // 소식 줄(FORGET-소식합치기)
  const busy = new Set(), openBundles = new Set();
  let fKnown = false; // 가족 기능 판정이 끝났나 — 끝나기 전에는 목록을 그리지 않는다(한 목록이었다가 두 묶음으로 바뀌는 깜박임 방지)
  const shutMem = new Map(); // 묶음 접힘: 서버 view_prefs.forget_shut이 기준, 서버가 거절하면 이번 접속만 이 메모리(기기 저장 없음)
  const groupShut = name => shutMem.has(name) ? shutMem.get(name) : !!viewPrefs.getForgetShut?.(name);
  const ws = () => rt.context?.read?.()?.workspace?.id || '';
  const changed = () => win.dispatchEvent(new CustomEvent(CHANGED, {detail: {reload: true}}));
  const byId = id => rows.find(r => r.id === id);
  const say = text => { status = text; paint(); };

  // 줄 ⋯(처리 전 줄마다 하나 — 우클릭·꾹 누르기도 같은 메뉴). MU2-2 FORGET-보낼곳: [할 일로][보낼 곳…], 챙길 것 줄만 가는 줄 뒤 [내 일 아님]
  // (notice-box.mjs forgetMenu 한 표). 줄 버튼 [이미 함][참고함][무시]는 메뉴에 두지 않는다. [보낼 곳…] = 하위 창(openForgetSend) — 그 줄의 노트 갈래(noteActsFor)·[일정으로]·[다른 노트에].
  const rowKind = key => String(key || '').slice(0, 1);
  const rowMenu = key => {
    const kind = rowKind(key), c = kind === 'c' ? byId(key.slice(2)) : null;
    return forgetMenu({notes: noteActsFor(kind, fOn), notMine: !!c && candidateSource(c) === 'todo'});
  };
  const rowHint = key => { const k = CSS.escape(key); return host.querySelector(`[data-nbx-row="${k}"][data-nbx-menu-hint],[data-nbx-row="${k}"] [data-nbx-menu-hint]`)?.dataset.nbxMenuHint || ''; }; // AI가 고른 버튼은 메뉴에서도 굵게
  const more = createAnchoredMenu({id: 'forgetRowMenu', className: 'radar-row-menu', label: '잊지 말기 줄 메뉴', historyKey: 'kptuForgetRowMenu',
    key: trigger => trigger.dataset.forgetMore, canOpen: trigger => !trigger.disabled, row: trigger => trigger.closest('[data-nbx-row]'),
    render: key => menuHtml(rowMenu(key), {hint: rowHint(key)}),
    onAction: (button, active) => {
      const key = active.trigger.dataset.forgetMore, act = button.dataset.nbxMenuAct;
      if (act === NB_SEND_ACT) { void openForgetSend(active.trigger, {send: rowMenu(key).send, hint: rowHint(key), onPick: a => rowAct(key, a, active.trigger.isConnected ? active.trigger : host.querySelector(`[data-forget-more="${CSS.escape(key)}"]`) || active.trigger)}); return; }
      if (act !== 'not-mine') { rowAct(key, act, active.trigger); return; }
      const c = rowKind(key) === 'c' ? byId(key.slice(2)) : null;
      if (!c || c.status !== 'open' || busy.has(c.id)) return;
      void notMine(c);
    }});

  function items() {
    const out = [];
    // PCM2: 넓은 화면이면 줄 ⋯ 없음(그 줄 우클릭·꾹 누르기 = 같은 메뉴, 아래 bindRowMenuInput). 그릴 때 한 번 묻는다(공용 판정 한 곳).
    const dots = rowDotsShown({touchPath: true}); // PCM4: 꾹 누르기 = 메뉴(bindRowMenuInput)
    // 잠금 대상 아님(명진 12/3 15:55 "잊지말기는 걍 잠그지마"): 잊지 말기 줄은 통화·텔레그램을 잠가도 가리지 않고 모두 그린다. 다른 화면의 잠금은 그대로.
    // 찾기: 줄 글(요청·제안 글, 아래 작은 줄)이 맞는 줄만 — 공용 판정(띄어쓰기 무시·오타·초성·앞부분, 비슷한 말, S70-67).
    const q = query.trim().toLowerCase(), find = q ? (win.KPTUScreenFind?.findFor?.('forget', query) || compileFind(query)) : null, hit = (...parts) => !find || !!(find.hit || find.best)(...parts.filter(Boolean));
    // FORGET-기본이미함(S70-20b): 처리 전 업무 제안 중 ★(마감·직접 부름)는 맨 위에 한 줄씩, 어제 들어온 나머지는 '어제 들어온 요청 n개' 한 줄 묶음.
    // 묶음은 그냥 두면 서버 예약(app_forget_auto_expire)이 다음 날 0시(서울)에 '이미 함(지남)'으로 옮긴다 — 화면은 묶어 보이기만 한다.
    const stars = [], bundle = [], today = seoulDateKey();
    for (const c of openCandidates(rows, taskTitles())) {
      const s = candidateSource(c);
      if (!hit(plainText(c.summary), candidateMeta(c))) continue;
      const star = starredCandidate(c), into = star ? stars : bundleDay(c, today, d => seoulDateKey(d)) ? bundle : out;
      into.push({at: c.created_at, html: rowHtml({id: `c:${c.id}`, body: c.summary, meta: candidateMeta(c), src: SOURCE_TAG[s], busy: busy.has(c.id), notes: noteActsFor('c', fOn),
        // 내용을 누르면 원래 기록(업데이트·노트·사업 보고·조직 기록·텔레그램 방)을 연다 — 기존 출처 열기 길(todo-radar.js openSource).
        open: {attrs: `data-forget-source="${esc(c.id)}" aria-label="${esc(`${plainText(c.summary)} — 출처 열기: ${sourceText(c)}`)}"`},
        more: `data-forget-more="c:${esc(c.id)}"`, dots, attrs: `data-forget-src="${s}"${star ? ' data-nbx-star' : ''}`})});
    }
    const famOut = [];
    if (fOn) {
      for (const n of notes) { if (hit(n.body, metaLine(n))) famOut.push({at: n.at || n.day, html: rowHtml({id: `f:${n.id}`, body: n.body, meta: metaLine(n), src: SOURCE_TAG.family, busy: busy.has(`f:${n.id}`), notes: noteActsFor('f', fOn),
        prefix: FIRM_LABEL[n.firmness] ? `<span class="nbx-tag">${esc(FIRM_LABEL[n.firmness])}</span> ` : '', more: `data-forget-more="f:${esc(n.id)}"`, dots, attrs: 'data-forget-src="family"'})}); }
    }
    if (nOn) {
      for (const r of openNews(news, nPicks)) {
        const label = newsText(r);
        if (!hit(label)) continue;
        out.push({at: r.at, html: rowHtml({id: `n:${r.id}`, body: label, meta: shortDay(r.day), src: NEWS_SOURCE_TAG[r.source], busy: busy.has(`n:${r.id}`),
          open: {attrs: `data-forget-news-open="${esc(r.id)}" aria-label="${esc(`${label} — 원본 ${r.source === 'telegram' ? '텔레그램' : '통화'} 열기`)}"`},
          notes: noteActsFor('n', fOn), hint: NEWS_HINT[r.kind] || '', why: r.reason, more: `data-forget-more="n:${esc(r.id)}"`, dots, attrs: `data-forget-src="news"`})});
      }
    }
    for (const u of updates().items || []) if (hit(u.text ?? u.body, u.meta)) out.push({at: u.at, html: rowHtml({id: `u:${u.id}`, body: u.body, meta: u.meta, src: SOURCE_TAG.update, busy: !!u.busy,
      notes: noteActsFor('u', fOn), open: u.open, tail: u.tail || '', below: u.below || '', attrs: `data-forget-src="update" ${u.attrs || ''}`})});
    if (bundle.length) {
      const rowsIn = newestFirst(bundle), shut = !openBundles.has('yesterday');
      out.push({at: rowsIn[0].at, html: groupHtml({key: 'yesterday', label: `어제 들어온 요청 ${bundle.length}개`, faint: '· 두면 내일 이미 함', rows: rowsIn.map(x => x.html), open: !shut})});
    }
    const sorted = [...newestFirst(stars), ...newestFirst(out)];
    // 상대 약속: 맨 아래(시각 없음). 세지 않는다(상대가 할 일).
    // S61-11 FORGET-요청방향 2단계(명진 11/13 05:19): 내가 남에게 부탁해 상대가 하기로 한 일은 어느 길에서 왔든 여기 한 곳에 모은다. 꼬리표 = '상대 약속 · 출처'.
    // - 챙길 것 찾기가 돌려준 약속(radarPromises, 저장하지 않음): 버튼 [원장으로] 하나(그대로).
    // - 소식(통화·텔레그램, 서버 표 종류 promise): [원장으로][받음][무시] — 받음·무시는 소식 줄의 기존 상태 길(되돌리기 있음).
    if (cState === 'ok') (radarPromises() || []).forEach((p, i) => hit(p.summary) && sorted.push({html: rowHtml({id: `p:${i}`, body: p.summary, src: `${SOURCE_TAG.promise} · ${SOURCE_TAG.todo}`,
      meta: [RADAR_SOURCE_LABEL[p.source_kind] || '', dueLabel(p.due) ? `기한 ${dueLabel(p.due)}` : ''].filter(Boolean).join(' · '), acts: [['ledger', '원장으로']], attrs: 'data-forget-src="promise" data-inbox-promise'})}));
    if (nOn) for (const r of promiseNews(news)) {
      const label = newsText(r);
      if (!hit(label)) continue;
      sorted.push({html: rowHtml({id: `n:${r.id}`, body: label, meta: shortDay(r.day), src: `${SOURCE_TAG.promise} · ${r.source === 'telegram' ? '텔레그램' : '통화'}`, busy: busy.has(`n:${r.id}`),
        open: {attrs: `data-forget-news-open="${esc(r.id)}" aria-label="${esc(`${label} — 원본 ${r.source === 'telegram' ? '텔레그램' : '통화'} 열기`)}"`},
        why: r.reason, acts: PROMISE_NEWS_ACTS, attrs: 'data-forget-src="promise" data-forget-promise-news'})});
    }
    // V89-HM2 FORGET-두묶음(2026-12-08 사용자 결정 시안 C, docs/design/approved/home-forget-two-groups.html): 가족 기능이 켜진 작업공간(서버 판정 hasFamily)에서만
    // 목록을 '업무 n'·'가족 n' 두 묶음(접는 머리 줄)으로 가른다. 묶음 안은 새 것이 위. 가족 기능이 없으면 머리 줄 없이 지금처럼 한 목록. 홈 입구 줄은 합계만(home-asks.js, 그대로).
    if (!fOn) return sorted;
    // V90-HM5 FORGET-색으로묶기(2026-12-08 사용자 결정 이슈 3776, 시안 docs/design/approved/home-forget-color-groups.html): 머리 줄 글자는 기억할 것 상자 머리와 같은 꼴
    // '업무 · 잊지 말기 제안 n'·'가족 · 잊지 말기 제안 n'(앞 표시 ■·● 없음). 업무·가족은 바탕색으로 가른다. 위·아래 기억할 것 상자와의 순서·색은 CSS 한 곳(ui-standard.css)이 정한다.
    const fam = newestFirst(famOut), shown = (kind, label, rowsIn) => ({html: groupHtml({key: kind, kind, label: `${label} · 잊지 말기 제안`, count: rowsIn.length, rows: rowsIn.map(x => x.html), open: !groupShut(kind)})});
    return sorted.length || fam.length ? [shown('work', '업무', sorted), shown('family', '가족', fam)] : [];
  }
  // FILES-다시그리기메뉴자리: 메뉴가 열린 채 다시 그려도(재조회·다른 화면 알림) 열린 ⋯ 메뉴는 같은 줄의 새 칸에 붙는다(공용 keepMenus).
  function paint() { return keepMenus([more], {attrs:['data-forget-more']}, paintNow); }
  function paintNow() {
    // UI-앱안알림 3단계(A4) → S52-20: 메뉴 '홈' 표시는 홈 '잊지 말기' 한 줄과 같은 숫자(처리 안 한 수, 새 읽기 없음).
    { const n = api.openCount(updateCount()); if (n !== null) setHomeAsks(n); }
    const list = items(), u = updates();
    const focus = host.contains(document.activeElement) ? {row: document.activeElement.closest('[data-nbx-row]')?.dataset.nbxRow, act: document.activeElement.dataset.nbxAct || ''} : null;
    if (list.length && fKnown) host.innerHTML = list.map(x => x.html).join('');
    // 업데이트를 읽는 동안의 기다림은 정리함의 상태 줄(basket.js)이 보인다. 여기서는 후보만 기다릴 때 그린다(기다림 표시 하나).
    else if (u.loading && fKnown) host.innerHTML = '';
    else if (cState === 'loading' || !fKnown) host.innerHTML = `<li>${waitHtml({rows: 2})}</li>`;
    else host.innerHTML = `<li>${emptyHtml('없음', {attrs: 'data-forget-empty'})}</li>`;
    if (statusEl) {
      const fail = cState === 'failed' ? 'AI 제안을 불러오지 못했어요. <button type="button" class="row-act" data-forget-retry>다시 시도</button>' : '';
      statusEl.innerHTML = [esc(status), fail].filter(Boolean).join(' ');
    }
    if (focus?.row) host.querySelector(`[data-nbx-row="${CSS.escape(focus.row)}"] ${focus.act ? `[data-nbx-act="${CSS.escape(focus.act)}"]` : 'button'}`)?.focus({preventScroll: true});
  }

  async function loadCandidates() {
    const mine = ++run; scope = radarScope(rt);
    const r = await freshRead(() => readInboxCandidates(rt)); // UI-바로반영: 방금 뺀 줄의 쓰기가 들어간 뒤에 읽는다(옛 목록이 되살리지 않게)
    if (mine !== run || scope !== radarScope(rt)) return;
    cState = r.missing ? 'missing' : r.ok ? 'ok' : 'failed';
    rows = r.ok ? r.rows : [];
    paint();
  }
  async function loadFamily() {
    const workspace = ws();
    if (!workspace) { fOn = false; notes = []; fKnown = true; return; }
    if (fWs !== workspace) { fWs = workspace; fKnown = false; fOn = await hasFamily(rt).catch(() => false); }
    if (!fOn) { notes = []; fKnown = true; paint(); return; }
    try { const got = await readNotes(rt, workspace); if (workspace === ws()) { notes = got; fKnown = true; paint(); } }
    catch { notes = []; fKnown = true; paint(); } // 못 읽으면 가족 줄만 빠진다(업무 화면에 오류 줄을 남기지 않음)
  }
  // 소식(FORGET-소식합치기): 운영자 작업공간에서만 읽는다(서버가 다시 판정). 저장된 줄을 먼저 그리고, 오늘 고르기를 부탁해 새로 골랐으면 다시 읽는다.
  async function loadNews() {
    const mine = ++nRun, owner = radarScope(rt), live = () => mine === nRun && owner === radarScope(rt);
    const on = await newsOn(rt).catch(() => false);
    if (!live()) return;
    nOn = on;
    if (!on) { news = []; paint(); return; }
    const first = await readNews(rt);
    if (!live()) return;
    if (first.missing) { nOn = false; news = []; paint(); return; }
    if (first.ok) { news = first.rows; nPicks = !!first.picks; paint(); }
    if (await pickTodayNews(rt) && live()) { const again = await readNews(rt); if (live() && again.ok) { news = again.rows; nPicks = !!again.picks; paint(); } }
  }
  const refresh = () => Promise.all([loadCandidates(), loadFamily(), loadNews()]);

  // 노트 줄 되돌리기 한 번: 노트에 더한 그 한 줄 빼기(family-note-send.js undoDone) → 줄 되살리기(reopen). 빼기가 안 되면 줄도 그대로 두고,
  // 빼기만 되고 되살리기가 안 되면 그대로 알린다(반쯤 된 것을 숨기지 않음). saved = {kind: 'line', noteId, line}.
  const SAVED_UNDO = {failed: '되돌리지 못했어요. 다시 시도해 주세요.', half: '노트에서는 뺐지만 이 줄을 다시 보이게 하지 못했어요. [최신화]를 눌러 주세요.', done: '노트에서 빼고 다시 보이게 했어요.'};
  async function undoSaved(saved, reopen) {
    try { const {undoDone} = await import('./family-note-send.js'); await undoDone(rt, saved); } catch { return {status: 'failed', message: SAVED_UNDO.failed}; }
    let back = false;
    try { back = await reopen(); } catch { back = false; }
    return back ? {status: 'done', message: SAVED_UNDO.done} : {status: 'failed', message: SAVED_UNDO.half};
  }
  // ── FORGET-업무노트 [업무 노트에]·[가족 노트에]: 고르기 창 없이 그 노트 맨 아래 한 줄 → 그 줄을 처리한 것으로(되돌리기는 노트의 그 줄까지 뺀다) ──
  // 업무 노트가 아직 없으면 누른 버튼 옆에서 폴더를 한 번 고른다(닫으면 아무것도 안 씀). 넣은 줄은 {kind: 'line', noteId, line}(undoSaved가 뺀다).
  const lineDone = kind => `${kind === 'work' ? '업무' : '가족'} 노트에 넣었어요`;
  async function lineKeep(key, kind, line, anchor, finish) {
    if (busy.has(key) || !line) return;
    busy.add(key); // 폴더 고르기 창이 누른 버튼 옆에 뜨도록 다시 그리지 않는다(두 번 누름만 막음)
    let sent = null;
    try { const {addLineHere} = await import('./family-note-send.js'); sent = await addLineHere(rt, {kind, line, anchor}); }
    catch { busy.delete(key); say('노트에 넣지 못했어요. 다시 눌러 주세요'); return; }
    busy.delete(key);
    if (!sent) { paint(); return; }
    await finish({kind: 'line', noteId: sent.noteId, line: sent.line}, lineDone(kind));
  }

  // ── 소식 줄(FORGET-소식합치기 → 소식바로잡기): 다른 줄과 같은 버튼. 상태는 표가 허락한 값뿐 — 처리하면 kept, [참고함]은 noted, ×는 dropped ──
  const newsById = id => news.find(r => r.id === id);
  // FORGET-처리전만: 처리하면 줄이 빠지고 늘 되돌리기 알림 하나. kept = 되돌려도 남는 것(만든 할 일·일정·노트) 한마디.
  async function newsMark(r, next, done, undo = false, saved = null, kept = '') {
    const key = `n:${r.id}`;
    if (busy.has(key) || r.status !== 'suggested') return;
    busy.add(key); status = ''; paint();
    let ok = false;
    try { ok = await decideNews(rt, r.id, next, next === 'kept' ? r.line : null); } catch { ok = false; }
    busy.delete(key);
    if (!ok) { say(next === 'kept' && (!undo || kept) ? '만들었지만 이 줄은 목록에서 빼지 못했어요. ×로 빼 주세요.' : '저장하지 못했어요. 다시 눌러 주세요'); return; }
    r.status = next; r.decidedAt = new Date().toISOString(); say(done);
    if (saved) offerUndoNotice({text: done, onUndo: () => undoSaved(saved, async () => {
      const back = await decideNews(rt, r.id, 'suggested');
      if (back) { r.status = 'suggested'; r.decidedAt = ''; status = ''; paint(); }
      return back;
    })});
    else if (undo) offerUndoNotice({text: done, onUndo: async () => {
      let back = false;
      try { back = await decideNews(rt, r.id, 'suggested'); } catch { back = false; }
      if (!back) return {status: 'failed', message: '되돌리지 못했어요. 다시 시도해 주세요.'};
      r.status = 'suggested'; r.decidedAt = ''; status = ''; paint();
      return {status: 'done', message: kept ? `다시 보이게 했어요. ${kept}` : '다시 보이게 했어요.'};
    }});
  }
  // FORGET-참고함: 모든 출처가 같은 알림 글.
  const NOTED_DONE = '참고했어요.';
  const KEPT = Object.freeze({task: '만든 할 일은 그대로예요.', event: '만든 일정은 그대로예요.', note: '저장한 노트는 그대로예요.'});
  // FORGET-노트고르기(요청함 11/09 13:34, 명진 13:37): 업무 줄 [노트]는 노트 창 제목 줄 앞 [새 노트 ▾][폴더 ▾](note-pick.js).
  // 기본은 새 노트 · 폴더 '01. 업무메모'(그 폴더가 없으면 폴더 없음), 기존 노트는 미리 고르지 않는다. 기존 노트를 고르면 그 노트 끝에 더한다.
  // FORGET-노트작은창(요청함 11/09 21:39, 명진 21:42): [노트로]는 큰 창 대신 누른 줄 아래 작은 창(note-quick.js)이 먼저 뜨고, 길게 쓸 때만 [크게 수정 ↗]로 큰 창.
  async function openWorkNote(text, done, anchor = null) {
    const [{openNoteWindow}, {createNoteTarget}, {createNoteFolderPick}] = await Promise.all([import('./note-window.js'), import('./note-pick.js'), import('./note-folder-pick.js')]);
    const pick = createNoteFolderPick({rt, initial: WORK_NOTE_FOLDER, title: '노트를 넣을 폴더'});
    void pick.load();
    const args = {rt, text, noteFolder: {label: pick.label, open: pick.open, get: pick.get, put: pick.put, watch: pick.watch, close: pick.close, write: true},
      target: createNoteTarget({rt}), onClose: ({saved}) => { if (saved) done(); }};
    if (!anchor?.isConnected) return openNoteWindow(args);
    const rowKey = anchor.closest('[data-nbx-row]')?.dataset.nbxRow || '';
    const {openNoteQuick} = await import('./note-quick.js');
    // UI-잊지말기줄단추: 폰은 [노트로]가 줄 ⋯ 안 — 다시 그린 뒤에는 보이는 [노트로], 없으면 그 줄의 ⋯ 옆.
    const shown = el => el && el.getClientRects().length ? el : null;
    return openNoteQuick({...args, anchor, reanchor: () => {
      const row = rowKey ? [...document.querySelectorAll('[data-nbx-row]')].find(r => r.dataset.nbxRow === rowKey) : null;
      return shown(row?.querySelector('[data-nbx-act="note"]')) || shown(row?.querySelector('.nbx-more')) || null;
    }});
  }
  async function newsAct(r, act, button) {
    if (r.status !== 'suggested' || busy.has(`n:${r.id}`)) return;
    const text = newsText(r), memo = [NEWS_SOURCE_TAG[r.source], shortDay(r.day)].filter(Boolean).join(' · '), mine = radarScope(rt), live = () => mine === radarScope(rt);
    if (act === 'dismissed') return newsMark(r, 'dropped', '무시했어요.', true);
    if (act === 'noted') return newsMark(r, 'noted', NOTED_DONE, true);
    if (act === 'done') return newsMark(r, 'kept', r.kind === 'promise' ? '받음으로 뺐어요.' : '이미 한 일로 뺐어요.', true);
    if (NOTE_KIND[act]) return lineKeep(`n:${r.id}`, NOTE_KIND[act], listLine(text, memo), button, (saved, done) => newsMark(r, 'kept', done, false, saved));
    if (act === 'ledger') { void copyText(promiseNewsLedger(r)).then(ok => say(ok ? '원장에 넣을 약속 문구를 복사했어요.' : '복사하지 못했어요.')); return; }
    if (act === 'task') {
      try {
        await Promise.all([import('./organization-order.js'), import('./google-tasks.js')]);
        win.KPTUGoogleTasks.openEditor(null, {title: cut(text, 100), memo, onCreated: () => { if (live()) void newsMark(r, 'kept', '할 일로 만들었어요', true, null, KEPT.task); }});
      } catch { say('할 일 창을 열지 못했어요'); }
      return;
    }
    if (act === 'event') {
      if (!win.KPTUEventCreate?.open) { say('일정 창을 열지 못했어요'); return; }
      win.KPTUEventCreate.open({title: cut(text, 100), memo, onCreated: () => { if (live()) void newsMark(r, 'kept', '일정으로 만들었어요', true, null, KEPT.event); }});
      return;
    }
    if (act === 'note') {
      try {
        await openWorkNote(`${text}\n\n${memo}`, () => { if (live()) void newsMark(r, 'kept', '노트로 저장했어요', true, null, KEPT.note); }, button);
      } catch { say('노트 창을 열지 못했어요'); }
    }
  }

  // ── 챙길 것·텔레그램 후보 줄(기존 정리함 챙길 것·나한테 온 요청 길 그대로) ──
  // UI-바로반영(이슈 3885): 줄은 누르는 즉시 목록에서 빠지고(알림·[되돌리기]도 곧바로) 서버 쓰기·결과 기록은 quick-act.js 줄로 뒤에서.
  //   같은 줄은 차례대로(되돌리기는 앞 쓰기가 끝난 뒤 — 결과 기록 번호를 알아야 지운다). 서버가 거절하면 줄이 돌아오고 '저장하지 못했어요 [다시 시도]'.
  const OPEN = {status: 'open', decided_at: null, outcome: undefined};
  const putCand = (c, v) => () => { Object.assign(c, v); if (v.outcome === undefined) delete c.outcome; status = ''; paint(); changed(); };
  function decideCandidate(c, runIt, outcome, done, undo = null, saved = null, kept = '') {
    const was = {status: c.status, decided_at: c.decided_at ?? null, outcome: c.outcome};
    const next = {status: outcome === 'dismissed' || outcome === 'already_tasked' || outcome === 'noted' ? 'dismissed' : outcome === 'tasked' ? 'tasked' : 'done', outcome, decided_at: new Date().toISOString()};
    const ref = {feedbackId: null}, key = 'forget:' + c.id;
    const first = quickAct({key, apply: putCand(c, next), revert: putCand(c, was),
      send: async () => { if (!(await runIt())) throw new Error('save'); ref.feedbackId = await logFeedback(c, outcome, {rt}); }});
    say(done);
    const reopenNow = () => quickAct({key, apply: putCand(c, OPEN), revert: putCand(c, next),
      send: async () => {
        const back = await (undo === 'tasked' ? unlinkCandidate(c.id, rt) : reopenCandidate(c.id, rt, undo || outcome)); // 할 일로 보낸 줄은 이은 할 일 번호도 비운다
        if (!back) throw new Error('reopen');
        if (ref.feedbackId) await dropFeedback(ref.feedbackId, rt);
      }});
    // 노트에 넣은 줄(saved): 노트의 그 줄까지 빼야 해서 서버 일이 끝난 뒤 결과를 알린다(앞 쓰기가 끝나기를 기다림).
    if (saved) offerUndoNotice({text: done, onUndo: async () => { await first; return undoSaved(saved, async () => {
      const back = await reopenCandidate(c.id, rt, outcome);
      if (back) { if (ref.feedbackId) await dropFeedback(ref.feedbackId, rt); putCand(c, OPEN)(); }
      return back;
    }); }});
    else if (undo) offerUndoNotice({text: done, onUndo: () => { reopenNow(); return {status: 'done', message: kept ? `다시 보이게 했어요. ${kept}` : '다시 보이게 했어요.'}; }});
    return first;
  }
  // [할 일로]: 어느 줄이든(AI 제안·텔레그램) 제목·출처 연결을 채운 할 일 창을 연다 — 고쳐서 저장하면 tasked(결과 기록 tasked), 되돌리기는 이은 할 일 번호를 비운다.
  // (2026-11-27 사용자 결정: AI 제안 줄의 옛 [수정해서 할 일로]와 합침. 창만 열고 닫으면 줄·기록은 그대로.)
  async function candidateTask(c) {
    const draft = candidateDraft(c), mine = radarScope(rt), live = () => mine === radarScope(rt);
    try {
      await Promise.all([import('./organization-order.js'), import('./google-tasks.js')]);
      win.KPTUGoogleTasks.openEditor(null, {title: draft.title, memo: draft.memo, links: taskLinks(c),
        onCreated: taskId => { if (live()) void decideCandidate(c, () => markTasked(c.id, taskId, rt, new Date(), null), 'tasked', '할 일로 만들었어요', 'tasked', null, KEPT.task); }});
    } catch { say('할 일 창을 열지 못했어요'); }
  }
  async function candidateAct(c, kind, button) {
    if (c.status !== 'open' || busy.has(c.id)) return;
    const draft = candidateDraft(c), mine = radarScope(rt), live = () => mine === radarScope(rt);
    if (NOTE_KIND[kind]) return lineKeep(c.id, NOTE_KIND[kind], listLine(plainText(c.summary), draft.memo), button, (saved, done) => decideCandidate(c, () => markDone(c.id, rt), 'done', done, null, saved));
    if (kind === 'dismissed') return decideCandidate(c, () => dismissCandidate(c.id, rt), 'dismissed', '무시했어요.', 'dismissed');
    // [참고함]: 후보 상태는 [무시]와 같은 dismissed(목록에서 빠짐), 무시와 다른 점은 결과 기록 noted(AI 찾기 예시 '알려 주면 도움'). 되돌리기는 둘 다.
    if (kind === 'noted') return decideCandidate(c, () => dismissCandidate(c.id, rt), 'noted', NOTED_DONE, 'dismissed');
    if (kind === 'done') return decideCandidate(c, () => markDone(c.id, rt), 'done', '이미 한 일로 뺐어요.', 'done');
    if (kind === 'task') return candidateTask(c);
    if (kind === 'event') {
      if (!win.KPTUEventCreate?.open) { say('일정 창을 열지 못했어요'); return; }
      win.KPTUEventCreate.open({title: draft.title, memo: draft.memo, onCreated: () => { if (live()) void decideCandidate(c, () => markDone(c.id, rt), 'done', '일정으로 만들었어요', 'done', null, KEPT.event); }});
      return;
    }
    if (kind === 'note') {
      try {
        await openWorkNote(`${c.summary}\n\n${draft.memo}`, () => { if (live()) void decideCandidate(c, () => markDone(c.id, rt), 'done', '노트로 저장했어요', 'done', null, KEPT.note); }, button);
      } catch { say('노트 창을 열지 못했어요'); }
    }
  }
  // 묶음을 펼친 채로 다시 그리기(줄을 처리해도 접히지 않게). 이 화면 동안만 기억한다(저장하지 않음).
  host.addEventListener('toggle', e => {
    const b = e.target?.closest?.('[data-nbx-group]'), kind = b?.dataset.nbxKind;
    // V89-HM2: 업무·가족 묶음의 접힘은 서버(view_prefs.forget_shut)에 기억한다. 그릴 때 생기는 toggle은 값이 같아 저장하지 않는다.
    if (kind && FORGET_GROUPS.includes(kind) && groupShut(kind) === !!e.target.open) { shutMem.set(kind, !e.target.open); void viewPrefs.setForgetShut?.(kind, !e.target.open); }
  }, true);
  host.addEventListener('toggle', e => { const b = e.target?.closest?.('[data-nbx-group]'); if (!b || b.dataset.nbxKind) return; if (e.target.open) openBundles.add(b.dataset.nbxGroup); else openBundles.delete(b.dataset.nbxGroup); }, true);
  // [내 일 아님]: [무시]처럼 빼고, 다음 찾기에서 비슷한 것을 거르는 예시를 남긴다(기존 길). [되돌리기]는 둘 다 되돌린다.
  // UI-바로반영(이슈 3885): 줄은 곧바로 빠지고 서버는 뒤에서(위 decideCandidate와 같은 줄).
  function notMine(c) {
    if (c.status !== 'open' || busy.has(c.id)) return;
    const was = {status: c.status, decided_at: c.decided_at ?? null, outcome: c.outcome}, next = {status: 'dismissed', outcome: 'not_mine', decided_at: new Date().toISOString()};
    const ref = {r: null}, key = 'forget:' + c.id;
    quickAct({key, apply: putCand(c, next), revert: putCand(c, was),
      send: async () => { const r = await markNotMine(c, rt); if (!r?.ok) throw new Error('save'); ref.r = r; }});
    offerUndoNotice({text: '내 일 아님으로 뺐어요.', onUndo: () => { // 예시를 남겼는지는 서버 답 뒤에야 알므로 알림은 사실만
      quickAct({key, apply: putCand(c, OPEN), revert: putCand(c, next),
        send: async () => { if (!(await undoNotMine(c.id, ref.r?.exampleId, rt, ref.r?.feedbackId))) throw new Error('reopen'); }});
      return {status: 'done', message: '다시 보이게 했어요.'};
    }});
  }

  // ── 가족 줄(기존 잊지 말기 길 그대로: 상태 new → kept·tasked·scheduled·dismissed·noted) ──
  async function familyChange(n, next, text) {
    const key = `f:${n.id}`;
    busy.add(key); status = ''; paint();
    try { await decideFamily(rt, ws(), n.id, next); }
    catch { busy.delete(key); say('저장하지 못했어요. 다시 눌러 주세요'); return false; }
    busy.delete(key); notes = notes.filter(x => x.id !== n.id); say(text);
    return true;
  }
  function familyUndo(n, text, done = null, kept = '') {
    offerUndoNotice({text, onUndo: async () => {
      try { await decideFamily(rt, ws(), n.id, 'new'); } catch { return {status: 'failed', message: '되돌리지 못했어요. 다시 시도해 주세요.'}; }
      notes = [{...n, status: 'new'}, ...notes.filter(x => x.id !== n.id)]; status = ''; paint();
      // [이미 함]이면 노트에 더한 그 줄도 뺀다(못 빼면 제안만 돌아오고 알린다).
      if (done) {
        try { const {undoDone} = await import('./family-note-send.js'); await undoDone(rt, done); }
        catch { return {status: 'done', message: '제안은 돌렸지만 노트의 줄은 남았어요'}; }
      }
      return {status: 'done', message: kept ? `되돌렸어요. ${kept}` : '되돌렸어요.'};
    }});
  }
  async function familyAct(n, kind, trigger) {
    if (busy.has(`f:${n.id}`)) return;
    const draft = draftOf(n);
    if (kind === 'dismissed') { if (await familyChange(n, 'dismissed', '삭제했어요')) familyUndo(n, '삭제했어요'); return; }
    if (kind === 'noted') { if (await familyChange(n, 'noted', NOTED_DONE)) familyUndo(n, NOTED_DONE); return; }
    // [가족 노트에]: 가족 '잊지 말기' 노트 맨 아래 한 줄(가족 줄은 업무 노트로 보내지 않는다). 되돌리기는 제안과 노트의 그 줄을 함께.
    if (kind === 'note-family') return lineKeep(`f:${n.id}`, 'family', noteLine(n), trigger, async (saved, done) => { if (await familyChange(n, 'kept', done)) familyUndo(n, done, {noteId: saved.noteId, line: saved.line}); });
    if (kind === 'done') {
      const line = noteLine(n, true);
      busy.add(`f:${n.id}`); paint();
      let sent;
      try { const {markDone: keepDone} = await import('./family-note-send.js'); sent = await keepDone(rt, {line, body: n.body}); }
      catch { busy.delete(`f:${n.id}`); say('노트에 남기지 못했어요. 다시 눌러 주세요'); return; }
      busy.delete(`f:${n.id}`);
      if (await familyChange(n, 'kept', '이미 한 일로 표시함')) familyUndo(n, '이미 한 일로 표시함', {noteId: sent?.noteId || '', line});
      return;
    }
    if (kind === 'note') {
      try {
        const {openFamilyNoteWindow} = await import('./family-note-send.js');
        await openFamilyNoteWindow({rt, line: noteLine(n), body: n.body, anchor: trigger,
          onSent: ({folderName}) => { const text = folderName ? `'${folderName}' 폴더 노트에 넣었어요` : '노트에 넣었어요'; void familyChange(n, 'kept', text).then(ok => ok && familyUndo(n, text, null, KEPT.note)); }});
      } catch { say('노트로 보내는 창을 열지 못했어요'); }
      return;
    }
    if (kind === 'task') {
      try {
        await Promise.all([import('./organization-order.js'), import('./google-tasks.js')]);
        win.KPTUGoogleTasks.openEditor(null, {title: draft.title, memo: draft.memo, onCreated: () => void familyChange(n, 'tasked', '할 일로 만들었어요').then(ok => ok && familyUndo(n, '할 일로 만들었어요', null, KEPT.task))});
      } catch { say('할 일 창을 열지 못했어요'); }
      return;
    }
    if (kind === 'event') {
      if (!win.KPTUEventCreate?.open) { say('일정 창을 열지 못했어요'); return; }
      win.KPTUEventCreate.open({title: draft.title, memo: draft.memo, onCreated: () => void familyChange(n, 'scheduled', '일정으로 만들었어요').then(ok => ok && familyUndo(n, '일정으로 만들었어요', null, KEPT.event))});
    }
  }

  // 줄 버튼과 ⋯ 메뉴 항목이 함께 쓰는 한 길(UI-잊지말기줄단추). anchor = 누른 줄 버튼 또는 그 줄의 ⋯(작은 창·고르기 창이 그 옆에 뜬다).
  function rowAct(row, act, anchor) {
    const [kind, id] = [row.slice(0, 1), row.slice(2)];
    if (kind === 'u') { onUpdateAct(id, act, anchor); return; }
    if (kind === 'c') { const c = byId(id); if (c) void candidateAct(c, act, anchor); return; }
    if (kind === 'f') { const n = notes.find(x => x.id === id); if (n) void familyAct(n, act, anchor); return; }
    if (kind === 'n') { const r = newsById(id); if (r) void newsAct(r, act, anchor); }
  }
  // PCM2(사용자 결정 2026-12-09 "꾹누르면 우클릭으로 작동"): ⋯를 그리지 않은 줄(줄 자체에 data-forget-more)은 우클릭·Shift+F10·손가락 꾹 누르기로
  // ⋯와 같은 메뉴를 누른 자리에. 잊지 말기 줄은 꾹 누르기가 다른 일(고르기·끌기)에 쓰이지 않는다(PR 겹침 표).
  bindRowMenuInput(host, {item: 'li[data-nbx-row][data-forget-more]', open: (row, at) => more.open(row, {at})});
  host.addEventListener('click', event => {
    const b = event.target.closest?.('button');
    if (!b || !host.contains(b) || b.disabled) return;
    if (openFromMeta(b)) return;
    if (b.dataset.forgetMore) { more.open(b); return; }
    if (b.dataset.forgetNewsOpen) { const r = newsById(b.dataset.forgetNewsOpen); if (r) void openNewsSource(r, rt).then(ok => { if (!ok) say('원본을 열지 못했어요.'); }, () => say('원본을 열지 못했어요. 다시 시도해 주세요.')); return; }
    const d = b.dataset;
    if (d.forgetSource) { const c = byId(d.forgetSource); if (c) openSource(c); return; }
    const act = b.dataset.nbxAct, row = b.closest('[data-nbx-row]')?.dataset.nbxRow || '';
    if (!act || !row) return;
    const [kind, id] = [row.slice(0, 1), row.slice(2)];
    if (kind !== 'p') { rowAct(row, act, b); return; }
    if (act === 'ledger') { const p = (radarPromises() || [])[Number(id)]; if (p) void copyText(ledgerRequestText(p)).then(ok => say(ok ? '원장에 넣을 약속 문구를 복사했어요.' : '복사하지 못했어요.')); }
  });
  statusEl?.addEventListener('click', event => {
    if (event.target.closest?.('[data-forget-retry]')) { cState = 'loading'; paint(); void loadCandidates(); }
  });
  win.addEventListener(CHANGED, event => {
    if (!host.isConnected || scope !== radarScope(rt)) return;
    if (event.detail?.reload && !busy.size) void loadCandidates(); else paint();
  });
  win.addEventListener('kptu:google-tasks-changed', () => { if (cState === 'ok') paint(); });
  win.addEventListener('kptu:session-changed', () => {
    if (scope === radarScope(rt)) return;
    run++; nRun++; rows = []; notes = []; news = []; nOn = false; nPicks = false; cState = 'loading'; fOn = false; fWs = ''; status = ''; busy.clear();  scope = radarScope(rt);
    paint();
  });
  const api = {refresh, paint,
    // 업데이트 줄 ⋯(basket.js 메뉴)의 [보낼 곳…] 하위 창 노트 갈래 — 이 목록 줄과 같은 판정(noteActsFor, 가족 기능 있을 때만 [가족 노트에]).
    noteActs: kind => noteActsFor(kind, fOn),
    // S70-57: 맨 위 칸 '잊지 말기에서 찾기'(basket.js registerScreenFind)가 부른다. 같은 글자면 다시 그리지 않는다.
    query: () => query, setQuery: (raw, {again} = {}) => { const next = String(raw ?? ''); if (next === query && !again) return; query = next; paint(); },
    // 처리 전 줄 수(HOME-점잊지말기만): 홈 점·PC 숫자와 같은 공용 forgetOpenCount(inbox-count.js) — 이 목록이 그리는 처리 전 줄의 출처만. 모르면 null.
    openCount: count => forgetOpenCount({candidates: cState === 'ok' ? rows : null, taskTitles: taskTitles(), family: fOn ? notes : null, news: nOn ? news : null, newsPicks: nPicks, updates: count})};
  paint();
  return api;
}
