// HABITCARD(요청 #4314, 시안 채택 12/13): 습관 시트의 '카드' 한 장 그리기(HTML 글자만 만든다 — 상태·누름은 home-repeat.js가 가진다).
// 카드 = 이름·주기·한눈 숫자 / 이번 주·지난주·30일 숫자 / 최근 14일 막대 / 볼 숫자 고르기. 카드(윗부분)를 누르면 그 습관 세부(달력)로 들어간다.
// 숫자 계산은 repeat-stats-model.mjs 한 곳. 걷기 같은 새 카드도 같은 틀(지표 목록·목표)에 들어간다. 기기 저장 없음.
import {fmtMetric} from './repeat-stats-model.mjs';

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const dayShort = d => `${+d.slice(5, 7)}/${+d.slice(8)}`;

// head = {mini, big, small}: 이름 줄에 보이는 주기 글자와 기존 한눈 숫자(연속·이번 주 n/m, repeat-model trackStat).
export function cardHtml({track, stats, head}) {
  const {metric, metrics, periods, bars, goal, goalH} = stats, id = esc(track.id);
  const nums = periods.map(p => `<span class="hrp-num" data-repeat-period="${p.id}"><span class="hrp-num-k">${esc(p.name)}</span><b class="hrp-num-v">${esc(p.text)}</b>`
    + (p.gap ? `<span class="hrp-num-g${p.gap.over ? ' is-over' : ''}" data-repeat-gap>목표 ${esc(p.gap.text)}</span>` : '<span class="hrp-num-g"></span>') + '</span>').join('');
  const barList = bars.map(b => {
    const tip = `${dayShort(b.day)} ${b.value == null ? '기록 없음' : fmtMetric(metric, b.value)}${b.gap ? ` (목표 ${b.gap.text})` : ''}`;
    return `<i class="hrp-bar${b.today ? ' is-today' : ''}${b.value == null ? ' is-empty' : ''}${b.gap?.over ? ' is-over' : ''}" style="height:${b.h}%" title="${esc(tip)}"></i>`;
  }).join('');
  const goalLine = goalH != null ? `<i class="hrp-goal" style="bottom:${goalH}%" aria-hidden="true"></i>` : '';
  const goalNote = goal ? `<span class="hrp-goal-note">점선 = 하루 목표 ${esc(fmtMetric(metric, goal))}</span>` : '';
  const chips = metrics.length > 1
    ? `<div class="hrp-card-metrics" role="group" aria-label="${esc(track.name)} 볼 숫자">${metrics.map(m => `<button type="button" class="ds-chip" data-repeat-metric="${esc(m.id)}" data-repeat-track="${id}" aria-pressed="${m.id === metric.id}">${esc(m.name)}</button>`).join('')}</div>` : '';
  return `<li class="hrp-card" data-repeat-card-item="${id}">`
    + `<button type="button" class="ghost hrp-card-open" data-repeat-card="${id}" aria-label="${esc(track.name)} 자세히">`
    + `<span class="hrp-card-head"><b class="hrp-it-name">${esc(track.name)}</b><span class="hrp-mini">${esc(head.mini)}</span><span class="hrp-stat"><span class="hrp-big">${esc(head.big)}</span>${head.small ? ` · ${esc(head.small)}` : ''}</span><span class="hrp-card-go" aria-hidden="true">›</span></span>`
    + `<span class="hrp-nums" data-repeat-metric-name="${esc(metric.name)}">${nums}</span>`
    + `<span class="hrp-bars-wrap"><span class="hrp-bars" role="img" aria-label="${esc(`${track.name} ${metric.name} 최근 ${bars.length}일`)}">${goalLine}${barList}</span>`
    + `<span class="hrp-bars-axis"><span>${esc(dayShort(bars[0].day))}</span>${goalNote}<span>오늘</span></span></span>`
    + '</button>' + chips + '</li>';
}
