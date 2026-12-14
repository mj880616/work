// TGSEND PR1 가능성 시험: 라이브러리마다 같은 단계(가져오기 → 만들기 → 연결·열쇠 만들기 → 요청 한 번 → 닫기)를 잰다.
// 가져오기는 부르는 쪽이 넘긴다(그냥 Deno는 동적 import, Edge 런타임은 정적 import로 넘김).
import { Probe, timeout } from './measure.ts';

// 일부러 틀린 앱 번호. 서버가 API_ID_INVALID로 답하면 왕복이 된 것이다(로그인 없음).
const FAKE_API_ID = 1;
const FAKE_API_HASH = '0'.repeat(32);

// deno-lint-ignore no-explicit-any
type Mod = any;

export async function probeGramjs(load: () => Promise<Mod>, transport: 'tcp' | 'wss') {
  const probe = new Probe('gramjs(npm:telegram)', transport);
  const loaded = await probe.stage('import', load);
  if (!loaded.ok) return probe.result(null);
  const mod = loaded.value;
  const version = typeof mod.version === 'string' ? mod.version : null;
  // deno-lint-ignore no-explicit-any
  let client: any = null;
  const made = await probe.stage('create', async () => {
    const StringSession = mod.sessions?.StringSession ?? (await import('npm:telegram@2/sessions/index.js')).StringSession;
    client = new mod.TelegramClient(new StringSession(''), FAKE_API_ID, FAKE_API_HASH, {
      connectionRetries: 1, // 0이면 GramJS가 연결을 한 번도 시도하지 않는다(2차 시험에서 확인)
      autoReconnect: false,
      useWSS: transport === 'wss',
      timeout: 10,
      deviceModel: 'probe',
      systemVersion: 'probe',
      appVersion: '1.0', // '0'은 서버가 CONNECTION_APP_VERSION_EMPTY로 거절(3차 시험)
    });
    // 실패 까닭이 Edge 런타임 기록에 남도록 오류만 남긴다(비밀값·번호가 없는 시험이라 괜찮음).
    try { client.setLogLevel('error'); } catch { /* 옛 판 */ }
  });
  if (made.ok) {
    // GramJS connect()는 실패해도 던지지 않고 그냥 돌아온다 — connected 값으로 확인한다.
    const connected = await probe.stage('connect', async () => {
      await timeout(client.connect(), 25_000, 'connect');
      if (!client.connected) throw new Error('NOT_CONNECTED (connect()가 연결 없이 돌아옴)');
    });
    if (connected.ok) await probe.stage('rpc', () => timeout(client.invoke(new mod.Api.help.GetNearestDc()), 15_000, 'rpc'));
    await probe.stage('close', () => timeout(client.destroy(), 5_000, 'close'));
  }
  return probe.result(version);
}

export async function probeMtcute(load: () => Promise<Mod>, loadCore: () => Promise<Mod>, flavor: 'deno' | 'web') {
  // deno 판은 TCP(Deno.connect), web 판은 웹소켓. web 판 기본 저장소(IndexedDB) 대신 메모리 저장소를 준다.
  const probe = new Probe(`mtcute(jsr:@mtcute/${flavor})`, flavor === 'deno' ? 'tcp' : 'wss');
  const loaded = await probe.stage('import', async () => ({ mod: await load(), core: await loadCore() }));
  if (!loaded.ok) return probe.result(null);
  const { mod, core } = loaded.value as { mod: Mod; core: Mod };
  // deno-lint-ignore no-explicit-any
  let tg: any = null;
  const made = await probe.stage('create', async () => {
    const MemoryStorage = mod.MemoryStorage ?? core.MemoryStorage;
    tg = new mod.TelegramClient({ apiId: FAKE_API_ID, apiHash: FAKE_API_HASH, storage: new MemoryStorage(), logLevel: 0 });
    try { if (tg.log) tg.log.level = 0; } catch { /* 판마다 다름 */ }
  });
  if (made.ok) {
    const connected = await probe.stage('connect', () => timeout(tg.connect(), 25_000, 'connect'));
    if (connected.ok) await probe.stage('rpc', () => timeout(tg.call({ _: 'help.getNearestDc' }), 15_000, 'rpc'));
    await probe.stage('close', () => timeout(Promise.resolve(tg.destroy ? tg.destroy() : tg.close?.()), 5_000, 'close'));
  }
  return probe.result(typeof mod.version === 'string' ? mod.version : null);
}
