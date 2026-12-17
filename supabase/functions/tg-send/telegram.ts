// TGSEND PR3: GramJS(npm:telegram, 판 고정 — 설계 docs/design/tg-send.md 3.3 가능성 시험에서 고른 판) 얇은 어댑터.
// handler.ts의 TgClient 모양만 맞춘다. 판단(누구에게·언제·몇 명)은 handler.ts와 DB가 한다.
// 기록: 라이브러리 기록은 끈다(세션·번호가 기록에 남지 않게). 텔레그램 '너무 빠름'은 기다리지 않고 바로 오류로 받는다(floodSleepThreshold 0).
import { Api, password as tgPassword, sessions, TelegramClient } from "npm:telegram@2.26.21";
import { Logger } from "npm:telegram@2.26.21/extensions/index.js";
import { LogLevel } from "npm:telegram@2.26.21/extensions/Logger.js";
import bigInt from "npm:big-integer@1.6.52";
import type { TgClient, TgConnect, TgUser } from "./handler.ts";

// deno-lint-ignore no-explicit-any
type Any = any;

function userOf(u: Any): TgUser | null {
  if (!u || u.className !== "User") return null;
  const username = typeof u.username === "string" && u.username
    ? u.username
    : Array.isArray(u.usernames) ? (u.usernames.find((x: Any) => x?.active)?.username ?? null) : null;
  return {
    id: String(u.id),
    accessHash: u.accessHash != null ? String(u.accessHash) : null,
    firstName: u.firstName ?? null,
    lastName: u.lastName ?? null,
    username,
    bot: Boolean(u.bot),
    deleted: Boolean(u.deleted),
    self: Boolean(u.self),
    contact: Boolean(u.contact),
  };
}

const inputUser = (id: string, accessHash: string | null) =>
  new Api.InputUser({ userId: bigInt(id) as Any, accessHash: bigInt(accessHash ?? "0") as Any });
const inputPeer = (u: TgUser) =>
  u.self ? new Api.InputPeerSelf() : new Api.InputPeerUser({ userId: bigInt(u.id) as Any, accessHash: bigInt(u.accessHash ?? "0") as Any });

function sentMessageId(result: Any): number {
  if (!result) return 0;
  if (result.className === "UpdateShortSentMessage") return Number(result.id) || 0;
  const updates: Any[] = Array.isArray(result.updates) ? result.updates : [];
  const byId = updates.find((x) => x?.className === "UpdateMessageID");
  if (byId) return Number(byId.id) || 0;
  const created = updates.find((x) => x?.className === "UpdateNewMessage");
  return Number(created?.message?.id) || 0;
}

// 운영 Edge에서 TCP 연결이 막혀 CONNECT_FAILED(2026-12-17 첫 로그인 시도) → 설계 3절 판정대로 같은 라이브러리 웹소켓(WSS, 443)으로 한 번 더.
const makeClient = (session: string, creds: { apiId: number; apiHash: string }, useWSS: boolean) =>
  new TelegramClient(new sessions.StringSession(session), creds.apiId, creds.apiHash, {
    connectionRetries: 1, // 0이면 연결을 한 번도 시도하지 않는다(가능성 시험 2차)
    autoReconnect: false,
    useWSS,
    timeout: 10,
    floodSleepThreshold: 0,
    deviceModel: "WORK ON+ 서버", // 텔레그램 '기기' 목록에 보이는 이름(사용자가 알아보고 끊을 수 있게)
    systemVersion: "Edge",
    appVersion: "1.0",
    langCode: "ko",
    systemLangCode: "ko",
    baseLogger: new Logger(LogLevel.NONE), // 만들 때 찍는 판 안내까지 끈다
  });

// 연결 실패 원인은 여기서 찍지 않는다(어댑터는 기록하지 않음). 오류 종류·짧은 글을 diag에 담아 던지고,
// 기록은 판단 부분(handler)의 log 한 곳이 글자만 남겨 쓴다(tgConnectDiag).
const why = (e: unknown) => {
  const x = e as Any;
  const kind = String(x?.constructor?.name || typeof e);
  const msg = String(x?.errorMessage || x?.message || x || "");
  return `${kind}:${msg}`;
};

