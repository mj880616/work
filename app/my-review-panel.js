// MY-주간월간정리 1단계: 돌아보기 노트를 열면 본문 위·아래에 붙는 작은 칸 두 개(노트 화면 basket-notes.js가 자리를 주고 이 파일이 그린다).
//   2단계: 달 노트('12월 한 달')도 같은 칸 — ‹ › 옆 [주|달] 전환, 달은 주 묶음 칩(누르면 그 주 노트), 아직 안 끝났으면 '지금까지'. 끝난 뒤 처음 열면 한 번 다시 만들어 굳힌다.
//   위 칸: ‹ 12월 2주 · 12/6–12/12 › · 숫자 한 줄 · 많이 나온 것 · 날마다 사진 수(누르면 [사진] 그날)
//   아래 칸: 더 쓸 거리 n(줄마다 [쓰기]/[보기] · × 이번 주 그만 보기) · '…만듦' + [다시 만들기]
// 모두 노트의 metadata.review(만들 때 적어 둔 값)에서 바로 그린다 — 여는 순간 서버를 기다리지 않으므로 한 번에 최종 모양(깜박임 없음).
// 노트 본문·메뉴·우클릭·뒤로가기·휴지통은 다른 노트와 같다(이 노트는 보통 노트). 저장은 모두 서버(my-review-data.js).
import {reviewOf, shownSuggests, countsLine, reviewPeriod, shiftReviewPeriod, reviewMonth, weekForMonth, periodOver, dayLabel} from './my-review-model.mjs';
import {seoulClock, seoulDateKey} from './meeting-time.js';

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));
const todayKey = () => seoulDateKey(new Date());
const madeText = iso => (iso && Number.isFinite(Date.parse(iso)) ? `${dayLabel(seoulDateKey(iso))} ${seoulClock(iso)} 만듦` : '');

const MONTH_PHOTO_DAYS = 6; // 달은 사진 많은 날 6개까지만 칩으로(35일치를 다 늘어놓지 않음)
export function reviewTopHtml(note, today = todayKey()) {
  const meta = reviewOf(note);
  if (!meta) return '';
  const month = meta.kind === 'month', unit = month ? '달' : '주';
  const period = reviewPeriod(meta.kind, meta.from), next = shiftReviewPeriod(meta.kind, meta.from, 1);
  const canNext = next.from <= reviewPeriod(meta.kind, today).from;
  const live = !meta.final && !periodOver(period, today);
  const chips = meta.top.map(([name, n]) => `<span class="ds-chip mr-chip" data-mr-top>${esc(name)}<i>${n}</i></span>`).join('');
  let days = Object.entries(meta.photos).sort(([a], [b]) => a.localeCompare(b));
  if (month && days.length > MONTH_PHOTO_DAYS) { const keep = new Set([...days].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, MONTH_PHOTO_DAYS).map(d => d[0])); days = days.filter(d => keep.has(d[0])); }
  const photos = days.map(([day, n]) => `<button type="button" class="ds-chip mr-photo" data-mr-photo-day="${day}" aria-label="${esc(`${dayLabel(day)} 사진 ${n}장 보기`)}">${esc(dayLabel(day))} <b>${n}</b></button>`).join('');
  const weeks = month ? period.weeks.map(w => `<button type="button" class="ds-chip mr-week" data-mr-week="${w.week}" aria-label="${esc(`${w.range} 주 돌아보기 열기`)}" title="${esc(w.range)}">${esc(w.range.split('–')[0])}~</button>`).join('') : '';
  return `<div class="mr-nav"><button type="button" class="icon-btn mr-step" data-mr-go="-1" aria-label="지난${unit} 돌아보기">‹</button>`
    + `<b class="mr-name" data-mr-name>${esc(`${period.name} · ${period.range}`)}</b>`
    + `<button type="button" class="icon-btn mr-step" data-mr-go="1" aria-label="다음 ${unit} 돌아보기"${canNext ? '' : ' disabled'}>›</button>`
    + `<span class="ds-seg mr-seg" role="group" aria-label="돌아보기 단위"><button type="button" class="ds-seg-btn" data-mr-unit="week" aria-pressed="${!month}">주</button><button type="button" class="ds-seg-btn" data-mr-unit="month" aria-pressed="${month}">달</button></span></div>`
    + `<div class="mr-sumrow"><p class="mr-sum" data-mr-sum>${esc(countsLine(meta.counts))}</p>${live ? '<span class="mr-live" data-mr-live>지금까지</span>' : ''}</div>`
    + (weeks ? `<div class="mr-weeks" data-mr-weeks role="group" aria-label="이 달의 주">${weeks}</div>` : '')
    + (chips ? `<div class="mr-chips" data-mr-chips aria-label="많이 나온 것">${chips}</div>` : '')
    + (photos ? `<div class="mr-photos" data-mr-photos role="group" aria-label="날마다 사진"><span class="mr-label">사진</span>${photos}</div>` : '');
}
export function reviewEndHtml(note) {
  const meta = reviewOf(note);
  if (!meta) return '';
  const list = shownSuggests(meta);
  const rows = list.map(s => `<li data-mr-suggest="${esc(s.key)}"><span class="mr-sg-text">${esc(s.text)}</span>`
    + `<button type="button" class="row-act" data-mr-act="${esc(s.key)}">${s.kind === 'forget' ? '보기' : '쓰기'}</button>`
    + `<button type="button" class="icon-btn mr-x" data-mr-x="${esc(s.key)}" aria-label="${esc(`이번 주 그만 보기: ${s.text}`)}">×</button></li>`).join('');
  return (list.length ? `<h4 class="mr-head">더 쓸 거리 <span data-mr-suggest-count>${list.length}</span></h4><ul class="mr-sg" data-mr-suggests>${rows}</ul>` : '')
    + `<p class="mr-foot"><span data-mr-made>${esc(madeText(meta.made_at))}</span><span class="mr-status" data-mr-status role="status" aria-live="polite"></span><button type="button" class="row-act" data-mr-again>다시 만들기</button></p>`;
}

