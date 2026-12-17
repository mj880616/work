// ORGNOW ④ (요청 4511): 조직 상세 맨 위 '지금' 문단 #wdNow의 유일한 renderer(한 칸 한 renderer, AGENTS.md 5절).
// 설계 docs/design/org-now-summary.md 2-3~2-5절, 고른 안 docs/design/approved/org-now.md, 눌러 본 시안 docs/design/mockups/org-now/.
// 순서(열 때 한 번에 최종 모양): 조직 상세가 읽는 값과 함께 저장된 문단 행을 읽어 와(readNowRow) 첫 그리기에 바로 그린다 →
//   그 뒤 재료 지문을 계산해 저장된 것과 다르고 오늘 6번 안쪽이면 서버 AI(org_now)에 부탁 → 답이 오면 같은 자리에서 글만 바꾼다(머리 오른쪽 '정리 중' 자리는 늘 잡혀 있음).
// 저장은 서버 행 하나뿐(기기 저장 없음). 화면은 조직 id만 보낸다. 공유받은 조직 상세는 이 화면을 쓰지 않는다(서버 함수가 이 표를 열지 않음).
import {callAiAssist} from './basket-ai-summary.js';
import {kstDay} from './feed-model.mjs';
import {word} from './brand/brand.mjs';
import {chevHtml} from './fold-chevron.mjs'; // 접기 표시는 공용 꺾쇠 하나(UI-접기꺾쇠)
import {
  ORG_NOW_QUIET_MS, ORG_NOW_MAX_UPDATES, ORG_NOW_MAX_LINKED, ORG_NOW_MAX_PROMISES, ORG_NOW_IN_CHUNK,
  orgNowKey, keyInput, keepUpdates, keepLinks, keepDispute, isUuid, readSaved, fromServer, askPlan, isPast, md, mdRange, madeLabel, numberer, countToday,
} from './org-now-model.mjs';

const BRIEFS = '/rest/v1/app_org_key_people_briefs';
const NOW_COLS = 'organization_id,now_text,now_parts,now_evidence,now_key,now_at,now_day,now_count';
const enc = encodeURIComponent;
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#x27;'}[c]));

const WHY = {
  daily_limit: '오늘 정리할 수 있는 횟수를 다 썼어요. 저장된 문단은 그대로예요.',
  ai_busy: '지금은 AI가 바빠요. 다음에 열 때 다시 정리해요.',
  ai_timeout: '정리가 오래 걸려 멈췄어요. 다음에 열 때 다시 정리해요.',
  offline: '인터넷 연결을 확인해 주세요.',
  not_ready: '아직 준비 중이에요.',
};
const whyOf = code => WHY[code] || '다시 정리하지 못했어요. 다음에 열 때 다시 시도해요.';

let ui = null; // {host, orgId, workspaceId, canEdit, rt, row, saved, facts, phase, failCode, showWhy, open, run, sig, timer, today, ...callbacks}

// ───────────── 읽기 ─────────────
// 저장된 문단 행(조직 상세가 읽는 값과 같은 묶음에서 부른다). 실패하면 null이 아니라 {error:true}로 알려 '정리 못 함'을 그릴 수 있게 한다.
export async function readNowRow(rt, orgId) {
  try {
    const rows = await rt.api(`${BRIEFS}?organization_id=eq.${enc(orgId)}&select=${NOW_COLS}&limit=1`, {singleFlight: false});
    const r = Array.isArray(rows) ? rows.find(x => String(x?.organization_id).toLowerCase() === String(orgId).toLowerCase()) : null;
    return {row: r || null};
  } catch { return {row: null, error: true}; }
}