const tryConnect = async (client: TelegramClient, way: string, notes: string[]): Promise<boolean> => {
  try { (client as Any).setLogLevel("none"); } catch { /* 옛 판 */ }
  try { await client.connect(); } catch (e) { notes.push(`${way}=${why(e)}`); }
  if (client.connected) return true;
  if (!notes.some((n) => n.startsWith(`${way}=`))) notes.push(`${way}=not_connected`);
  try { await client.destroy(); } catch { /* 이미 끊김 */ }
  return false;
};

export const connectGramjs: TgConnect = async (session, creds) => {
  const notes: string[] = [];
  let client = makeClient(session, creds, true);
  if (!(await tryConnect(client, "wss", notes))) {
    client = makeClient(session, creds, false);
    if (!(await tryConnect(client, "tcp", notes))) throw { errorMessage: "CONNECT_FAILED", diag: notes.join(";") };
  }
  const api: TgClient = {
    save: () => String((client.session as Any).save() || ""),
    async sendCode(phone) {
      const r: Any = await client.sendCode({ apiId: creds.apiId, apiHash: creds.apiHash }, phone);
      return String(r?.phoneCodeHash || "");
    },
    async signIn(phone, phoneCodeHash, code) {
      const r: Any = await client.invoke(new Api.auth.SignIn({ phoneNumber: phone, phoneCodeHash, phoneCode: code }));
      const me = userOf(r?.user);
      if (!me) throw { errorMessage: "SIGN_UP_REQUIRED" };
      return me;
    },
    async checkPassword(pw) {
      const info: Any = await client.invoke(new Api.account.GetPassword());
      const check: Any = await tgPassword.computeCheck(info, pw);
      const r: Any = await client.invoke(new Api.auth.CheckPassword({ password: check }));
      const me = userOf(r?.user);
      if (!me) throw { errorMessage: "NO_USER" };
      return me;
    },
    async me() {
      const r: Any = await client.invoke(new Api.users.GetUsers({ id: [new Api.InputUserSelf()] }));
      const me = userOf(Array.isArray(r) ? r[0] : null);
      if (!me) throw { errorMessage: "NO_USER" };
      return { ...me, self: true };
    },
    async logOut() {
      await client.invoke(new Api.auth.LogOut());
    },
    async contacts() {
      const r: Any = await client.invoke(new Api.contacts.GetContacts({ hash: bigInt(0) as Any }));
      return (Array.isArray(r?.users) ? r.users : []).map(userOf).filter(Boolean) as TgUser[];
    },
    async search(q, limit) {
      // 개인 찾기 결과(my_results: 내 연락처·대화 상대)만 쓴다. 전체 공개 찾기 결과(results)는 버린다(설계 6절).
      const r: Any = await client.invoke(new Api.contacts.Search({ q, limit }));
      const mine = new Set((Array.isArray(r?.myResults) ? r.myResults : [])
        .filter((p: Any) => p?.className === "PeerUser").map((p: Any) => String(p.userId)));
      return (Array.isArray(r?.users) ? r.users : []).map(userOf).filter((u: TgUser | null) => u && mine.has(u.id)) as TgUser[];
    },
    async lastChats(users) {
      const r: Any = await client.invoke(new Api.messages.GetPeerDialogs({
        peers: users.map((u) => new Api.InputDialogPeer({ peer: inputPeer(u) })),
      }));
      const out: Record<string, number> = {};
      for (const m of Array.isArray(r?.messages) ? r.messages : []) {
        const peer = m?.peerId;
        const id = peer?.className === "PeerUser" ? String(peer.userId) : null;
        const key = id && users.some((u) => u.id === id) ? id : null;
        if (key && Number(m.date) > (out[key] || 0)) out[key] = Number(m.date);
      }
      return out;
    },
    async getUser(id, accessHash) {
      const r: Any = await client.invoke(new Api.users.GetUsers({ id: [inputUser(id, accessHash)] }));
      return userOf(Array.isArray(r) ? r[0] : null);
    },
    async send(user, text, randomId) {
      const r: Any = await client.invoke(new Api.messages.SendMessage({
        peer: inputPeer(user), message: text, randomId: bigInt(randomId.toString()) as Any, noWebpage: true,
      }));
      return sentMessageId(r);
    },
    async close() {
      await client.destroy();
    },
  };
  return api;
};
