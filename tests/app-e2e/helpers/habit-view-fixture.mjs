// HABITAPPLY: 확정 시안(docs/design/approved/habit-view.html)과 '같은 가짜 자료'를 앱 가짜 서버(repeat-server.mjs) 모양으로.
// 시안의 MEAL·DRINK·runWeeks·SETS·STEPS·STRETCH 값을 그대로 옮겼다. 오늘 = 2026-12-15(화). 가짜 이름·값만.
import { repeatTrack as T, repeatEntry as E } from './repeat-server.mjs';

export const HV_TODAY = '2026-12-15';
export const HV_NOW = '2026-12-15T01:00:00Z'; // 10:00 KST
const utc = d => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
const iso = ms => new Date(ms).toISOString().slice(0, 10);
const add = (d, n) => iso(utc(d) + n * 864e5);
const wd = d => new Date(utc(d)).getUTCDay(); // 일=0(요청 4599, 시안과 같은 주 첫날)
const weekStart = d => add(d, -wd(d));
const range = (from, n) => Array.from({ length: n }, (_, i) => add(from, i));

export function habitViewFixture() {
  const TODAY = HV_TODAY, L7 = range(add(TODAY, -6), 7), W8 = Array.from({ length: 8 }, (_, i) => add(weekStart(TODAY), (i - 7) * 7));
  const MEAL = {
    '2026-12-09': [1720, 215, 72, 55], '2026-12-10': [2140, 260, 85, 82], '2026-12-12': [1880, 240, 64, 61],
    '2026-12-13': [2310, 300, 70, 88], '2026-12-14': [1790, 205, 95, 58], '2026-12-15': [1240, 150, 58, 40],
    '2026-12-02': [1900, 230, 80, 60], '2026-12-03': [1810, 220, 88, 57], '2026-12-04': [2050, 250, 76, 70], '2026-12-05': [1950, 240, 70, 66], '2026-12-07': [1700, 200, 85, 52], '2026-12-08': [1990, 245, 78, 68],
  };
  const DRINK = { '2026-11-16': 2, '2026-11-20': 3, '2026-11-21': 2, '2026-11-25': 2, '2026-11-28': 3, '2026-11-29': 2, '2026-12-02': 1, '2026-12-04': 2, '2026-12-05': 3, '2026-12-06': 2, '2026-12-09': 1, '2026-12-12': 2, '2026-12-14': 1 };
  const runWeeks = [[4.1, 5.0], [5.2, 4.8, 6.0], [5.0, 5.5], [5.5, 6.1, 5.0], [6.0, 5.8, 7.2], [6.2, 6.5], [6.8, 7.0, 8.1], [5.4]];
  const RUN = {}; runWeeks.forEach((ks, w) => ks.forEach((km, j) => { const d = add(W8[w], [0, 2, 5][j]); if (d <= TODAY) RUN[d] = { km, min: Math.round(km * 6.1) }; }));
  const SETS = []; [[3200, 55], [4100, 57.5], [3900, 57.5], null, [4500, 60], [4800, 60], [5200, 62.5], null].forEach((v, w) => { if (v) [1, 4].forEach(o => SETS.push(add(W8[w], o))); });
  const STEPS = {}; [11200, 8400, 10350, null, 12800, 6100, 4200].forEach((v, i) => { if (v != null) STEPS[L7[i]] = v; });
  range(add(TODAY, -34), 28).forEach((d, i) => { STEPS[d] = [9800, 10400, 7200, 11000, 12500, 8800, 10100][i % 7]; });
  const STRETCH = ['2026-11-18', '2026-11-19', '2026-11-21', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-30', '2026-12-01', '2026-12-03', '2026-12-04', '2026-12-08', '2026-12-10', '2026-12-13', '2026-12-14', '2026-12-15'];
  const tracks = [
    T('meal', '식사', { shape: 'meal', cadence: 'log', fields: { goal: { kcal: 1850, carb_g: 230, protein_g: 90, fat_g: 60 } }, sort: 0 }),
    T('drink', '음주', { shape: 'drink', cadence: 'log', sort: 1 }),
    T('run', '달리기', { shape: 'distance', cadence: 'weekly_n', per_week: 3, sort: 2 }),
    T('gym', '근력 운동', { shape: 'sets', cadence: 'weekly_n', per_week: 2, sort: 3 }),
    T('walk', '걷기', { fields: { number_unit: '보', goal: { num: 10000 } }, sort: 4 }),
    T('read', '독서', { sort: 5 }),
  ];
  const entries = [], checks = [];
  let n = 0;
  for (const [d, v] of Object.entries(MEAL)) { entries.push(E(`m${++n}`, 'meal', d, 'meal', { slot: 'lunch', items: [{ name: '가상 식사', amount: '1인분', kcal: v[0], carb_g: v[1], protein_g: v[2], fat_g: v[3] }] })); checks.push({ track_id: 'meal', day: d }); }
  for (const [d, lv] of Object.entries(DRINK)) checks.push({ track_id: 'drink', day: d, num: lv });
  for (const [d, r] of Object.entries(RUN)) { entries.push(E(`r${++n}`, 'run', d, 'distance', { sport: 'run', meters: Math.round(r.km * 1000), seconds: r.min * 60 })); checks.push({ track_id: 'run', day: d }); }
  for (const d of SETS) checks.push({ track_id: 'gym', day: d });
  for (const [d, v] of Object.entries(STEPS)) checks.push({ track_id: 'walk', day: d, num: v });
  for (const d of STRETCH) checks.push({ track_id: 'read', day: d });
  return { tracks, entries, checks };
}

// 시계를 12월로 옮긴 시험: home-entry의 가짜 세션(10월 만료)이 시작하자마자 새로 고쳐지며 'kptu:session-changed'로 열린 판을 닫는다.
// 같은 가짜 사용자 그대로 만료만 먼 날로 두는 토큰 답(나중에 등록한 route가 먼저 받는다). beforeLoad 안에서 부른다.
export async function farSession(page) {
  await page.route('https://xmlkxfjeagycwttklxjw.supabase.co/auth/v1/token**', route => route.fulfill({ status: 200, contentType: 'application/json',
    body: JSON.stringify({ access_token: 'home-access', refresh_token: 'home-refresh', expires_at: 4102444800, user: { id: 'home-test', email: 'home@example.org' } }) }));
}