// top·end = 노트 화면이 준 자리. ctx = {rt, note:() => 지금 연 노트, reopen(id), replace(row), toast(text)}.
export function mountReview(top, end, ctx) {
  let busy = false;
  const status = text => { const el = end.querySelector('[data-mr-status]'); if (el) el.textContent = text; };
  const setBusy = on => { busy = on; for (const b of [...top.querySelectorAll('button'), ...end.querySelectorAll('button')]) { if (on) { b.dataset.mrWas = b.disabled ? '1' : ''; b.disabled = true; } else if (b.dataset.mrWas !== undefined) { b.disabled = b.dataset.mrWas === '1'; delete b.dataset.mrWas; } } };
  async function run(label, work) {
    if (busy) return;
    setBusy(true); status(label);
    try { await work(); }
    catch (error) { status(''); ctx.toast(error?.message || '돌아보기를 만들지 못했어요.'); }
    finally { setBusy(false); }
  }
  const data = () => import('./my-review-data.js');
  // 다른 주·달로 가기·[주|달] 전환·다시 만들기: 그 노트를 맞춘 뒤 노트 화면에서 연다(사람이 쓴 글은 그대로).
  const goTo = (kind, day, force, label = '만드는 중…') => run(label, async () => {
    const {ensureReviewNote} = await data();
    const {note} = await ensureReviewNote(kind, day, ctx.rt, {force});
    status('');
    await ctx.reopen(note.id);
  });
  const onClick = async event => {
    const b = event.target.closest?.('button'); if (!b || b.disabled) return;
    const note = ctx.note(), meta = reviewOf(note); if (!meta) return;
    if (b.dataset.mrGo) { goTo(meta.kind, shiftReviewPeriod(meta.kind, meta.from, Number(b.dataset.mrGo)).from, false); return; }
    if (b.dataset.mrWeek) { goTo('week', b.dataset.mrWeek, false); return; }
    if (b.dataset.mrUnit) {
      if (b.dataset.mrUnit === meta.kind) return;
      goTo(b.dataset.mrUnit, b.dataset.mrUnit === 'month' ? (todayKey() >= meta.from && todayKey() <= meta.to ? todayKey() : meta.to) : weekForMonth(reviewMonth(meta.from), todayKey()).from, false);
      return;
    }
    if (b.hasAttribute('data-mr-again')) { goTo(meta.kind, meta.from, true); return; }
    if (b.dataset.mrPhotoDay) {
      const [req, diary] = await Promise.all([import('./photo-day-request.mjs'), import('./diary-data.js')]);
      req.requestPhotoDay(b.dataset.mrPhotoDay, {scope:diary.ownerScope(ctx.rt)});
      window.KPTURouter?.go?.('photos', {source:'delegated'});
      return;
    }
    const key = b.dataset.mrAct || b.dataset.mrX;
    const s = key ? meta.suggest.find(x => x.key === key) : null;
    if (!s) return;
    if (b.dataset.mrX) {
      run('', async () => {
        const {dismissSuggest} = await data();
        ctx.replace(await dismissSuggest(note.id, key, ctx.rt));
      });
      return;
    }
    if (s.kind === 'event' && s.ev?.id) { const {leaveEventReport} = await import('./event-open.js'); await leaveEventReport(s.ev.id, s.ev.cal).catch(() => ctx.toast('일정을 열지 못했어요.')); return; }
    if (s.kind === 'forget') { window.KPTURouter?.go?.('basket'); return; }
    if (s.day) { const diary = await import('./diary-data.js'); diary.requestDiaryWrite(s.day, ''); window.KPTURouter?.go?.('diary', {source:'delegated'}); }
  };
  top.addEventListener('click', onClick);
  end.addEventListener('click', onClick);
  // 그리기: 돌아보기 노트가 아니면 두 칸 모두 숨김(자리 없음).
  // 끝나기 전에 만든 노트(final 아님)를 끝난 뒤 처음 열면 한 번 다시 만들어 굳힌다(노트마다 한 번만 — 실패해도 되풀이하지 않음).
  const tried = new Set();
  return function paint() {
    const note = ctx.note();
    const meta = reviewOf(note);
    const t = reviewTopHtml(note), e = t ? reviewEndHtml(note) : '';
    if (top.dataset.html !== t) { top.innerHTML = t; top.dataset.html = t; }
    if (end.dataset.html !== e) { end.innerHTML = e; end.dataset.html = e; }
    top.hidden = !t; end.hidden = !e;
    if (meta && !meta.final && note?.id && !tried.has(note.id) && periodOver(reviewPeriod(meta.kind, meta.from), todayKey())) { tried.add(note.id); goTo(meta.kind, meta.from, false, '굳히는 중…'); }
  };
}
