// TGSEND2 PR4 ②(요청 4636, 설계 docs/design/tg-send-2.md 3.5절): '텔레그램 보내기' 장의 [주소록] 접는 줄 — 화면 주인 하나.
// - 사람 줄을 누르거나 ⋯·우클릭·꾹 누르기 [수정]으로 그 자리에서 이름·별칭·직책을 고치고, [삭제]는 휴지통으로(되돌리기·복구).
// - 표 app_tg_contacts를 주인 정책 + 열 권한(이름·별칭·직책·휴지통)으로만 쓴다. 텔레그램 아이디·24시간 규칙(trusted_at)은 화면이 바꿀 수 없다.
// - 저장은 읽은 판(updated_at)이 그대로일 때만 — 다른 곳에서 바뀌었으면 덮지 않고 알린다. 고치는 중에는 목록을 다시 그리지 않는다.
// - 새 사람 넣기는 아직 Claude 대화에서만 된다(화면에서 찾아 넣는 서버 함수가 없음). 그룹·조직 별칭 줄은 여기 보이지 않는다.
import {contactDesc, contactPatch, nameOf, waitUntil} from './tg-contacts-model.mjs';
import {bindRowMenuInput, openRowMenu} from './row-menu.js';
import {MENU_WORDS} from './menu-words.mjs';
import {pickMyOrganizations} from './my-organizations.js';
import {word} from './brand/brand.mjs';
import {notify} from './small-notice.js';
import {formatSeoulTime, seoulDateKey} from './meeting-time.js';
import {waitHtml, failHtml, emptyHtml} from './wait-state.js';
import {esc, foldRow, groupHtml} from './settings-list.mjs';

