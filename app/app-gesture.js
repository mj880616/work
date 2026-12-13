// EDGRIP2(요청 #4326): 폰 앱(안드로이드)에서 노트 편집기 줄 손잡이 자리(화면 양쪽 끝)를 시스템 뒤로가기 제스처에서 빼 달라고 앱 다리(KPTUAppShell)로 알린다.
// - 폰 앱이 아닌 곳(브라우저)은 아무 일도 하지 않는다 — 웹 브라우저는 시스템 제스처를 막을 수 없다.
// - 편집기마다 자기 사각형을 이름(owner)으로 올리고, 이 파일이 모든 편집기의 사각형을 합쳐 바뀔 때만 한 번 보낸다. 저장 없음(메모리만).
import {gestureMessage} from './app-gesture-model.mjs';

const BRIDGE = 'KPTUAppShell';
const owners = new Map();
let lastSent = '';
export const inApp = () => /KPTUAndroid/i.test(globalThis.navigator?.userAgent || '');
const bridge = () => { const b = globalThis[BRIDGE]; return b && typeof b.postMessage === 'function' ? b : null; };
function send() {
  const b = bridge();
  if (!b) return;
  const all = [...owners.values()].flat();
  const text = gestureMessage(all, {width: globalThis.innerWidth, height: globalThis.innerHeight});
  if (text === lastSent) return;
  lastSent = text;
  try { b.postMessage(text); } catch { lastSent = ''; }
}
export function setGripExclusion(owner, rects) {
  if (!inApp()) return;
  if (rects && rects.length) owners.set(owner, rects); else owners.delete(owner);
  send();
}
