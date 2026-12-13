// TGSEND PR1 가능성 시험(요청 #4380): MTProto 사용자 계정 라이브러리가 Deno·Supabase Edge 런타임에서
// 가져오기·텔레그램 서버 연결·암호 열쇠 만들기(핸드셰이크)·암호화된 요청 한 번까지 도는지 잰다.
// 실제 로그인은 하지 않는다: api_id는 일부러 틀린 값(1)을 쓰고, 서버가 API_ID_INVALID로 답하면
// '연결·열쇠 만들기·암호화 왕복이 모두 됐다'는 뜻이다. 비밀값·전화번호·세션은 쓰지도 만들지도 않는다.

export type Stage = { name: string; ms: number; cpu_ms: number | null; ok: boolean; error?: string };
export type Result = {
  lib: string;
  transport: string;
  version: string | null;
  stages: Stage[];
  server_answered: boolean;
  total_ms: number;
  rss_mb: number | null;
  heap_mb: number | null;
  verdict: string;
};

// 서버가 텔레그램 오류 이름으로 답했다 = 암호화된 요청이 서버까지 가서 답이 돌아왔다.
// GramJS·mtcute는 서버가 돌려준 오류를 'RPCError: 400: 이름' 모양으로 던진다.
const SERVER_ERRORS = /RPCError: \d{3}:|API_ID_INVALID|CONNECTION_APP_VERSION_EMPTY|API_ID_PUBLISHED_FLOOD|AUTH_KEY_UNREGISTERED|CONNECTION_API_ID_INVALID|CONNECTION_LAYER_INVALID|FLOOD_WAIT|PHONE_NUMBER_INVALID/;

let cpuUsage: (() => { user: number; system: number }) | null = null;
// Edge 런타임은 process.cpuUsage를 만들지 않았다(경고만 냄). 거기서는 CPU를 재지 않고 하드 한도(2초)에 걸리는지로 본다.
const inEdge = typeof (globalThis as { EdgeRuntime?: unknown }).EdgeRuntime !== 'undefined';
if (!inEdge) try {
  const proc = await import('node:process');
  if (typeof proc.default?.cpuUsage === 'function') {
    proc.default.cpuUsage();
    cpuUsage = () => proc.default.cpuUsage();
  }
} catch { cpuUsage = null; }

const cpuMs = () => {
  if (!cpuUsage) return null;
  try { const u = cpuUsage(); return (u.user + u.system) / 1000; } catch { return null; }
};

export const short = (e: unknown) => {
  const raw = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
  // 숫자 긴 줄(주소·번호처럼 보이는 것)은 남기지 않는다.
  return raw.replace(/\d{6,}/g, '#').replace(/\s+/g, ' ').slice(0, 180);
};

export const timeout = <T>(p: Promise<T>, ms: number, label: string) =>
  Promise.race([p, new Promise<T>((_, reject) => setTimeout(() => reject(new Error(`TIMEOUT ${label} ${ms}ms`)), ms))]);

export class Probe {
  stages: Stage[] = [];
  started = performance.now();
  constructor(public lib: string, public transport: string) {}

  async stage<T>(name: string, fn: () => Promise<T>): Promise<{ ok: boolean; value?: T; error?: unknown }> {
    const t0 = performance.now();
    const c0 = cpuMs();
    try {
      const value = await fn();
      this.stages.push({ name, ms: Math.round(performance.now() - t0), cpu_ms: diff(c0, cpuMs()), ok: true });
      return { ok: true, value };
    } catch (error) {
      this.stages.push({ name, ms: Math.round(performance.now() - t0), cpu_ms: diff(c0, cpuMs()), ok: false, error: short(error) });
      return { ok: false, error };
    }
  }

  result(version: string | null): Result {
    const answered = this.stages.some(s => s.ok && s.name === 'rpc') || this.stages.some(s => s.error && SERVER_ERRORS.test(s.error));
    let rss: number | null = null;
    let heap: number | null = null;
    try { const m = Deno.memoryUsage(); rss = Math.round(m.rss / 1048576); heap = Math.round(m.heapUsed / 1048576); } catch { /* 런타임이 막으면 비움 */ }
    const failed = this.stages.find(s => !s.ok && !(s.error && SERVER_ERRORS.test(s.error)));
    return {
      lib: this.lib,
      transport: this.transport,
      version,
      stages: this.stages,
      server_answered: answered,
      total_ms: Math.round(performance.now() - this.started),
      rss_mb: rss,
      heap_mb: heap,
      verdict: answered ? '됨(서버 왕복까지)' : failed ? `안 됨(${failed.name})` : '모름',
    };
  }
}

const diff = (a: number | null, b: number | null) => (a === null || b === null ? null : Math.round(b - a));
