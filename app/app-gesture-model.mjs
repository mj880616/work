// EDGRIP2(요청 #4326): 줄 손잡이 사각형을 폰 앱에 알리는 말('gesture:l,t,r,b;…', CSS px 정수)을 만든다(화면 없음, 시험 가능).
// 앱(GestureRules.kt)이 같은 한도로 다시 거른다: 사각형 24개까지, 폭 64까지, 가장자리 80 안쪽에 닿는 것만.
export const GESTURE_MAX_RECTS = 24;
export const GESTURE_MAX_WIDTH = 64;
export const GESTURE_EDGE_REACH = 80;
// rects: [{left, top, right, bottom}](보이는 화면 기준), view: {width, height}. 화면 밖·빈 것·가장자리에 안 닿는 것은 뺀다. 없으면 'gesture:clear'.
export function gestureMessage(rects, view) {
  const w = Math.round(view?.width || 0), h = Math.round(view?.height || 0);
  const out = [];
  for (const r of rects || []) {
    const l = Math.max(0, Math.round(r.left)), t = Math.max(0, Math.round(r.top)), rr = Math.min(w, Math.round(r.right)), b = Math.min(h, Math.round(r.bottom));
    if (!(rr > l && b > t) || rr - l > GESTURE_MAX_WIDTH) continue;
    if (!(l < GESTURE_EDGE_REACH || rr > w - GESTURE_EDGE_REACH)) continue;
    out.push(`${l},${t},${rr},${b}`);
    if (out.length >= GESTURE_MAX_RECTS) break;
  }
  return out.length ? `gesture:${out.join(';')}` : 'gesture:clear';
}