const TABLE = '/rest/v1/app_tg_contacts';
const when = at => formatSeoulTime(at, {month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit'});
// 고치는 칸은 한 번에 하나만 열린다(줄마다 되풀이되는 단추가 아님).
const FORM_FOOT = '<div class="btn-row tgk-foot"><button type="button" class="row-act tgk-add" data-tgk-add>직책 추가</button><button type="button" class="secondary" data-tgk-close>취소</button><button type="submit" class="primary">저장</button></div>';

export function mountTgContacts(host, {rt = window.KPTURuntime} = {}) {
  let people = null, trash = [], orgs = new Map(), picks = [], failed = false, editing = null, roles = [], busy = false, turn = 0, layer = null;
  const find = id => people?.find(c => c.id === id);

  const row = c => {
    const wait = waitUntil(c);
    return `<div class="sl-row tgk-row" data-tgk="${esc(c.id)}" tabindex="0"><span class="sl-text"><span class="sl-label">${esc(nameOf(c))}</span><span class="sl-desc">${esc(contactDesc(c, orgs))}</span></span>${wait ? `<span class="sl-sum">${esc(when(wait))}부터 대화에서</span>` : ''}<button type="button" class="icon-btn tgk-more" data-tgk-more aria-label="${esc(nameOf(c))} 메뉴"><span class="more-dots" aria-hidden="true">⋯</span></button></div>`;
  };
  const roleHtml = (r, i) => `<div class="sl-row ps-field tgk-role" data-tgk-role="${i}"><span class="ps-field-label">${i ? '' : '직책'}</span>${r.until ? `<span class="tgk-past">전 ${esc([orgs.get(r.org_id), r.title].filter(Boolean).join(' '))}</span>`
    : `<select class="ds-pick" data-tgk-org aria-label="${esc(word('조직'))}"><option value="">${esc(word('조직'))} 없음</option>${[...new Set([...picks, r.org_id].filter(id => orgs.has(id)))].map(id => `<option value="${esc(id)}"${id === r.org_id ? ' selected' : ''}>${esc(orgs.get(id))}</option>`).join('')}</select><input type="text" data-tgk-title value="${esc(r.title || '')}" maxlength="40" placeholder="직책" aria-label="직책" autocomplete="off">${r.saved ? '<button type="button" class="row-act" data-tgk-past>지난 직책</button>' : ''}`}<button type="button" class="icon-btn" data-tgk-role-x aria-label="직책 빼기">✕</button></div>`;
  const form = c => `<form class="tgk-form" data-tgk-form="${esc(c.id)}" aria-label="${esc(nameOf(c))} 수정">
    <div class="sl-row ps-field"><label class="ps-field-label" for="tgkName">이름</label><input id="tgkName" type="text" data-tgk-name value="${esc(c.name)}" maxlength="64" autocomplete="off"></div>
    <div class="sl-row ps-field"><label class="ps-field-label" for="tgkAliases">별칭</label><input id="tgkAliases" type="text" data-tgk-aliases value="${esc((c.aliases || []).join(', '))}" placeholder="쉼표로 나눠 쓰기" autocomplete="off"></div>
    <div data-tgk-roles>${roles.map(roleHtml).join('')}</div>
    <p class="sl-status sl-error" role="alert" data-tgk-error></p>
    ${FORM_FOOT}</form>`;
  const trashHtml = () => (trash.length ? foldRow({label: '휴지통', sum: `${trash.length}`, attrs: {'data-tgk-trash': true}, open: !!host.querySelector('[data-tgk-trash][open]'),
    body: trash.map(c => `<div class="sl-row sl-info"><span class="sl-text"><span class="sl-label">${esc(nameOf(c))}</span></span><button type="button" class="row-act" data-tgk-back="${esc(c.id)}">복구</button></div>`).join('')}) : '');

  function render() {
    const open = !!host.querySelector('[data-tgk-fold][open]');
    const body = failed ? failHtml({retry: 'data-tgk-retry'}) : !people ? waitHtml({rows: 2})
      : (people.length ? people.map(c => (c.id === editing ? form(c) : row(c))).join('') : emptyHtml('없음', {hint: 'Claude에게 "이 사람 주소록에 넣어 줘"라고 하세요'})) + trashHtml();
    host.innerHTML = groupHtml([foldRow({label: '주소록', sum: people ? `${people.length}명` : '', body, attrs: {'data-tgk-fold': true}, open})]);
  }
  async function load() {
    const mine = ++turn;
    try {
      const [rows, teams, assignees] = await Promise.all([
        rt.api(`${TABLE}?kind=eq.person&select=id,name,aliases,roles,tg_name,trusted_at,updated_at,deleted_at&order=send_count.desc,name.asc&limit=1000`, {singleFlight: false}),
        rt.api('/rest/v1/app_suborganizations?select=id,name,active&order=name.asc&limit=1000', {singleFlight: false}),
        rt.api(`/rest/v1/app_suborganization_assignees?user_id=eq.${encodeURIComponent(rt.context?.read?.()?.user?.id || '')}&select=organization_id&limit=1000`, {singleFlight: false}).catch(() => []),
      ]);
      if (mine !== turn || editing) return; // 고치는 중이면 칸을 빼앗지 않는다
      const list = (Array.isArray(rows) ? rows : []).map((c, n) => ({...c, n})); // n: 받은 차례(되돌리면 그 자리로)
      people = list.filter(c => !c.deleted_at); trash = list.filter(c => c.deleted_at);
      const allOrgs = Array.isArray(teams) ? teams : [], choices = pickMyOrganizations(allOrgs, Array.isArray(assignees) ? assignees : []);
      orgs = new Map(allOrgs.map(o => [o.id, o.name])); failed = false; // 이름은 모두, 고르기는 내 담당조직만(앱 공용 규칙)
      picks = (window.KPTUOrganizationOrder?.forPicker?.(choices) ?? choices).map(o => o.id);
    } catch { if (mine !== turn || people) return; failed = true; }
    render();
  }
  // 읽은 판 그대로일 때만. 바뀐 줄이 없으면(다른 곳에서 바뀜) null.
  async function patch(c, body) {
    const out = await rt.api(`${TABLE}?id=eq.${c.id}&updated_at=eq.${encodeURIComponent(c.updated_at)}&select=id,name,aliases,roles,tg_name,trusted_at,updated_at,deleted_at`,
      {method: 'PATCH', body, prefer: 'return=representation', singleFlight: false});
    return Array.isArray(out) && out[0]?.id === c.id ? {...out[0], n: c.n} : null;
  }
  function edit(id) {
    const c = find(id); if (!c || busy) return;
    editing = id; roles = (c.roles || []).map(r => ({...r, saved: true})); render();
    // 뒤로가기 = 고치는 칸만 닫기(저장하는 중에는 그대로).
    layer ||= window.KPTURouter?.layer?.open('tg-contact-edit', {close: () => { if (busy) return false; layer = null; close(); return true; }}) || null;
    host.querySelector('[data-tgk-name]')?.focus({preventScroll: true});
  }
  function close() {
    if (layer) { const l = layer; layer = null; l.close(); }
    const id = editing; editing = null; render();
    host.querySelector(`[data-tgk="${id}"]`)?.focus({preventScroll: true});
  }
  const readRoles = () => { host.querySelectorAll('[data-tgk-role]').forEach(el => { const r = roles[Number(el.dataset.tgkRole)]; if (!r.until) { r.org_id = el.querySelector('[data-tgk-org]').value || null; r.title = el.querySelector('[data-tgk-title]').value; } }); };
  const drawRoles = () => { host.querySelector('[data-tgk-roles]').innerHTML = roles.map(roleHtml).join(''); };
  const say = text => { const el = host.querySelector('[data-tgk-error]'); if (el) el.textContent = text; };
  async function save() {
    const c = find(editing); if (!c || busy) return;
    readRoles();
    const {body, error} = contactPatch({name: host.querySelector('[data-tgk-name]').value, aliases: host.querySelector('[data-tgk-aliases]').value, roles: roles.map(({saved, ...r}) => r)});
    if (error) { say(error); return; }
    busy = true; say('');
    const button = host.querySelector('.tgk-foot .primary'); button.disabled = true;
    try {
      const next = await patch(c, body);
      if (next) { people = people.map(x => (x.id === c.id ? next : x)); close(); }
      else say('다른 곳에서 먼저 바뀌었어요. 취소하고 다시 열어 주세요.');
    } catch { say('저장하지 못했어요. 다시 눌러 주세요.'); } finally { busy = false; button.disabled = false; }
  }
  // 휴지통·복구: 화면 먼저, 못 하면 되돌린다.
  async function move(c, out) {
    const from = [people, trash];
    const next = {...c, deleted_at: out ? new Date().toISOString() : null};
    people = out ? people.filter(x => x.id !== c.id) : [...people, next].sort((a, b) => a.n - b.n); trash = out ? [next, ...trash] : trash.filter(x => x.id !== c.id); render();
    const saved = await patch(c, {deleted_at: next.deleted_at}).catch(() => null);
    if (!saved) { [people, trash] = from; render(); notify(out ? '삭제하지 못했어요' : '복구하지 못했어요', {error: true}); void load(); return false; }
    const swap = list => list.map(x => (x.id === c.id ? saved : x));
    people = swap(people); trash = swap(trash); render();
    if (out) notify('휴지통으로 옮겼어요.', {undo: () => move(saved, false), label: `${nameOf(c)} 주소록 삭제`});
    return true;
  }
  const menu = (trigger, at = null) => {
    const el = trigger.closest('[data-tgk]'), c = el && find(el.dataset.tgk); if (!c) return;
    openRowMenu(trigger, {key: `tgk:${c.id}`, label: nameOf(c), at, row: el, items: [{id: 'edit', label: '수정'}, {id: 'delete', label: MENU_WORDS.delete, last: true}],
      run: id => { if (id === 'edit') edit(c.id); else void move(c, true); }});
  };
  bindRowMenuInput(host, {item: '[data-tgk]', open: (el, at) => menu(el, at), skip: '[data-tgk-more]'});
  host.addEventListener('click', e => {
    const t = e.target, on = sel => t.closest?.(sel);
    if (on('[data-tgk-retry]')) { failed = false; render(); void load(); return; }
    if (on('[data-tgk-more]')) { menu(on('[data-tgk-more]')); return; }
    if (on('[data-tgk-close]')) { if (!busy) { close(); void load(); } return; }
    if (on('[data-tgk-add]')) { readRoles(); roles.push({org_id: null, title: ''}); drawRoles(); [...host.querySelectorAll('[data-tgk-title]')].at(-1)?.focus(); return; }
    const x = on('[data-tgk-role-x]'), past = on('[data-tgk-past]');
    if (x || past) {
      readRoles(); const i = Number((x || past).closest('[data-tgk-role]').dataset.tgkRole);
      if (x) roles.splice(i, 1); else roles[i].until = seoulDateKey(Date.now());
      drawRoles(); return;
    }
    const back = on('[data-tgk-back]');
    if (back) { const c = trash.find(v => v.id === back.dataset.tgkBack); if (c) void move(c, false); return; }
    const el = on('[data-tgk]'); if (el) edit(el.dataset.tgk);
  });
  host.addEventListener('submit', e => { if (e.target.matches('[data-tgk-form]')) { e.preventDefault(); void save(); } });
  host.addEventListener('keydown', e => {
    if (e.key === 'Enter' && e.target.matches?.('[data-tgk]')) { e.preventDefault(); edit(e.target.dataset.tgk); }
    if (e.key === 'Escape' && e.target.closest?.('[data-tgk-form]') && !busy) { e.preventDefault(); close(); }
  });
  return {load, clear: () => { turn++; people = null; trash = []; editing = null; failed = false; host.replaceChildren(); }};
}
