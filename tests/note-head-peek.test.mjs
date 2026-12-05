import test from 'node:test';
import assert from 'node:assert/strict';

// NOTE-머리줄잠깐: 폰 노트 머리 줄은 위로 밀 때만 보이고, 멈추면 사라지며, 맨 위에서는 늘 보인다.
function env({ phone = true, y = 0 } = {}) {
  const listeners = {}; const mql = { matches: phone, addEventListener(_, f) { mql.f = f; }, removeEventListener() {} };
  globalThis.window = { scrollY: y, matchMedia: () => mql, addEventListener: (t, f) => { listeners[t] = f; }, removeEventListener: t => { delete listeners[t]; } };
  const head = { dataset: {} };
  return { head, scroll: to => { window.scrollY = to; listeners.scroll?.(); }, listeners };
}
const wait = ms => new Promise(r => setTimeout(r, ms));
const { bindNoteHeadPeek, PEEK_IDLE_MS } = await import('../app/note-head-peek.js');

test('맨 위에서는 보인다', () => { const e = env(); bindNoteHeadPeek(e.head); assert.equal(e.head.dataset.peek, 'on'); });
test('아래로 밀면 숨고, 위로 밀면 보이고, 멈추면 사라진다', async () => {
  const e = env(); const b = bindNoteHeadPeek(e.head);
  e.scroll(500); assert.equal(e.head.dataset.peek, 'off');
  e.scroll(400); assert.equal(e.head.dataset.peek, 'on');
  await wait(PEEK_IDLE_MS + 100); assert.equal(e.head.dataset.peek, 'off');
  b.destroy();
});
test('위로 밀어 맨 위에 닿으면 계속 보인다', async () => {
  const e = env(); const b = bindNoteHeadPeek(e.head);
  e.scroll(300); e.scroll(0); await wait(PEEK_IDLE_MS + 100); assert.equal(e.head.dataset.peek, 'on'); b.destroy();
});
test('폰이 아니면 아무 표시도 하지 않고, destroy하면 걷는다', () => {
  const e = env({ phone: false }); const b = bindNoteHeadPeek(e.head);
  e.scroll(300); assert.equal(e.head.dataset.peek, undefined);
  b.destroy(); assert.equal(e.listeners.scroll, undefined);
});
