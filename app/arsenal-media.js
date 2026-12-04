import {videoBox} from './video-embed.mjs';
// 아스날 경기 리뷰의 '하이라이트 영상 카드 + 그날의 사진 줄'을 그리는 유일한 곳(arsenal.js가 리뷰를 그린 직후 mount를 한 번 부른다).
// - 영상: video-embed.mjs의 영상 칸(작은 그림 + ▶, 누르면 그 자리에서 youtube-nocookie 재생)을 그대로 쓰고, 라벨(새 탭 링크)을 붙인다.
// - 사진: 주소가 제각각인 외부 사진이라 CSP를 넓히지 않고, 로그인한 화면이 서버 함수 arsenal-photo(POST {url})에 요청해 받은 바이트를
//   메모리에서만 blob: 주소로 바꿔 <img>에 넣는다. 화면에 들어오는 칸(+다음 몇 장)만 받고 동시에 3개까지. 기기 저장(localStorage·IndexedDB·Cache API) 없음.
// - 칸 크기는 처음부터 고정(높이 104px·폭 144px)이라 받아도 실패해도 자리가 움직이지 않는다. 실패한 칸은 조용히 빈 칸으로 남는다.
//   받은 것이 하나도 없고 더 받을 것도 없으면 같은 높이 안에 '사진을 불러오지 못했어요' 한 줄과 [다시 시도].
// - blob 주소는 다른 경기로 바뀌거나 리뷰가 닫히거나 화면을 떠날 때 revoke한다(release).
const FN = '/functions/v1/arsenal-photo';
const MAX_PARALLEL = 3, FETCH_MS = 20000;
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

let state = {id: null, cache: new Map(), alive: true}; // cache: 사진 주소 → {blob: 'blob:…'} | {fail: true} | {pending: Promise}
let active = 0; const queue = [];

function revokeAll() {
  state.alive = false;
  for (const entry of state.cache.values()) if (entry.blob) URL.revokeObjectURL(entry.blob);
  state = {id: null, cache: new Map(), alive: true};
  queue.length = 0;
}
export const release = () => revokeAll();
export const heldBlobCount = () => [...state.cache.values()].filter(e => e.blob).length; // 시험용