// 재료(서버 runOrgNow와 같은 길·같은 상한, 내 로그인 owner RLS). 하나라도 못 읽으면 complete=false(지문을 믿을 수 없다).
async function readFacts({rt, workspaceId: ws, orgId: org, saved, today}) {
  let complete = true;
  const soft = async path => { try { const r = await rt.api(path, {singleFlight: false}); if (Array.isArray(r)) return r; } catch { /* 아래 */ } complete = false; return []; };
  const [upd, lnk, stg, ledgerOrgs] = await Promise.all([
    soft(`/rest/v1/app_suborganization_updates?organization_id=eq.${org}&select=id,organization_id,occurred_at,end_day,raw_text,one_line,created_at,updated_at&order=occurred_at.desc,id.desc&limit=${ORG_NOW_MAX_UPDATES}`),
    soft(`/rest/v1/app_record_links?workspace_id=eq.${ws}&organization_id=eq.${org}&status=eq.confirmed&note_id=not.is.null&note.workspace_id=eq.${ws}&note.kind=in.(basket,note)&select=id,workspace_id,organization_id,note_id,summary,created_at,note:app_notes!inner(id,workspace_id,kind,occurred_at,updated_at,raw_text)&order=created_at.desc,id.desc&limit=${ORG_NOW_MAX_LINKED}`),
    soft(`/rest/v1/app_suborganization_dispute_stages?organization_id=eq.${org}&select=id,organization_id,stage_name,stage_date,created_at&order=stage_date.desc,created_at.desc,id.desc&limit=1`),
    soft(`/rest/v1/app_ledger_organizations?workspace_id=eq.${ws}&suborganization_id=eq.${org}&status=eq.active&select=id,suborganization_id&limit=20`),
  ]);
  const promises = [];
  const lids = ledgerOrgs.filter(o => isUuid(o?.id) && String(o.suborganization_id).toLowerCase() === String(org).toLowerCase()).map(o => String(o.id).toLowerCase());
  if (lids.length) {
    const recIds = [...new Set((await soft(`/rest/v1/app_ledger_links?workspace_id=eq.${ws}&target_organization_id=in.(${lids.join(',')})&select=record_id&limit=500`))
      .map(r => r?.record_id).filter(isUuid).map(i => i.toLowerCase()))];
    for (let i = 0; i < recIds.length && promises.length < ORG_NOW_MAX_PROMISES; i += ORG_NOW_IN_CHUNK) {
      const rows = await soft(`/rest/v1/app_ledger_records?workspace_id=eq.${ws}&id=in.(${recIds.slice(i, i + ORG_NOW_IN_CHUNK).join(',')})&kind=eq.commitment&commitment_status=eq.waiting&validity=in.(current,needs_check)&select=id,workspace_id,title,counterparty,follow_up_on,updated_at&order=updated_at.desc&limit=${ORG_NOW_MAX_PROMISES}`);
      for (const r of rows) if (isUuid(r?.id) && String(r.workspace_id).toLowerCase() === String(ws).toLowerCase() && typeof r.title === 'string' && promises.length < ORG_NOW_MAX_PROMISES) promises.push(r);
    }
  }
  const updates = keepUpdates(upd, org), links = keepLinks(lnk, ws, org), dispute = keepDispute(stg, org);
  const key = orgNowKey(keyInput({updates, links, promises, dispute, saved: {now_parts: saved?.parts}, today}));
  return {complete, key, materials: updates.length + links.length + promises.length + (dispute ? 1 : 0)};
}

// ───────────── 그리기 ─────────────
export function paintNow(opts) {
  const host = opts?.host;
  if (!host || !opts.orgId || !opts.rt?.api) return;
  const same = !!ui && ui.host === host && ui.orgId === opts.orgId && ui.nowSrc === opts.now;
  if (same) {
    // 같은 읽기(같은 열기)에서 다시 그릴 때는 진행 중인 부탁·기다리는 시간·펼침을 그대로 두고 값만 새로 받는다.
    const {sig, now, ...rest} = opts;
    Object.assign(ui, rest, {today: kstDay()});
    paint();
    return;
  }
  window.clearTimeout(ui?.timer);
  const row = opts.now?.row ?? null;
  ui = {open: false, phase: 'idle', failCode: '', showWhy: false, facts: null, timer: 0, row, saved: readSaved(row), ...opts, run: (ui?.run || 0) + 1, today: kstDay(), sig: opts.sig ?? '', nowSrc: opts.now};
  if (opts.now?.error) ui.phase = 'failed';
  bind(host);
  paint();
  void settle(ui.run);
}
export function clearNow() { window.clearTimeout(ui?.timer); if (ui) { ui.host.replaceChildren(); ui.host.hidden = true; delete ui.host.dataset.nowState; } ui = null; }

