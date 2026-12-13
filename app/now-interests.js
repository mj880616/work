import {waitHtml, failHtml, emptyHtml} from './wait-state.js';
import {cleanTopic, confirmedTopics, candidateRows, readInterestRows} from './now-model.mjs';
import {sortByName} from './name-order.mjs';
// OUTSIDE-글상세·관심환류 ④(설계 docs/design/outside-statements.md 12.6절): '관심 주제' 칸(Now ⋯ → 관심 주제, 또는 후보가 있으면 같은 ⋯ 안 '관심 주제 후보 n' — S69-70에서 목록 위 줄을 메뉴 안으로).
// 후보(AI가 서버에서 만듦, state='candidate', origin='ai')마다 [확정] [수정] [빼기], 확정한 주제마다 [고치기] [빼기], 끝에 [+ 더하기].
// 주간보고 규칙과 같은 후보 → 확정(수용·수정·삭제·추가). 뺀 것은 지우지 않고 'dropped'로 남겨 서버가 같은 후보를 다시 만들지 않게 한다.
// 저장은 모두 서버 app_now_interests(작업공간 소유자 RLS, 화면 권한: 넣기 workspace_id·topic·state·decided_at / 고치기 topic·state·decided_at·updated_at).
// 같은 표의 다른 곳·제외 줄(place·side, READ-추천)은 이 칸에 보이지 않는다(readInterestRows). 새 줄은 DB 기본값 read·like로 들어간다.
// 이 칸(box)의 유일한 그리기 주인. 확정 주제 목록은 상세 '나와의 연관'과 목록 작은 표시가 읽는다(topics()).

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const q = v => encodeURIComponent(v);
const rt = () => window.KPTURuntime;
const workspaceOf = () => rt()?.context?.read?.()?.workspace?.id || '';
// place·side는 DB 적용 전에는 없는 칸이라 이름으로 고르지 않고 '*'로 받아 화면에서 거른다(적용 전후 모두 동작).
const COLS = '*';
const saveFailNote = e => (e?.status === 409 ? '이미 있음' : e?.status ? `저장하지 못함 · HTTP ${e.status}` : '저장하지 못함 · 잠시 뒤 다시');

