// APP-뒤에서올리기 1단계(요청함 11/11 06:56, 설계 docs/design/phone-widget-auth.md 16절): 폰 앱 안에서 고른 사진·파일을 앱에 넘겨 뒤에서 올린다.
// 폰 앱 화면(WebView)은 앱이 뒤로 가면 화면 안 올리기가 끊긴다. 그래서 앱 다리(KPTUAppShell, 허용 Origin 최상위 화면만)로 파일을 넘기고,
// 앱이 앱 전용 임시 폴더 → WorkManager로 지금 서버 입구(library-files)에 올린다. 다른 앱으로 가도·앱을 닫아도·인터넷이 잠깐 끊겨도 이어진다.
// 다리: up:hello → up:state:{"v":2,"on","login","kinds":["meeting"],"jobs":[…]} / up:login → up:ack(login) (S67-38, 위젯 로그인이 없으면 앱 로그인으로 만든다) / up:start:{"kind","meeting","project","count"} → up:ack(id)
//   · up:begin:{"name","mime","size","title","category","date"} · up:part:<base64> · up:end → 걸음마다 up:ack:{"ok","step","error"}
//   · up:go → up:ack(id) / up:cancel / up:seen:<묶음> / (앱 → 웹) up:job:{"id","kind","target","total","left","state","reason","docs","errors"}
//   규칙은 android-app BackUploadRules(JVM 시험).
// 이 모듈은 '다리가 있으면 넘긴다'만 한다: 넘기지 못하면 {ok:false}를 돌려주고, 부른 곳이 지금 길(화면 안 올리기)로 올린다.
// PC·폰 브라우저에는 다리가 없고, 옛 앱은 up:hello에 답하지 않으며, 위젯 로그인이 없는 앱은 on:false로 답한다 → 모두 지금 길.
// 넘기는 것은 파일 바이트·대상 id·사진 칸(제목·종류·날짜)뿐이다. 로그인 정보·토큰은 이 모듈이 읽지도 넘기지도 않는다.
// 바이트는 이 화면 메모리에만, 기기 저장소에 두지 않는다. 파일 이름·내용은 로그에 쓰지 않는다.
// APP-뒤에서받기 ①(요청 4226): 같은 다리로 [파일] 클라우드 → 이 폰 받기도 앱에 맡긴다(kinds에 'down'인 앱).
//   up:down:{"mode","whole","confirm":true,"items":[{"source","id","size","dir","name"}…]} → up:ack(step down, id) / up:dseen:<묶음>
//   / (앱 → 웹) up:djob:{"id","mode","total","done","failed","left","state","reason","first","kept","got","size","dirs"} · up:state의 downs:[…]
//   넘기는 것은 클라우드 id·이름·크기·받을 폰 폴더뿐(바이트·토큰 없음). 받기는 앱이 위젯 세션으로 서버에서 직접 한다.
// APP-뒤에서올리기 ②(요청 4226 ②): 같은 다리로 [파일] 이 폰 → 클라우드 올리기도 앱에 맡긴다(kinds에 'put'인 앱).
//   up:put:{"mode","whole","confirm":true,"items":[{"path","size","source","to","big"?}…]}(whole = 폴더째 옮기기: 하나라도 못 올리면 원본 모두 둠) → up:ack(step put, id) / up:pseen:<묶음>
//   / (앱 → 웹) up:pjob:{"id","mode","total","done","failed","left","state","reason","first","sent","size","sids","moved","dirs"} · up:state의 puts:[…]
//   넘기는 것은 이 폰 파일 경로·크기·받을 클라우드 폴더 id뿐(바이트·토큰·이어 올리기 주소 없음). 올리기는 앱이 위젯 세션으로 서버 입구(cloud-files)를 부르고 클라우드에 직접 보낸다.
//   sids = 앱이 올리는 중인 서버 작업표 줄 id(화면이 '이 탭이 쥐지 않은 멈춘 줄'로 보고 끝내지 않게), moved = 옮기기에서 다 올린 폰 원본 경로(화면이 휴지통으로).
import {word} from './brand/brand.mjs';
const BRIDGE = 'KPTUAppShell';
export const UP_HELLO_MS = 1500, UP_LOGIN_MS = 30000, UP_STEP_MS = 30000, UP_PART = 384 * 1024, UP_MAX = 20, UP_FILE_MAX = 100 * 1024 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BATCH = /^[A-Za-z0-9_-]{16,64}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const STATES = ['run', 'done', 'stopped'];
const DOWN_MAX = 500;
const PUT_MAX = 200;
const JOB_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function base64Of(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

// 앱이 알려 준 묶음 하나를 화면이 쓰는 모양으로(모르는 값은 버린다). docs·errors는 넘긴 파일 순서 그대로다.
function readJob(v) {
  if (!v || typeof v !== 'object' || !BATCH.test(String(v.id || '')) || !STATES.includes(v.state)) return null;
  const list = a => (Array.isArray(a) ? a.slice(0, UP_MAX).map(x => (typeof x === 'string' ? x : '')) : []);
  const n = x => (Number.isInteger(x) && x >= 0 && x <= UP_MAX ? x : 0);
  return {
    id: v.id, kind: String(v.kind || ''), target: UUID.test(String(v.target || '')) ? String(v.target).toLowerCase() : '',
    total: n(v.total), left: n(v.left), state: v.state, reason: typeof v.reason === 'string' ? v.reason.slice(0, 20) : '',
    docs: list(v.docs).map(d => (UUID.test(d) ? d.toLowerCase() : '')), errors: list(v.errors).map(e => e.slice(0, 20)),
  };
}

// 앱이 알려 준 받기 묶음 하나(모르는 값은 버린다). 개수·바이트·폴더 경로만 있다.
function readDown(v) {
  if (!v || typeof v !== 'object' || !BATCH.test(String(v.id || '')) || !STATES.includes(v.state)) return null;
  const n = (x, max) => (Number.isInteger(x) && x >= 0 && x <= max ? x : 0);
  const big = x => (Number.isSafeInteger(x) && x >= 0 ? x : 0);
  const total = n(v.total, DOWN_MAX);
  return {
    id: v.id, mode: v.mode === 'move' ? 'move' : 'copy', total, done: n(v.done, total), failed: n(v.failed, total), left: n(v.left, total),
    state: v.state, reason: typeof v.reason === 'string' ? v.reason.slice(0, 20) : '', first: typeof v.first === 'string' ? v.first.slice(0, 20) : '',
    kept: n(v.kept, total), got: big(v.got), size: big(v.size), dirs: Array.isArray(v.dirs) ? v.dirs.filter(d => typeof d === 'string').slice(0, 20) : [],
  };
}

// 앱이 알려 준 올리기(이 폰 → 클라우드) 묶음 하나(모르는 값은 버린다). 개수·바이트·서버 줄 id·폰 경로만 있다.
function readPut(v) {
  if (!v || typeof v !== 'object' || !BATCH.test(String(v.id || '')) || !STATES.includes(v.state)) return null;
  const n = (x, max) => (Number.isInteger(x) && x >= 0 && x <= max ? x : 0);
  const big = x => (Number.isSafeInteger(x) && x >= 0 ? x : 0);
  const strs = (a, max) => (Array.isArray(a) ? a.filter(d => typeof d === 'string').slice(0, max) : []);
  const total = n(v.total, PUT_MAX);
  return {
    id: v.id, mode: v.mode === 'move' ? 'move' : 'copy', whole: v.whole === true, total, done: n(v.done, total), failed: n(v.failed, total), left: n(v.left, total),
    state: v.state, reason: typeof v.reason === 'string' ? v.reason.slice(0, 20) : '', first: typeof v.first === 'string' ? v.first.slice(0, 20) : '',
    sent: big(v.sent), size: big(v.size), sids: strs(v.sids, PUT_MAX).filter(x => JOB_ID.test(x)), moved: strs(v.moved, PUT_MAX), dirs: strs(v.dirs, 20),
  };
}

// 사진 칸: 웹 photoUploadFields가 만든 것({title, category, document_date}) 그대로 받는다.
function beginText(file, fields) {
  const o = {name: String(file.name || '').slice(0, 255), mime: String(file.type || ''), size: file.size};
  const title = String(fields?.title || '').trim(), category = String(fields?.category || '').trim(), date = String(fields?.document_date || '');
  if (title) o.title = title.slice(0, 200);
  if (category) o.category = category.slice(0, 40);
  if (DATE.test(date)) o.date = date;
  return `up:begin:${JSON.stringify(o)}`;
}

export function createAppUpload(win = globalThis.window, {helloMs = UP_HELLO_MS, stepMs = UP_STEP_MS, loginMs = UP_LOGIN_MS} = {}) {
  const ua = /KPTUAndroid/i.test(win?.navigator?.userAgent || '');
  const bridge = win?.[BRIDGE];
  const usable = ua && !!bridge && typeof bridge.postMessage === 'function' && typeof bridge.addEventListener === 'function';
  let known = false, on = false, login = false, kinds = [], hello = null, wait = null, busy = false, watching = false, signing = null;
  const jobs = new Map(), listeners = new Set(), downs = new Map(), downListeners = new Set(), puts = new Map(), putListeners = new Set();
  const send = t => { try { bridge.postMessage(t); return true; } catch { return false; } };
  const parse = (d, head) => { try { return JSON.parse(d.slice(head.length)); } catch { return null; } };
  const tell = job => { for (const fn of [...listeners]) { try { fn(job); } catch {} } };
  const keep = raw => { const job = readJob(raw); if (!job) return; jobs.set(job.id, job); tell(job); };
  const keepDown = raw => {
    const job = readDown(raw); if (!job) return;
    downs.set(job.id, job);
    for (const fn of [...downListeners]) { try { fn(job); } catch {} }
  };
  const keepPut = raw => {
    const job = readPut(raw); if (!job) return;
    puts.set(job.id, job);
    for (const fn of [...putListeners]) { try { fn(job); } catch {} }
  };
  if (usable) {
    bridge.addEventListener('message', event => {
      const d = typeof event?.data === 'string' ? event.data : '';
      if (d.startsWith('up:state:')) {
        const v = parse(d, 'up:state:');
        known = v?.v >= 1; on = known && v?.on === true;
        // S67-38: v2 앱은 위젯 로그인이 없어도(on:false) 앱 로그인으로 뒤에서 올리기 세션을 만들 수 있다(login:true → up:login).
        login = known && v?.v >= 2 && v?.login === true;
        kinds = known && Array.isArray(v?.kinds) ? v.kinds.filter(k => typeof k === 'string').slice(0, 20) : [];
        // 앱이 아는 묶음이 곧 전부다(화면이 닫혀 있던 동안 끝난 것 포함). 앱에 없는 것은 지운다.
        if (known && Array.isArray(v?.jobs)) { jobs.clear(); v.jobs.slice(0, 50).forEach(keep); }
        if (known && Array.isArray(v?.downs)) { downs.clear(); v.downs.slice(0, 50).forEach(keepDown); }
        if (known && Array.isArray(v?.puts)) { puts.clear(); v.puts.slice(0, 50).forEach(keepPut); }
        const h = hello; hello = null; h?.ok(known && on);
        // 앱이 로그인이 없어 멈춰 둔 묶음이 있으면 앱 로그인으로 다시 잇게 한다(되면 앱이 그 묶음을 다시 건다). 기다리지 않는다.
        if (known && !on && login && [...jobs.values()].some(j => j.state === 'stopped' && j.reason === 'signed_out')) void api.login();
      } else if (d.startsWith('up:job:')) keep(parse(d, 'up:job:'));
      else if (d.startsWith('up:djob:')) keepDown(parse(d, 'up:djob:'));
      else if (d.startsWith('up:pjob:')) keepPut(parse(d, 'up:pjob:'));
      else if (d.startsWith('up:ack:')) {
        const v = parse(d, 'up:ack:');
        const r = {ok: v?.ok === true, step: String(v?.step || ''), error: typeof v?.error === 'string' ? v.error.slice(0, 20) : 'failed', id: BATCH.test(String(v?.id || '')) ? v.id : ''};
        // 늦게 온 앞 걸음의 답이 다음 걸음을 끝내지 않게, 기다리는 걸음 이름이 같을 때만(앱이 'bad'로 거절하면 그대로 실패).
        if (wait && (r.step === wait.want || r.step === 'bad')) { const w = wait; wait = null; w.finish(r); }
      }
    });
  }
  // 한 걸음 보내고 답을 기다린다(시간 제한). 답이 없으면 실패.
  const step = (text, want, ms = stepMs) => new Promise(ok => {
    let done = false;
    const finish = r => { if (done) return; done = true; clearTimeout(timer); ok(r); };
    const me = {want, finish};
    const timer = setTimeout(() => { if (wait === me) wait = null; finish({ok: false, step: '', error: 'timeout', id: ''}); }, ms);
    wait = me;
    if (!send(text)) { wait = null; finish({ok: false, step: '', error: 'failed', id: ''}); }
  });
  const ask = () => {
    if (!usable) return Promise.resolve(false);
    if (hello) return hello.promise;
    let ok;
    const promise = new Promise(r => { ok = r; });
    hello = {ok, promise};
    setTimeout(() => { if (hello?.promise === promise) { hello = null; ok(false); } }, helloMs);
    if (!send('up:hello')) { hello = null; ok(false); }
    return promise;
  };
  // 화면으로 돌아오면 앱에 다시 묻는다: 뒤에 있는 동안 끝난 묶음을 알고, 멈춰 있던 묶음은 앱이 이때 다시 건다.
  const watch = () => {
    if (watching || !usable || typeof win?.document?.addEventListener !== 'function') return;
    watching = true;
    win.document.addEventListener('visibilitychange', () => { if (win.document.visibilityState === 'visible' && known) void ask(); });
  };
  const api = {
    get usable() { return usable; },
    // 이 앱 판이 뒤에서 올리기를 안다(up:hello에 답함).
    known: () => usable && known,
    // 지금 뒤에서 올릴 수 있다(위젯 로그인 있음).
    on: () => usable && known && on,
    can: kind => api.on() && kinds.includes(kind),
    // 위젯 로그인은 없지만 앱 로그인으로 만들 수 있다(S67-38, v2 앱).
    canLogin: () => usable && known && !on && login,
    // 앱에 앱 로그인으로 뒤에서 올리기 세션을 만들게 한다(설계 12절 자동 로그인 길 — 이 화면이 자기 접근 토큰으로 봉인만 받아 넘기고, 토큰은 다리에 싣지 않는다).
    // 답: 이제 뒤에서 올릴 수 있는지. 이미 되면 바로 true, 못 하면 false(부른 곳은 지금 길). 한 번에 하나(겹치면 같은 답을 기다린다).
    login() {
      if (api.on()) return Promise.resolve(true);
      if (!api.canLogin() || busy) return Promise.resolve(false);
      if (signing) return signing;
      signing = step('up:login', 'login', loginMs).then(r => { if (r.ok) on = true; return api.on(); }).finally(() => { signing = null; });
      return signing;
    },
    // 앱에 묻는다(옛 앱은 helloMs 뒤 false). 답: 이 앱이 지금 뒤에서 올릴 수 있는지. 부를 때마다 새로 묻는다(위젯 로그인이 그사이 바뀔 수 있음).
    ready() { watch(); return ask(); },
    // 앱이 알려 준 묶음들(올리는 중·끝남·멈춤). target을 주면 그 대상 것만.
    jobs: target => [...jobs.values()].filter(j => !target || j.target === String(target).toLowerCase()),
    // 묶음이 바뀔 때마다 부른다(올리는 중 → 끝). 돌려주는 함수를 부르면 그만 듣는다.
    // 같은 묶음이 여러 번 올 수 있다(앱에 다시 물을 때마다 다시 알려 준다) → 끝난 묶음은 반영한 뒤 seen(id)으로 지운다.
    onJob(fn) { if (typeof fn !== 'function') return () => {}; listeners.add(fn); return () => listeners.delete(fn); },
    // 끝난 묶음을 화면이 반영했으면(목록 새로 읽음) 앱의 기록을 지운다.
    seen(id) { if (!usable || !BATCH.test(String(id || ''))) return false; jobs.delete(id); return send(`up:seen:${id}`); },
    // APP-뒤에서받기 ①: 클라우드 → 폰 받기를 앱에 맡길 수 있다(위젯 로그인 있음 + 'down'을 아는 앱).
    canDown: () => api.can('down'),
    // 앱이 알려 준 받기 묶음들(받는 중·끝남·멈춤).
    downs: () => [...downs.values()],
    onDown(fn) { if (typeof fn !== 'function') return () => {}; downListeners.add(fn); return () => downListeners.delete(fn); },
    downSeen(id) { if (!usable || !BATCH.test(String(id || ''))) return false; downs.delete(id); return send(`up:dseen:${id}`); },
    // items: [{source:'od'|'gd', id, size, dir, name}] (500개까지). 답: {ok:true, id} 또는 {ok:false, error}
    //   error: 'off'(맡길 수 없음) · 'none' · 'too_many' · 'busy' · 'permission'(파일 접근 허용 꺼짐) · 'bad'(앱이 모양을 받지 않음) · 'failed' · 'timeout'
    //   ok:false면 앱에 남는 것이 없다. 부른 곳은 지금 길(화면 안 받기)로 받으면 된다.
    async down({mode, whole = false, items}) {
      if (!api.canDown() || (mode !== 'copy' && mode !== 'move')) return {ok: false, error: 'off'};
      if (!Array.isArray(items) || !items.length) return {ok: false, error: 'none'};
      if (items.length > DOWN_MAX) return {ok: false, error: 'too_many'};
      if (busy || signing) return {ok: false, error: 'busy'};
      busy = true;
      try {
        const r = await step(`up:down:${JSON.stringify({mode, whole: !!whole, confirm: true, items})}`, 'down');
        return r.ok && r.id ? {ok: true, id: r.id} : {ok: false, error: r.error || 'failed'};
      } finally { busy = false; }
    },
    // APP-뒤에서올리기 ②: 이 폰 → 클라우드 올리기를 앱에 맡길 수 있다(위젯 로그인 있음 + 'put'을 아는 앱).
    canPut: () => api.can('put'),
    // 앱이 알려 준 올리기 묶음들(올리는 중·끝남·멈춤).
    puts: () => [...puts.values()],
    // 앱이 지금 올리는 서버 작업표 줄 id(끝나지 않은 묶음 것만).
    putJobIds: () => new Set([...puts.values()].filter(j => j.state !== 'done').flatMap(j => j.sids)),
    onPut(fn) { if (typeof fn !== 'function') return () => {}; putListeners.add(fn); return () => putListeners.delete(fn); },
    putSeen(id) { if (!usable || !BATCH.test(String(id || ''))) return false; puts.delete(id); return send(`up:pseen:${id}`); },
    // items: [{path, size, source:'od'|'gd', to(클라우드 폴더 id, 맨 위는 ''), big?}] (200개까지). 답: {ok:true, id} 또는 {ok:false, error}
    //   error: 'off' · 'none' · 'too_many' · 'busy' · 'permission' · 'bad' · 'failed' · 'timeout'. ok:false면 앱에 남는 것이 없다(부른 곳은 지금 길로).
    async put({mode, whole = false, items}) {
      if (!api.canPut() || (mode !== 'copy' && mode !== 'move')) return {ok: false, error: 'off'};
      if (!Array.isArray(items) || !items.length) return {ok: false, error: 'none'};
      if (items.length > PUT_MAX) return {ok: false, error: 'too_many'};
      if (busy || signing) return {ok: false, error: 'busy'};
      busy = true;
      try {
        const r = await step(`up:put:${JSON.stringify({mode, whole: !!whole, confirm: true, items})}`, 'put');
        return r.ok && r.id ? {ok: true, id: r.id} : {ok: false, error: r.error || 'failed'};
      } finally { busy = false; }
    },
    // target: {kind:'meeting', meeting:<사업 보고 id>, project:<사업영역 id 또는 ''>}
    // entries: [{file: File|Blob(name 있음), fields: {title, category, document_date}(사진만, 없어도 됨)}] (20개까지, 한 개 100MB까지)
    // 돌려주는 값: {ok:true, id, count}(앱이 받아 뒤에서 올리기 시작) 또는 {ok:false, error}.
    //   error: 'off'(다리 없음·옛 앱·위젯 로그인 없음·모르는 대상) · 'none' · 'too_many' · 'too_big' · 'busy' · 'space'(폰 빈 공간 모자람) · 'failed' · 'timeout'
    //   ok:false면 앱에 남는 것이 없다(받다 만 묶음은 버림). 부른 곳은 지금 길로 올리면 된다.
    async send(target, entries, {alive = () => true} = {}) {
      const kind = String(target?.kind || ''), meeting = String(target?.meeting || '').toLowerCase(), project = String(target?.project || '').toLowerCase();
      if (!api.can(kind) || kind !== 'meeting' || !UUID.test(meeting) || (project && !UUID.test(project))) return {ok: false, error: 'off'};
      const list = (entries || []).filter(e => e?.file);
      if (!list.length || list.some(e => !(e.file.size > 0))) return {ok: false, error: 'none'};
      if (list.length > UP_MAX) return {ok: false, error: 'too_many'};
      if (list.some(e => e.file.size > UP_FILE_MAX)) return {ok: false, error: 'too_big'};
      if (busy || signing) return {ok: false, error: 'busy'};
      busy = true;
      try {
        const fail = r => { send('up:cancel'); return {ok: false, error: r?.error && r.error !== 'bad' ? r.error : 'failed'}; };
        let r = await step(`up:start:${JSON.stringify({kind, meeting, project, count: list.length})}`, 'start');
        if (!r.ok || !r.id) return fail(r);
        const id = r.id;
        for (const e of list) {
          if (!alive()) return fail();
          r = await step(beginText(e.file, e.fields), 'begin');
          if (!r.ok) return fail(r);
          for (let at = 0; at < e.file.size; at += UP_PART) {
            let part = '';
            try { part = base64Of(new Uint8Array(await e.file.slice(at, at + UP_PART).arrayBuffer())); } catch { part = ''; }
            if (!part) return fail();
            r = await step(`up:part:${part}`, 'part');
            if (!r.ok) return fail(r);
          }
          r = await step('up:end', 'end');
          if (!r.ok) return fail(r);
        }
        if (!alive()) return fail();
        r = await step('up:go', 'go');
        if (!r.ok) return fail(r);
        return {ok: true, id, count: list.length};
      } finally { busy = false; }
    },
  };
  return api;
}

// 화면 하나에 다리 하나.
let shared = null;
export function appUpload(win = globalThis.window) {
  if (!shared || shared.win !== win) shared = {win, api: createAppUpload(win)};
  return shared.api;
}

// 실패 까닭 코드(앱 BackUploadRules와 같음) → 화면에 보일 한 줄. 인터넷 탓이 아닐 때 '인터넷' 문구를 쓰지 않는다.
export function uploadReasonText(code) {
  switch (String(code || '')) {
    case 'network': return '인터넷이 끊겨 있어요';
    case 'server': return '서버가 잠시 답하지 않아요';
    case 'signed_out': return '앱 로그인을 확인하지 못했어요';
    case 'too_big': return '파일이 너무 커요(100MB까지)';
    case 'forbidden': return '올릴 권한을 확인하지 못했어요';
    case 'gone': return word('사업 보고를 찾지 못했어요');
    case 'unknown': return '올렸는지 확인하지 못했어요';
    case 'missing': return '임시 파일이 사라졌어요';
    case 'internal': return '앱이 업로드를 잇지 못했어요';
    default: return '서버가 받지 않았어요';
  }
}