function headHtml() {
  const made = ui.saved ? madeLabel(dayOfIso(ui.saved.at)) : '';
  let busy = '<span class="wd-now-busy" data-now-busy role="status"></span>';
  if (ui.phase === 'asking') busy = '<span class="wd-now-busy" data-now-busy role="status">정리 중</span>';
  else if (ui.phase === 'failed' && ui.saved) busy = `<span role="button" tabindex="0" class="wd-now-busy wd-now-err" data-now-busy data-now-why aria-expanded="${ui.showWhy}">다시 정리 못 함</span>`;
  return `<div class="wd-now-head"><span class="wd-now-k">지금</span>${made ? `<span class="wd-now-at">${esc(made)}</span>` : ''}${busy}</div>`;
}

function refsHtml(evIdx, num) {
  const out = [];
  let ledger = false, numbered = false;
  for (const i of evIdx) {
    const e = ui.saved.evidence[i];
    if (!e) continue;
    if (e.kind === 'ledger') { ledger = true; continue; }
    if (e.kind === 'dispute' || !ui.canOpen?.(e.kind, e.id)) continue;
    numbered = true;
    const n = num(i);
    out.push(`<span role="button" tabindex="0" class="wd-now-ref" data-now-ref="${i}" aria-label="근거 ${n} 기록 열기">${n}</span>`);
  }
  if (ledger && !numbered) out.push('<span class="wd-now-ledger">원장</span>');
  return out.join('');
}

function savedBody() {
  const s = ui.saved, num = numberer();
  const stateHtml = `<p class="wd-now-state" data-now-state>${esc(s.state.text)}${refsHtml(s.state.ev, num)}</p>`;
  if (!s.next.length && !s.promises.length) return stateHtml;
  const nextRows = s.next.map(n => `<li${isPast(n.end, ui.today) ? ' class="wd-now-past"' : ''}><span class="wd-now-d">${esc(mdRange(n.day, n.end))}</span><span>${esc(n.text)}${refsHtml(n.ev, num)}</span></li>`).join('');
  const proRows = s.promises.map(p => `<li><span class="wd-now-d">${esc(p.due ? md(p.due) : '')}</span><span>${esc(p.text)}${refsHtml(p.ev, num)}</span></li>`).join('');
  const sum = `다음 일정 ${s.next.length} · 약속 ${s.promises.length}`;
  return stateHtml + `<details class="wd-now-more" data-now-more${ui.open ? ' open' : ''}><summary>${sum}${chevHtml()}</summary>`
    + (s.next.length ? `<div class="wd-now-sub">다음 일정</div><ul class="wd-now-rows" data-now-next>${nextRows}</ul>` : '')
    + (s.promises.length ? `<div class="wd-now-sub">안 끝난 약속</div><ul class="wd-now-rows" data-now-promises>${proRows}</ul>` : '')
    + '</details>';
}

function paint() {
  if (!ui) return;
  const {host, saved, facts, phase} = ui;
  let body;
  if (saved) body = savedBody() + (ui.phase === 'failed' && ui.showWhy ? `<p class="wd-now-why" data-now-why-text>${esc(whyOf(ui.failCode))}</p>` : '');
  else if (phase === 'failed') body = '<p class="wd-now-empty wd-now-fixed" data-now-failed>지금은 정리하지 못했어요.</p>';
  else if (facts && facts.complete && !facts.materials) body = '<p class="wd-now-empty wd-now-fixed" data-now-empty>기록이 쌓이면 지금 상태를 정리해 보여 줘요.</p>';
  else body = '<div class="wd-now-skel wd-now-fixed" data-now-skel aria-hidden="true"><i></i><i></i></div>';
  host.dataset.nowState = saved ? 'saved' : phase === 'failed' ? 'failed' : facts && facts.complete && !facts.materials ? 'empty' : 'making';
  host.innerHTML = word(headHtml() + body);
  host.hidden = false;
}

// ───────────── 재료 읽고 부탁하기 ─────────────
async function settle(run) {
  if (!ui || ui.run !== run) return;
  const facts = await readFacts(ui).catch(() => ({complete: false, key: '', materials: 0}));
  if (!ui || ui.run !== run) return;
  await decide(run, facts);
}

