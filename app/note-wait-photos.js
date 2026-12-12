// 올리는 중인 노트 사진(S87-05): 노트 [저장]을 눌렀을 때 아직 다 못 올린 사진은 편집창을 닫은 뒤에도 뒤에서 올린다. 글에는 사진 자리(image.wait)가 저장돼 있고,
// 올림이 끝나면 한 번에 그 자리의 주소를 채운다(ed-wait-model.mjs). 메모리뿐(기기 저장 없음) — 화면을 새로고침하거나 닫으면 올리던 것은 끊기고,
// 자리는 글에 남아 '올리지 못한 사진'으로 보이며 수정에서 [다시 올리기]·[지우기]로 정리한다. 새로고침 전에는 먼저 묻는다(kptu:before-reload).
// 올림은 노트마다 한 장씩 차례로(서버가 한 노트의 첨부를 한 번에 하나씩만 받는다) — 한 장이 실패해도 다음 장은 이어서 올린다.
import {announceDock} from './upload-progress.js';
import {RETRY_UPLOAD_WORD, DROP_FAILED_WORD} from './upload-label.mjs';

// parallel(요청 3669 2단계): 한 노트의 사진을 몇 장까지 함께 올릴지(노트 3 — 서버가 겹친 첨부 저장을 다시 읽어 붙인다). 없으면 한 장씩.
export function createWaitLine({upload, fill, scope = () => '', say = announceDock, parallel = 1}) {
  const width = Math.max(1, Math.min(3, Math.floor(Number(parallel)) || 1));
  const items = new Map(); // 표 → {noteId, token, file, flight, status: 'going'|'failed', src, error}
  const subs = new Set();
  const chains = new Map(); // noteId → 끝나는 약속(다음 올림이 그 뒤에 선다)
  const changed = () => { for (const f of subs) { try { f(); } catch { /* 화면 쪽 일이 올림을 막지 않는다 */ } } };
  const mine = noteId => [...items.values()].filter(it => it.noteId === noteId);
  const word = list => `사진 ${list.length}장`;

  // 노트 하나의 사진들을 고른 차례대로(width장까지 함께) 올리고(앞 사진이 실패해도 이어서), 올라간 것은 글에 한 번에 채운다.
  async function run(noteId, tokens) {
    const owner = scope();
    const done = new Map(), failed = [];
    let next = 0, left = tokens.length;
    const lane = async () => {
      while (next < tokens.length) {
        const i = next++, it = items.get(tokens[i]);
        if (!it || it.status !== 'going') { left--; continue; }
        if (owner !== scope()) return;
        try {
          // more = 이 사진 말고도 아직 안 끝난 사진이 있다. 함께 올릴 때는 올린 뒤에 묻는 함수(마지막에 끝난 한 장이 노트 다시 읽기·글자 읽기를 맡는다).
          const sendNow = () => upload(noteId)(it.file, {more: width > 1 ? () => left > 1 : i < tokens.length - 1});
          // 저장과 겹쳐 이미 가던 한 장이 '그사이 바뀜'으로 거절되면(저장이 노트 판을 먼저 옮김) 새 판에서 한 번 더 올린다.
          const made = it.flight ? await it.flight.catch(e => { if (e?.code === 'note_changed') return sendNow(); throw e; }) : await sendNow();
          it.flight = null;
          it.src = made.src; done.set(it.token, made.src);
        } catch (e) {
          it.flight = null;
          if (e?.code === 'upload_cancelled') { done.set(it.token, null); continue; } // ✕: 그 한 장은 넣지 않는다(자리도 뺀다)
          if (owner !== scope()) return;
          it.status = 'failed'; it.error = e; failed.push(it);
        } finally { left--; }
        changed();
      }
    };
    await Promise.all(Array.from({length: Math.min(width, tokens.length) || 1}, lane));
    if (owner !== scope()) return;
    if (done.size) await finish(noteId, done);
    for (const token of done.keys()) { const it = items.get(token); if (it && !it.fillFailed) items.delete(token); }
    changed();
    const ok = [...done.values()].filter(Boolean).length;
    if (failed.length) {
      const list = failed;
      say({text: `${word(list)}을 올리지 못했어요`, note: list[0].error?.message || '', error: true, ms: 0,
        actions: [{label: RETRY_UPLOAD_WORD, aria: `못 올린 사진 ${RETRY_UPLOAD_WORD}`, run: () => retry(list.map(it => it.token))}, {label: DROP_FAILED_WORD, aria: `못 올린 사진 자리 ${DROP_FAILED_WORD}`, run: () => drop(list.map(it => it.token))}]});
    } else if (ok) say({text: `${word([...done.values()].filter(Boolean))}을 올렸어요`});
  }
  async function finish(noteId, done) {
    try { await fill(noteId, done); for (const token of done.keys()) { const it = items.get(token); if (it) it.fillFailed = false; } }
    catch (e) {
      for (const token of done.keys()) { const it = items.get(token); if (it) { it.fillFailed = true; it.status = 'failed'; it.error = e; } }
      say({text: `${word([...done.keys()])}은 올렸지만 글에 넣지 못했어요`, note: e?.message || '', error: true, ms: 0,
        actions: [{label: '다시 시도', aria: '글에 사진 넣기 다시 시도', run: () => { void finish(noteId, done).then(() => { for (const t of done.keys()) items.delete(t); changed(); }); }}]});
    }
  }
  const enqueue = (noteId, tokens) => {
    const before = chains.get(noteId) || Promise.resolve();
    const mineRun = before.then(() => run(noteId, tokens), () => run(noteId, tokens));
    const tail = mineRun.then(() => {}, () => {});
    chains.set(noteId, tail);
    void tail.then(() => { if (chains.get(noteId) === tail) chains.delete(noteId); });
    return mineRun;
  };
  function add(noteId, list) {
    const tokens = [];
    for (const {token, file, flight = null} of list) { items.set(token, {noteId, token, file, flight, status: 'going', src: '', error: null}); tokens.push(token); }
    changed();
    return tokens.length ? enqueue(noteId, tokens) : Promise.resolve();
  }
  function retry(tokens) {
    const byNote = new Map();
    for (const token of tokens) {
      const it = items.get(token); if (!it || it.status !== 'failed' || it.fillFailed) continue;
      it.status = 'going'; it.error = null; byNote.set(it.noteId, [...(byNote.get(it.noteId) || []), token]);
    }
    changed();
    for (const [noteId, list] of byNote) void enqueue(noteId, list);
  }
  // 못 올린 사진 자리를 글에서 그 한 장만 지운다.
  async function drop(tokens) {
    const byNote = new Map();
    for (const token of tokens) { const it = items.get(token); if (it) byNote.set(it.noteId, [...(byNote.get(it.noteId) || []), token]); }
    for (const [noteId, list] of byNote) {
      try { await fill(noteId, new Map(list.map(t => [t, null]))); for (const t of list) items.delete(t); }
      catch (e) { say({text: '사진 자리를 삭제하지 못했어요', note: e?.message || '', error: true, ms: 0}); }
    }
    changed();
  }
  return {
    add, retry, drop,
    // 편집기가 그 표의 사진을 어떻게 보는지: 'going'(올리는 중) · 'failed'(못 올림) · null(이 화면은 모름 — 끊긴 자리).
    state: token => { const it = items.get(token); return !it ? null : it.status === 'going' ? 'going' : 'failed'; },
    forget: token => { items.delete(token); changed(); },
    going: noteId => mine(noteId).some(it => it.status === 'going'),
    any: () => [...items.values()].some(it => it.status === 'going'),
    subscribe: fn => { subs.add(fn); return () => subs.delete(fn); },
  };
}
