import {waitHtml, failHtml, emptyHtml} from './wait-state.js';
import {notify} from './small-notice.js';
import {iconHtml} from './tree-icons.js';
import {viewPrefs} from './view-prefs.js';
import {createNowInterests} from './now-interests.js';
import {DEFAULT_READ_TOPIC_NAMES} from './home-read-topics.mjs';
import {primeRatings, ratingOf, rate, RATINGS_CHANGED} from './read-ratings.js';
import {LIKE, DISLIKE, LIKE_LABEL, DISLIKE_LABEL, ratedText} from './read-ratings-model.mjs';
import {ensureReads, readState, onReads} from './news-reads.js';
import {requestNewsOpen} from './news-request.mjs';
import {openOnScreen} from './source-open.js';
import {kstToday} from './arsenal-model.mjs';
import {createFeedbackPanel} from './feedback-panel.js';
import {askRecs, readRecDays, readRecArticles, askLearn} from './recs-data.js';
import {REC_SIZES, recRows, dayChoices, dayLabel, EMPTY_TEXT, SIZE_NOTE, recSizeOf, learnedText, LEARN_GAP_MS} from './recs-model.mjs';
// READ-추천 ③ 화면(설계 docs/design/reading-recommend.md 3·10절, 시안 docs/design/mockups/reading-recommend.html): '읽기 › 추천'(?view=recs). #recsView의 유일한 그리기 주인.
// - 그날 묶음은 서버(ai-assist read_recs, ② — 규칙 점수, AI 없음)가 고르고 하루 한 번만 만든다. 화면은 날짜만 보내고, 받은 묶음의 글 자료만 읽어 그린다.
// - 줄: 제목(누르면 읽을 거리에서 그 글) / 매체·날짜 / 이유 한 줄 / 오른쪽 끝 [좋아요][별로예요](누른 것은 진하게, 다시 누르면 취소, 별로예요는 흐려져 맨 아래로).
// - 열 때 한 번에 최종 모양: 묶음·글·평가·읽음을 모두 받은 뒤 한 번에 그린다(그 전에는 하루 개수만큼 빈 줄 자리). 날짜 바꾸기도 같다.
// - 저장하는 것은 모두 서버(평가 app_read_ratings, 하루 개수 view_prefs.rec_size, 키워드 app_now_interests). 이 기기에는 아무것도 저장하지 않는다.
// - ④ AI 갱신: 묶음을 다 그린 뒤 서버에 관심 키워드 후보 만들기(now_interests)를 한 번 묻는다(1분에 한 번까지, 만들지는 서버가 정함).
//   새 후보가 생기면 작은 알림 한 줄, 관심 키워드 칸을 이미 펼쳐 읽었으면 다시 읽는다. 후보는 확정해야 다음 묶음 점수에 들어간다(서버 규칙).
// ⑤~⑦ 의견 칸(V89-RC4): 머리 줄 '의견 n' + 옆 칸(PC)·아래 판(폰) — 그리기 주인은 feedback-panel.js(공용 부품), 저장은 서버 app_ai_feedback(place 'read').
// 아직 없는 것: 의견 판 안 '지금 반영 중' 칩·제외 키워드 칩·줄 밀기/⋯ 메뉴.
(() => {
if (window.KPTURecs) return;
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

function install() {
  if (document.getElementById('recsView')) return;
  document.getElementById('appView')?.insertAdjacentHTML('beforeend', `<section id="recsView" class="view-panel hidden" aria-label="추천">
<div id="recsRoot" class="rc">
<div class="rc-bar" role="group" aria-label="추천 묶음">
<label class="a11y-only" for="rcDay">날짜</label><select id="rcDay" class="rc-select" data-rc-day></select>
<span class="rc-count" data-rc-count role="status" aria-live="polite"></span>
<button type="button" class="row-act fb-open" data-fb-open aria-haspopup="dialog" aria-expanded="false">의견<span class="fb-n" data-fb-n></span></button>
<label class="a11y-only" for="rcSize">하루 개수</label><select id="rcSize" class="rc-select rc-size" data-rc-size>${REC_SIZES.map(n => `<option value="${n}">하루 ${n}개</option>`).join('')}</select>
</div>
<div class="rc-split"><div class="rc-col">
<details class="rc-fold" data-rc-kw><summary class="rc-fold-sum">관심 키워드</summary><div class="now-interests rc-kw-box" data-rc-kw-box></div></details>
<div class="rc-list" data-rc-list aria-label="오늘의 추천"></div>
</div><aside class="fb-aside" data-fb-aside aria-label="이런 걸 추천해 줘"></aside></div>
</div></section>`);
}
install();

const root = document.getElementById('recsRoot');
const $ = sel => root?.querySelector(sel);
const rt = () => window.KPTURuntime;
const scopeOf = () => { const c = rt()?.context?.read?.(); return `${c?.user?.id || ''}:${c?.workspace?.id || ''}`; };
let scope = '', today = '', day = '', days = [], stored = null, articles = new Map(), phase = 'idle', token = 0, kwLoaded = false;
let size = 15, learnAt = 0;
const feedback = createFeedbackPanel({place: 'read', button: $('[data-fb-open]'), aside: $('[data-fb-aside]')});
const interests = createNowInterests({box: $('[data-rc-kw-box]'), defaults: DEFAULT_READ_TOPIC_NAMES});

const items = () => (stored?.recs || []).map(r => ({type: r.type, id: r.id}));
const rows = () => recRows(stored?.recs || [], articles, {size, ratingOf});

function rowHtml(r) {
  const read = readState({type: r.type, id: r.id});
  const state = r.rating === DISLIKE ? ' is-down' : read === true ? ' is-read' : read === false ? ' is-new' : '';
  const btn = (key, label, icon, on) => `<button type="button" class="icon-btn rc-thumb" data-rc-rate="${key}" aria-pressed="${on}" aria-label="${label}" title="${label}">${iconHtml(icon, {size: 16})}</button>`;
  return `<article class="rc-row${state}" data-rc-row="${esc(r.key)}"><div class="rc-main">`
    + `<h4 class="rc-title"${r.titleLang ? ` lang="${esc(r.titleLang)}"` : ''}><button type="button" class="ghost rc-open" data-rc-open>${esc(r.title)}</button></h4>`
    + `<p class="rc-meta">${r.src ? `<span class="rc-src" style="color:${r.color}">${esc(r.src)}</span>` : ''}${r.time ? `<span class="rc-time">${esc(r.time)}</span>` : ''}</p>`
    + (r.why ? `<p class="rc-why" data-rc-why>${esc(r.why)}</p>` : '')
    + `</div><span class="rc-rate">${btn('like', LIKE_LABEL, 'thumb-up', r.rating === LIKE)}${btn('dislike', DISLIKE_LABEL, 'thumb-down', r.rating === DISLIKE)}</span></article>`;
}
function paintDays() {
  const sel = $('[data-rc-day]'), list = dayChoices(days, today);
  if (!sel) return;
  sel.innerHTML = list.map(d => `<option value="${d}">${esc(dayLabel(d, today))}</option>`).join('');
  sel.value = list.includes(day) ? day : today;
}
function paint() {
  const box = $('[data-rc-list]'), count = $('[data-rc-count]'), sizeSel = $('[data-rc-size]');
  if (!box) return;
  if (sizeSel) sizeSel.value = String(size);
  if (phase === 'loading') { box.innerHTML = waitHtml({rows: Math.min(size, 6)}); if (count) count.textContent = ''; return; }
  if (phase === 'failed') { box.innerHTML = failHtml({retry: 'data-rc-retry'}); if (count) count.textContent = ''; return; }
  const list = rows();
  if (count) count.textContent = list.length ? `${list.length}개` : '';
  box.innerHTML = list.length ? list.map(rowHtml).join('') : emptyHtml(EMPTY_TEXT);
}

// 묶음 → 글 자료·평가·읽음을 모두 받은 뒤 한 번에 그린다. 도중에 날짜를 또 바꾸면 앞 것은 버린다(token).
async function load(want) {
  const my = ++token;
  day = want; phase = 'loading'; paintDays(); paint();
  const got = await askRecs(want);
  if (my !== token) return;
  if (!got.ok) { phase = 'failed'; paint(); return; }
  stored = got.state;
  const [arts] = await Promise.all([
    readRecArticles(stored.recs),
    primeRatings('news', stored.recs.filter(r => r.type === 'news').map(r => r.id)),
    primeRatings('outside', stored.recs.filter(r => r.type === 'outside').map(r => r.id)),
    ensureReads(items()),
  ]);
  if (my !== token) return;
  articles = arts; phase = 'ready'; paint();
}
async function enter() {
  if (scope !== scopeOf()) { scope = scopeOf(); stored = null; articles = new Map(); days = []; kwLoaded = false; interests.reset(); feedback.reset(); }
  today = kstToday(); size = viewPrefs.getRecSize?.() ?? 15;
  const sel = $('[data-rc-size]'); if (sel) sel.value = String(size);
  const [list] = await Promise.all([readRecDays(), load(today), feedback.isLoaded() ? null : feedback.load()]);
  days = list; paintDays(); // 그사이 날짜를 바꿔도 고른 날짜는 day가 그대로 지킨다
  void learn();
}
// ④ AI 갱신: 묶음을 그린 뒤 한 번(1분 간격). 화면 모양은 바꾸지 않고, 새 후보가 생겼을 때만 알림·키워드 칸 다시 읽기.
async function learn() {
  if (phase !== 'ready' || Date.now() - learnAt < LEARN_GAP_MS) return;
  learnAt = Date.now();
  const mine = scope, added = await askLearn();
  if (!added || mine !== scope) return;
  if (kwLoaded) void interests.load();
  if (window.KPTURouter?.current === 'recs') notify(learnedText(added), {record: false});
}

root?.addEventListener('change', event => {
  const t = event.target;
  if (t.matches('[data-rc-day]')) { void load(t.value); return; }
  if (t.matches('[data-rc-size]')) {
    const n = recSizeOf(Number(t.value));
    size = n; viewPrefs.setRecSize?.(n); paint();
    if (stored && n > stored.recs.length && day === today) notify(SIZE_NOTE, {record: false});
  }
});
root?.addEventListener('click', async event => {
  const b = event.target.closest('button');
  if (!b || !root.contains(b)) return;
  if (b.matches('[data-rc-retry]')) { void load(day || today); return; }
  const row = b.closest('[data-rc-row]');
  if (!row) return;
  const [type, ...rest] = row.dataset.rcRow.split(':'), id = rest.join(':');
  if (b.matches('[data-rc-open]')) { if (requestNewsOpen({type, id})) void openOnScreen('outside'); return; }
  const key = b.dataset.rcRate;
  if (key !== 'like' && key !== 'dislike') return;
  const pressed = key === 'like' ? LIKE : DISLIKE;
  // UI-바로반영(이슈 3885): 값·알림·단추는 곧바로(rate가 서버를 기다리지 않음), 서버가 거절하면 값이 되돌아가 RATINGS_CHANGED로 다시 그린다.
  const next = rate({type, id}, pressed);
  notify(ratedText(next, pressed), {record: false});
});
window.addEventListener(RATINGS_CHANGED, () => { if (window.KPTURouter?.current === 'recs' && phase === 'ready') paint(); });
root?.querySelector('[data-rc-kw]')?.addEventListener('toggle', event => {
  if (event.target.open && !kwLoaded) { kwLoaded = true; void interests.load(); }
});
onReads(() => { if (window.KPTURouter?.current === 'recs' && phase === 'ready') paint(); });
// RULE-한번에그리기(AGENTS.md 4절, DEBT-RENDER ①): 첫 읽기(묶음·글·평가·읽음·의견 수)는 모듈을 불러올 때 시작하고, 다 그린 뒤 화면이 보인다
// (첫 그림 약속 — view-loader.js screen()이 기다린다). 방금 불러온 첫 들어오기는 같은 읽기를 다시 보내지 않는다(KPTUViewLoader.justLoaded).
window.KPTURouter?.on?.('recs', () => { if (!window.KPTUViewLoader?.justLoaded?.('recs')) void enter(); });
window.KPTURecs = {refresh: () => load(day || kstToday())};
window.__KPTU_RECS_READY__ = enter();
})();