// 지문을 보고 부탁할지 정한다(처음 열 때·기록이 바뀐 뒤 조용해졌을 때 같은 길).
async function decide(run, facts) {
  ui.facts = facts;
  const plan = askPlan({saved: ui.saved, key: facts.key, complete: facts.complete, materials: facts.materials, today: ui.today, row: ui.row});
  if (ui.canEdit && plan !== 'none') { await ask(run); return; }
  // 부탁하지 않는 경우: 저장된 문단이 있으면 그대로. 없는데 기록은 있으면(덜 읽음·오늘 횟수 다 씀·읽기용) 실패 한 줄, 기록이 아예 없으면 '기록 없음' 한 줄.
  if (!ui.saved && (!facts.complete || facts.materials)) ui.phase = 'failed';
  else if (ui.phase === 'asking') ui.phase = 'idle';
  paint();
}

async function ask(run) {
  if (!ui || ui.run !== run) return;
  ui.phase = 'asking'; ui.showWhy = false;
  paint();
  const {rt, orgId} = ui;
  const r = await callAiAssist({kind: 'org_now', organization_id: orgId}, {rt}).catch(() => ({ok: false, code: 'internal_error'}));
  if (!ui || ui.run !== run || ui.orgId !== orgId) return;
  if (!r?.ok) { ui.phase = 'failed'; ui.failCode = r?.code || ''; paint(); return; }
  const d = r.data || {};
  ui.phase = 'idle'; ui.failCode = '';
  if (d.empty) { ui.saved = null; ui.row = null; }
  else {
    const next = fromServer(d);
    if (next) ui.saved = next;
    if (!d.cached && next) ui.row = {...(ui.row || {}), now_day: ui.today, now_count: countToday(ui.row, ui.today) + 1};
  }
  paint();
}
const dayOfIso = iso => iso ? kstDay(iso) : '';

// 기록이 바뀌면(저장·고침·지움·연결) 조직 상세가 열린 채로 마지막 변화 뒤 3초 조용할 때 한 번 다시 본다.
// 부르는 쪽(workplace-detail)은 기록 목록이 다시 그려질 때마다 지금의 '기록 서명'을 넘긴다. 서명이 처음 그릴 때와 같으면 아무것도 하지 않는다.
export function nowRecordsTouched(orgId, sig) {
  if (!ui || ui.orgId !== orgId) return;
  if (ui.sig === '' || ui.sig == null) { ui.sig = sig; return; }
  if (ui.sig === sig) return;
  ui.sig = sig;
  window.clearTimeout(ui.timer);
  const run = ui.run;
  ui.timer = window.setTimeout(async () => {
    if (!ui || ui.run !== run) return;
    ui.timer = 0;
    ui.today = kstDay();
    const facts = await readFacts(ui).catch(() => ({complete: false, key: '', materials: 0}));
    if (!ui || ui.run !== run) return;
    await decide(run, facts);
  }, ORG_NOW_QUIET_MS);
}
export const nowQuietMs = () => ORG_NOW_QUIET_MS;

// ───────────── 누르기 ─────────────
function bind(host) {
  if (host.dataset.nowBound) return;
  host.dataset.nowBound = '1';
  host.addEventListener('click', e => {
    if (!ui) return;
    const ref = e.target.closest?.('[data-now-ref]');
    if (ref) {
      const ev = ui.saved?.evidence?.[Number(ref.dataset.nowRef)];
      if (ev) ui.openEvidence?.(ev.kind, ev.id, ref);
      return;
    }
    if (e.target.closest?.('[data-now-why]')) { ui.showWhy = !ui.showWhy; paint(); host.querySelector('[data-now-why]')?.focus({preventScroll: true}); }
  });
  // 글자 단추(번호·'다시 정리 못 함')는 줄 안 작은 글자라 단추 6가지 모양을 쓰지 않고 role=button 글자로 둔다 — Enter·Space로도 눌린다.
  host.addEventListener('keydown', e => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target?.matches?.('[role="button"][data-now-ref], [role="button"][data-now-why]')) { e.preventDefault(); e.target.click(); }
  });
  host.addEventListener('toggle', e => {
    if (ui && e.target?.matches?.('[data-now-more]')) ui.open = e.target.open;
  }, true);
}