// defaults(HOME-읽을만한글넓힘, 홈 '읽을 만한 글' ⋯ [관심 주제]에서만): 표에 줄이 없는 기본 주제를 '확정' 칸에 '기본' 표시로 함께 보인다(서버 고르기와 같은 규칙).
// 기본 주제 [빼기] = 그 이름으로 'dropped' 줄 넣기, [수정] = 새 이름 '확정' 줄 + 기본 이름 'dropped' 줄. 저장은 늘 이 표 하나(News 화면은 defaults 없이 예전 그대로).
const DEFAULT_ID = 'default:';
export function createNowInterests({box, onChanged, defaults = []} = {}) {
  // editText: 고치는 중인 주제 칸 글. 다른 줄 저장이 끝나 다시 그려도(paint) 쓰던 글·커서가 처음 이름으로 돌아가지 않게 여기에 둔다.
  let rows = [], loaded = false, failed = false, busy = new Set(), note = '', editing = '', editText = '', draft = '';
  const keyOf = t => String(t).replace(/\s+/g, '').toLowerCase();
  // 표에 어떤 줄도 없는 기본 주제만(확정·후보·뺀 줄이 있으면 그 줄이 정한다).
  const virtualRows = () => defaults.filter(t => !rows.some(r => keyOf(r.topic) === keyOf(t))).map(t => ({id: DEFAULT_ID + t, topic: t, state: 'confirmed', isDefault: true}));
  const rowOf = id => rows.find(r => r.id === id) || virtualRows().find(r => r.id === id) || null;
  const activeTopics = except => [...rows.filter(r => r.id !== except && r.state !== 'dropped'), ...virtualRows().filter(r => r.id !== except)].map(r => r.topic);
  async function insertRow(topic, state) {
    const got = await rt().api(`/rest/v1/app_now_interests?select=${COLS}`, {method: 'POST', body: {workspace_id: workspaceOf(), topic, state, decided_at: new Date().toISOString()}, prefer: 'return=representation', singleFlight: false});
    const row = Array.isArray(got) ? got[0] : null;
    if (!row) throw new Error('save');
    rows = [...rows.filter(r => r.id !== row.id), row];
    return row;
  }

  async function load() {
    const w = workspaceOf();
    if (!w) return;
    try {
      const got = await rt().api(`/rest/v1/app_now_interests?workspace_id=eq.${q(w)}&select=${COLS}&order=created_at.asc&limit=200`, {singleFlight: false});
      rows = Array.isArray(got) ? readInterestRows(got).filter(r => typeof r.topic === 'string') : [];
      loaded = true; failed = false;
    } catch { if (!loaded) failed = true; }
    paint();
    onChanged?.();
  }
  async function patch(id, body) {
    const got = await rt().api(`/rest/v1/app_now_interests?workspace_id=eq.${q(workspaceOf())}&id=eq.${q(id)}&select=${COLS}`, {method: 'PATCH', body: {...body, updated_at: new Date().toISOString()}, prefer: 'return=representation', singleFlight: false});
    const row = Array.isArray(got) ? got[0] : null;
    if (!row) throw new Error('save');
    rows = rows.map(r => (r.id === id ? row : r));
  }
  async function act(id, fn) {
    if (busy.has(id)) return;
    busy.add(id); note = ''; paint();
    try { await fn(); } catch (e) { note = saveFailNote(e); }
    busy.delete(id); paint(); onChanged?.();
  }
  const accept = id => act(id, () => patch(id, {state: 'confirmed', decided_at: new Date().toISOString()}));
  const drop = id => act(id, () => (rowOf(id)?.isDefault ? insertRow(rowOf(id).topic, 'dropped') : patch(id, {state: 'dropped', decided_at: new Date().toISOString()})));
  function rename(id, raw) {
    const row = rowOf(id);
    if (!row) return;
    const c = cleanTopic(raw, activeTopics(id));
    if (!c.ok) { note = c.reason; paint(); return; }
    editing = '';
    if (c.topic === row.topic) { paint(); return; }
    if (row.isDefault) {
      // 기본 주제 고치기: 새 이름을 확정(뺀 줄이 있으면 그 줄을 되살림)하고 기본 이름은 뺀 줄로 남긴다.
      act(id, async () => {
        const old = rows.find(r => r.state === 'dropped' && r.topic === c.topic);
        if (old) await patch(old.id, {state: 'confirmed', decided_at: new Date().toISOString()}); else await insertRow(c.topic, 'confirmed');
        await insertRow(row.topic, 'dropped');
      });
      return;
    }
    // 후보를 고치면 그 이름으로 확정한다(수정 = 수용).
    act(id, () => patch(id, {topic: c.topic, state: 'confirmed', decided_at: new Date().toISOString()}));
  }
  async function add(raw) {
    const w = workspaceOf();
    const c = cleanTopic(raw, activeTopics(''));
    if (!w) return;
    if (!c.ok) { draft = String(raw ?? ''); note = c.reason; paint(); box?.querySelector('[data-ni-add-input]')?.focus(); return; }
    const old = rows.find(r => r.state === 'dropped' && r.topic === c.topic);
    if (old) { draft = ''; await accept(old.id); return; }
    busy.add('add'); note = ''; draft = ''; paint();
    try { await insertRow(c.topic, 'confirmed'); } catch (e) { draft = c.topic; note = saveFailNote(e); }
    busy.delete('add'); paint(); onChanged?.();
    box?.querySelector('[data-ni-add-input]')?.focus({preventScroll: true});
  }

  // UI-반복단추줄이기(2026-11-28 사용자 결정 "여러 번 반복될 때는 이런 방식의 버튼은 지양", 11-29 신고 '관심 주제 창 단추'):
  // 줄마다 붙는 [확정]·[수정]·[빼기]는 줄 오른쪽 끝 공용 자리(.row-acts) 안 글자 단추(row-act) — 테두리 단추 아님, 줄마다 같은 자리.
  // 주제 이름 아래 한 줄은 AI가 붙인 까닭(흐린 글자, 길면 말줄임 — 눌러 펼침, 네이티브 <details>). '기본'은 흐린 상태 글자.
  function rowHtml(r, kind) {
    const dis = busy.has(r.id) ? ' disabled' : '';
    if (editing === r.id) return `<form class="ni-row" data-ni-edit-form="${esc(r.id)}"><input type="text" data-ni-edit-input maxlength="30" value="${esc(editText)}" aria-label="주제 수정"><span class="row-acts"><button type="button" class="row-act" data-ni-edit-cancel>취소</button><button type="submit" class="row-act is-now">저장</button></span></form>`;
    const yes = kind === 'candidate' ? `<button type="button" class="row-act is-now" data-ni-confirm="${esc(r.id)}"${dis}>확정</button>` : '';
    const reason = r.reason && kind === 'candidate' ? `<details class="ni-reason"><summary>${esc(r.reason)}</summary></details>` : '';
    return `<div class="ni-row" data-ni-row="${esc(r.id)}" data-state="${esc(r.state)}"${r.isDefault ? ' data-ni-default' : ''}><span class="ni-main"><span class="ni-title"><span class="ni-topic">${esc(r.topic)}</span>${r.isDefault ? '<small class="ni-tag">기본</small>' : ''}</span>${reason}</span><span class="row-acts">${yes}<button type="button" class="row-act" data-ni-edit="${esc(r.id)}"${dis}>수정</button><button type="button" class="row-act" data-ni-drop="${esc(r.id)}"${dis}>빼기</button></span></div>`;
  }
  function paint() {
    if (!box) return;
    if (!loaded) { box.innerHTML = failed ? failHtml({retry: 'data-ni-retry'}) : waitHtml({rows: 4}); return; }
    const cand = sortByName(candidateRows(rows), r => r.topic), conf = sortByName([...rows.filter(r => r.state === 'confirmed'), ...virtualRows()], r => r.topic); // 가나다(NEWS-출처목록가나다)
    const head = '';
    const candHtml = cand.length ? `<section class="ni-sec" aria-label="관심 주제 후보"><h3 class="ni-h">후보 ${cand.length}</h3>${cand.map(r => rowHtml(r, 'candidate')).join('')}</section>` : '';
    const confHtml = `<section class="ni-sec" aria-label="확정한 관심 주제"><h3 class="ni-h">확정</h3>${conf.length ? conf.map(r => rowHtml(r, 'confirmed')).join('') : emptyHtml('확정한 주제 없음')}</section>`;
    const addHtml = `<form class="ni-add" data-ni-add-form><input type="text" data-ni-add-input maxlength="30" placeholder="주제 더하기" aria-label="관심 주제 더하기" value="${esc(draft)}"><button type="submit" class="secondary"${busy.has('add') ? ' disabled' : ''}>+ 더하기</button></form>`;
    const typing = box.contains(document.activeElement) && document.activeElement.matches?.('[data-ni-edit-input]');
    box.innerHTML = head + (note ? `<p class="ni-note" role="status">${esc(note)}</p>` : '') + candHtml + confHtml + addHtml;
    if (typing) { const input = box.querySelector('[data-ni-edit-input]'); if (input) { input.focus({preventScroll: true}); input.setSelectionRange(input.value.length, input.value.length); } }
  }
  box?.addEventListener('click', event => {
    const b = event.target.closest('button');
    if (!b || !box.contains(b)) return;
    if (b.matches('[data-ni-retry]')) { failed = false; paint(); load(); return; }
    if (b.matches('[data-ni-confirm]')) { accept(b.dataset.niConfirm); return; }
    if (b.matches('[data-ni-drop]')) { drop(b.dataset.niDrop); return; }
    if (b.matches('[data-ni-edit]')) { editing = b.dataset.niEdit; editText = rowOf(editing)?.topic || ''; note = ''; paint(); box.querySelector('[data-ni-edit-input]')?.focus(); return; }
    if (b.matches('[data-ni-edit-cancel]')) { editing = ''; editText = ''; paint(); }
  });
  box?.addEventListener('submit', event => {
    event.preventDefault();
    const f = event.target;
    if (f.matches('[data-ni-add-form]')) add(f.querySelector('[data-ni-add-input]')?.value);
    else if (f.matches('[data-ni-edit-form]')) rename(f.dataset.niEditForm, f.querySelector('[data-ni-edit-input]')?.value);
  });
  box?.addEventListener('input', event => { if (event.target.matches('[data-ni-add-input]')) draft = event.target.value; else if (event.target.matches('[data-ni-edit-input]')) editText = event.target.value; });
  return {
    load, paint,
    topics: () => confirmedTopics(rows),
    candidates: () => candidateRows(rows).length,
    loaded: () => loaded,
    reset: () => { rows = []; loaded = false; failed = false; busy = new Set(); note = ''; editing = ''; editText = ''; draft = ''; },
  };
}
