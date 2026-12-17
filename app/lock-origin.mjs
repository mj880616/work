// 지금 쓰는 곳 없음(사용자 12/3 15:55 "잊지말기는 걍 잠그지마" — 잊지 말기·'기억할 것' 카드는 잠금 대상이 아니다. 앞서 #3480이 이 함수로 줄을 가렸으나 뒤집음). 순수 함수와 시험만 남겨 두고, 지우는 건 별도 정리 후보.
// (옛 설명) LOCK-가족기억줄: 통화·텔레그램에서 온 내용이 노트 줄로 옮겨진 뒤에도 잠금 대상인지 한 곳에서 가린다.
// 노트 줄은 글(문단)뿐이라 출처 칸이 따로 없다. 줄을 노트로 옮기는 길(가족 줄의 noteLine, 잊지 말기 줄의 listLine)이
// 줄 끝 괄호 꼬리 '(통화 11/5)'·'(텔레그램 12/1 · 말한 때: …)'·'(텔레그램 · 방 · 12/3)'·'(소식 · 텔레그램 · 12/2)'를 붙인다 — 읽는 쪽은 그 꼬리만 본다.
// 사람이 꼬리를 지운 줄은 출처를 알 수 없다(PR 본문 '남은 위험'). 서버가 주는 데이터 범위는 바꾸지 않는다(화면 가림).
// 판정(숨김 여부)은 feature-lock.js 한 곳이고, 여기는 '줄 → 출처'와 '출처 → 잠겼나'만 한다.
export const ORIGIN_FEATURE = Object.freeze({telegram: 'telegram', call: 'calls'});
const WORD = Object.freeze({'텔레그램': 'telegram', '통화': 'call'});

// 줄 맨 끝 괄호 꼬리의 출처. 'telegram'·'call'·''(알 수 없음).
export function lineOrigin(text) {
  const tail = String(text ?? '').match(/\(([^()]*)\)\s*$/);
  if (!tail) return '';
  const parts = tail[1].split('·').map(s => s.trim());
  if (parts[0] === '소식') parts.shift();
  const first = (parts[0] || '').split(/\s+/)[0];
  return WORD[first] || '';
}

// 지금 잠겨 가려야 하는 출처. 판정식은 잊지 말기 목록·조직 주요 인물과 같다(hides + 설정을 읽은 뒤).
export function lockedOrigins(win = globalThis.window) {
  const lock = win?.KPTUFeatureLock;
  const on = feature => !!lock?.hides?.(feature) && !!lock?.settings?.();
  return {telegram: on(ORIGIN_FEATURE.telegram), call: on(ORIGIN_FEATURE.call)};
}

// 줄들 → {shown, hidden}. hidden은 잠겨 가린 줄 수(잠김 한 줄에 합산). locks: lockedOrigins() 결과.
export function splitLocked(lines, locks, textOf = l => l.text) {
  const shown = [];
  let hidden = 0;
  for (const line of lines || []) {
    const origin = lineOrigin(textOf(line));
    if (origin && locks?.[origin]) hidden++; else shown.push(line);
  }
  return {shown, hidden};
}
