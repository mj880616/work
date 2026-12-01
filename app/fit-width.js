// WEEKLY-일정수정한줄(사용자 11/29 11:33 "칸이 글자가 늘어나면 반응형으로 늘어나"): 들어 있는 글자 길이만큼 옆으로 늘어나는 공용 칸.
// 쓰는 법: fitWidthField(input) — 칸에 data-fit-width 를 달면 폭은 공용 CSS(ui-standard.css '[data-fit-width]')가 정한다:
//   field-sizing:content(빈 칸은 자리표시 글자 폭, 글을 치면 글만큼, 지우면 다시 줄어듦) + 최대 폭은 칸을 담은 상자 폭(max-width:100%).
//   한 줄에 다 안 들어가면 그 칸부터 다음 줄로 내려가는 것은 칸을 담은 줄(flex-wrap)이 맡는다. 높이는 공용 auto-grow.js 그대로.
// field-sizing 을 모르는 브라우저(옛 삼성 인터넷·사파리 등)는 아래 글자 폭 셈으로 같은 폭을 칸에 적는다(입력할 때마다).
//   셈은 글꼴을 재지 않고 글자 종류로만 어림한다(한글·한자·전각 = 1em, 그 밖 = 0.6em) — 칸을 그리기 전(화면에 붙기 전)에도 같은 값.
// 기기에 아무것도 저장하지 않는다.

const WIDE = /[ᄀ-ᇿ⺀-鿿가-힯豈-﫿＀-￯]/u;

// 글 → 어림 폭(em). 시험용 순수 셈.
export function textEm(text) {
  let em = 0;
  for (const ch of String(text ?? '')) em += WIDE.test(ch) ? 1 : 0.6;
  return Math.round(em * 100) / 100;
}

export const fitWidthSupported = () => {
  try { return !!globalThis.CSS?.supports?.('field-sizing', 'content'); } catch { return false; }
};

// 지원하지 않는 브라우저에서 칸에 적는 폭: 글(없으면 자리표시)의 어림 폭 + 칸 안 여백·테두리(CSS 변수 --fit-width-edge, 기본 16px) + 커서 자리.
export function fallbackWidth(el) {
  const text = el.value || el.placeholder || '';
  return `calc(${Math.max(1, textEm(text))}em + var(--fit-width-edge, 16px) + 2px)`;
}

function paint(el) { el.style.width = fallbackWidth(el); }

export function fitWidthField(el) {
  if (!el) return el;
  el.dataset.fitWidth = '';
  if (!fitWidthSupported()) {
    paint(el);
    el.addEventListener('input', () => paint(el));
    el.addEventListener('change', () => paint(el));
  }
  return el;
}