// 서버 함수에서 사진 바이트 받기(로그인 토큰). 실패하면 던진다.
async function fetchBlob(url) {
  const rt = window.KPTURuntime;
  if (!rt || !(await rt.session.ensure())) throw new Error('session_required');
  const post = async () => {
    const token = rt.session.read()?.access_token;
    if (!token) throw new Error('session_required');
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), FETCH_MS);
    try {
      return await fetch(rt.config.url + FN, {method: 'POST', cache: 'no-store', signal: ctl.signal,
        headers: {apikey: rt.config.key, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json'}, body: JSON.stringify({url})});
    } finally { clearTimeout(timer); }
  };
  let res = await post();
  if (res.status === 401 && (await rt.session.refresh())) res = await post();
  const type = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (!res.ok || !/^image\//.test(type)) throw new Error(`http_${res.status}`);
  const blob = await res.blob();
  if (!blob.size) throw new Error('empty');
  return blob;
}

// 한 장 받기(같은 주소는 한 번만). 동시에 MAX_PARALLEL개. 끝나면 {blob}|{fail}.
function load(url) {
  const held = state.cache.get(url);
  if (held?.blob || held?.fail) return Promise.resolve(held);
  if (held?.pending) return held.pending;
  const mine = state;
  const pending = new Promise(resolve => {
    queue.push(async () => {
      let entry;
      try {
        const blob = await fetchBlob(url);
        entry = mine.alive ? {blob: URL.createObjectURL(blob)} : {fail: true};
      } catch { entry = {fail: true}; }
      if (mine.alive) mine.cache.set(url, entry); else if (entry.blob) URL.revokeObjectURL(entry.blob);
      resolve(entry);
    });
  });
  state.cache.set(url, {pending});
  pump();
  return pending;
}
function pump() {
  while (active < MAX_PARALLEL && queue.length) {
    const job = queue.shift(); active++;
    job().finally(() => { active--; pump(); });
  }
}

function videosHtml(videos) {
  return videos.length ? `<div class="ars-vcards" data-ars-videos>${videos.map((v, i) => `<div class="ars-vcard" data-ars-vcard="${i}"><span class="ars-vslot"></span><a class="ars-vlabel" href="${esc(v.url)}" target="_blank" rel="noopener noreferrer" title="유튜브에서 열기">${esc(v.label || '하이라이트 영상')}</a></div>`).join('')}</div>` : '';
}

// 리뷰 안 자리표시(<div data-ars-media-box>)를 채운다. 같은 경기를 다시 그려도 받은 사진은 다시 받지 않는다.
export function mount(box, match, {videos = [], photos = []} = {}) {
  if (!box) return;
  if (state.id !== match.id) { revokeAll(); state.id = match.id; }
  box.innerHTML = videosHtml(videos) + (photos.length ? '<div class="ars-photos" data-ars-photos></div>' : '');
  videos.forEach((v, i) => box.querySelector(`[data-ars-vcard="${i}"] .ars-vslot`)?.replaceWith(videoBox(v.video)));
  const host = box.querySelector('[data-ars-photos]');
  if (host) mountPhotos(host, photos);
}

function mountPhotos(host, photos) {
  const slots = [];
  let io = null;
  const paintStrip = () => {
    io?.disconnect();
    host.dataset.state = 'strip';
    host.innerHTML = `<div class="ars-strip" role="list" aria-label="경기 분위기 사진">${photos.map((p, i) => `<button type="button" role="listitem" class="ars-photo" data-ars-photo="${i}" data-state="wait" aria-label="${esc(p.label || `경기 사진 ${i + 1}`)} 크게 보기" disabled><img alt="" decoding="async" hidden></button>`).join('')}</div>`;
    slots.length = 0;
    host.querySelectorAll('[data-ars-photo]').forEach(b => slots.push(b));
    slots.forEach((b, i) => {
      const held = state.cache.get(photos[i].url);
      if (held?.blob) show(b, held.blob); else if (held?.fail) b.dataset.state = 'fail';
    });
    if (typeof IntersectionObserver !== 'function') { slots.forEach(b => want(b)); return; }
    io = new IntersectionObserver(entries => { for (const e of entries) if (e.isIntersecting) { io.unobserve(e.target); want(e.target); } },
      {root: host.querySelector('.ars-strip'), rootMargin: '0px 288px 0px 288px'}); // 보이는 칸 + 다음 두 장쯤
    slots.forEach(b => { if (b.dataset.state === 'wait') io.observe(b); });
  };
  const show = (b, src) => {
    const img = b.querySelector('img');
    img.onload = () => { img.hidden = false; b.dataset.state = 'shown'; b.disabled = false; };
    img.onerror = () => { b.dataset.state = 'fail'; settle(); };
    img.src = src;
  };
  const want = b => {
    if (b.dataset.state !== 'wait' || b.dataset.asked) return;
    b.dataset.asked = '1';
    load(photos[Number(b.dataset.arsPhoto)].url).then(entry => {
      if (!b.isConnected) return;
      if (entry.blob) show(b, entry.blob); else { b.dataset.state = 'fail'; settle(); }
    });
  };
  // 받은 것이 하나도 없고 기다리는 것도 없으면 한 줄로(같은 높이 안).
  function settle() {
    if (!host.isConnected || host.dataset.state === 'failed') return;
    const all = slots.map(b => b.dataset.state);
    if (all.includes('shown') || slots.some(b => b.dataset.asked && b.dataset.state === 'wait') || !all.includes('fail')) return;
    host.dataset.state = 'failed'; io?.disconnect();
    host.innerHTML = '<p class="ars-photo-fail" role="status"><span>사진을 불러오지 못했어요</span><button type="button" class="ars-small" data-ars-photo-retry>다시 시도</button></p>';
  }
  host.addEventListener('click', event => {
    if (event.target.closest('[data-ars-photo-retry]')) {
      for (const p of photos) if (state.cache.get(p.url)?.fail) state.cache.delete(p.url);
      paintStrip(); return;
    }
    const b = event.target.closest('[data-ars-photo]');
    if (b && !b.disabled) openViewer(Number(b.dataset.arsPhoto), b);
  });
  async function openViewer(index, trigger) {
    const {openDocumentPhotoView} = await import('./photo-view.js'); // 크게 보기 공용 부품(핀치·두 번 톡·휠 확대, 좌우 넘기기, 뒤로가기 = 닫기). 눌렀을 때만 불러온다.
    const caption = p => `<span>${esc([p.label, p.credit].filter(Boolean).join(' · '))}</span>${p.link ? ` <a href="${esc(p.link)}" target="_blank" rel="noopener noreferrer">원문 보기</a>` : ''}`;
    const paintCaption = p => {
      const view = document.querySelector('[data-basket-photo-view]'); if (!view) return;
      let el = view.querySelector('[data-ars-photo-cap]');
      if (!el) { el = document.createElement('p'); el.className = 'ars-photo-cap'; el.dataset.arsPhotoCap = ''; view.append(el); }
      el.innerHTML = caption(p);
    };
    const itemAt = i => {
      const p = photos[i]; paintCaption(p);
      return {file: {name: p.label || `경기 사진 ${i + 1}`}, driveHref: '', getUrl: () => load(p.url).then(entry => { if (!entry.blob) throw new Error('photo'); return entry.blob; })};
    };
    const first = itemAt(index);
    openDocumentPhotoView({file: first.file, getUrl: first.getUrl, trigger, nav: {count: photos.length, index, item: itemAt}});
  }
  paintStrip();
}
