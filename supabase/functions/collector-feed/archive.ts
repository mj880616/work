// collector-feed ?action=archive — TG-수집함찾기 ③(설계 docs/design/telegram-archive-search.md 3-3절, 사용자 결정 2026-12-01 T1·T2).
// 앱 스크립트(docs/ops/collector-feed.gs tgArchive_*)가 수집 폴더의 텔레그램 메시지 글·첨부 이름을 '찾기용 사본'으로 보낸다.
// - AI를 부르지 않는다. 글·이름은 바깥(단체방)에서 온 글이라 값으로만 저장하고, 응답·로그에는 건수와 단계 코드만 넣는다.
// - 저장: app_tg_archive_messages(migration 20261201153000_tg_archive의 service_role 칸 단위 insert + 중복 확인 칸 읽기만).
//   같은 메시지(작업공간·방 번호·메시지 번호)는 DB가 한 번만 받는다(on conflict do nothing). 수정된 메시지는 처음 것 유지.
//   문서 첨부(md5 있음)는 app_tg_archive_files에 md5 한 줄(대표 Drive id, 글자는 다음 단계 ⑤가 채움).
// - 작업공간은 서버 허용 표의 telegram 기능(app_operator_feature_workspace)으로 서버가 정한다. 몸통에 작업공간 칸이 있으면 400.
// - 가족 방(잊지 말기 줄이 있는 방 번호)은 받지 않는다(400 FAMILY_ROOM, ?action=telegram과 같은 둘째 장치).

export const ARCHIVE_MAX_MESSAGES = 300;
export const ARCHIVE_MAX_BYTES = 200 * 1024;
// 하루 요청 상한(인스턴스 메모리, telegram_senders·scrap과 같은 방식). 비밀값이 새도 하루에 넣을 수 있는 양을 묶는다.
export const ARCHIVE_DAILY_REQUESTS = 2000;
export const ARCHIVE_TEXT_CHARS = 4000;
export const ARCHIVE_LABEL_CHARS = 80;
export const ARCHIVE_FILE_NAME_CHARS = 200;
// 미래 시각 여유(수집기·앱 스크립트 시계 차이).
export const ARCHIVE_FUTURE_MS = 10 * 60 * 1000;
export const ARCHIVE_TABLE = "app_tg_archive_messages";
export const ARCHIVE_FILES_TABLE = "app_tg_archive_files";
export const FILE_KINDS = ["photo", "doc", "video", "audio", "other"] as const;

const ROOM_KEY = /^[A-Za-z0-9_.:-]{1,100}$/;
const MESSAGE_ID = /^[1-9][0-9]{0,17}$/;
const SENDER_KEY = /^[0-9a-f]{16,32}$/;
const DRIVE_ID = /^[A-Za-z0-9_-]{10,200}$/;
const MD5 = /^[0-9a-f]{32}$/;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(Z|[+-]\d{2}:\d{2})$/;
const MESSAGE_KEYS = ["id", "at", "sender_key", "text", "reply_to", "forwarded", "grouped_id", "file_name", "file_kind", "drive_file_id", "md5"];

export class ArchiveFail extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

export type ArchiveRow = {
  message_id: number; sent_at: string; day: string; sender_key: string | null; body: string | null; reply_to: number | null; forwarded: boolean;
  grouped_id: number | null; file_name: string | null; file_kind: string | null; drive_file_id: string | null; md5: string | null;
};
export type ArchiveInput = { room_key: string; room_label: string; rows: ArchiveRow[]; dropped: number };

const KST_MS = 9 * 3600 * 1000;
const kstDay = (ms: number) => new Date(ms + KST_MS).toISOString().slice(0, 10);
const exact = (o: Record<string, unknown>, allowed: string[]) => Object.keys(o).every((k) => allowed.includes(k));
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

// 글: NFC, 줄 끝 CRLF·CR → LF, 탭·줄바꿈 밖 제어 문자와 보이지 않는 글자(폭 없는 글자·방향 표시·BOM)는 빈칸, 앞뒤 빈칸 제거, 글자 수 상한.
// DB 검사(제어 문자 거절)보다 먼저 서버가 정리한다 — 한 글자 때문에 묶음 전체가 거절되지 않게.
export function cleanText(value: unknown, max: number, oneLine = false): string | null {
  if (typeof value !== "string") return null;
  let s = value.normalize("NFC").replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f​-‏‪-‮⁠-⁤⁦-⁩﻿]/g, " ");
  if (oneLine) s = s.replace(/[\t\n\u2028\u2029]+/g, " ").replace(/\s+/g, " ");
  s = s.trim();
  if (!s) return null;
  const chars = Array.from(s);
  return chars.length > max ? chars.slice(0, max).join("").trimEnd() : s;
}

const posInt = (v: unknown): number | null => {
  const s = typeof v === "number" && Number.isSafeInteger(v) ? String(v) : typeof v === "string" ? v : "";
  if (!MESSAGE_ID.test(s)) return null;
  const n = Number(s);
  return Number.isSafeInteger(n) ? n : null;
};

/**
 * 몸통 검사. 몸통 모양(칸·개수·방 번호·방 이름)이 틀리면 400. 메시지 하나가 틀리면 400(앱 스크립트가 같은 규칙으로 만들므로 틀리면 고장).
 * 글도 첨부 이름도 없는 메시지(시스템 메시지 등)만은 400 대신 버리고 센다(dropped).
 */
export function parseArchiveBody(b: Record<string, unknown>, nowMs: number): ArchiveInput {
  if (!exact(b, ["room_key", "room_label", "messages"]) || !("room_key" in b) || !("room_label" in b) || !("messages" in b)) throw new ArchiveFail(400, "INVALID_BODY");
  if (typeof b.room_key !== "string" || !ROOM_KEY.test(b.room_key)) throw new ArchiveFail(400, "INVALID_BODY");
  const label = cleanText(b.room_label, ARCHIVE_LABEL_CHARS, true);
  if (!label) throw new ArchiveFail(400, "INVALID_BODY");
  if (!Array.isArray(b.messages) || b.messages.length < 1 || b.messages.length > ARCHIVE_MAX_MESSAGES) throw new ArchiveFail(400, "INVALID_BODY");
  const rows: ArchiveRow[] = [];
  const seen = new Set<number>();
  let dropped = 0;
  for (const m of b.messages as unknown[]) {
    if (!isObj(m) || !exact(m, MESSAGE_KEYS)) throw new ArchiveFail(400, "INVALID_BODY");
    const id = posInt(m.id);
    if (id === null) throw new ArchiveFail(400, "INVALID_BODY");
    if (typeof m.at !== "string" || !ISO.test(m.at)) throw new ArchiveFail(400, "INVALID_BODY");
    const at = Date.parse(m.at);
    if (!Number.isFinite(at) || at > nowMs + ARCHIVE_FUTURE_MS || at < Date.parse("2013-08-01T00:00:00Z")) throw new ArchiveFail(400, "INVALID_BODY");
    if (m.sender_key !== undefined && m.sender_key !== null && (typeof m.sender_key !== "string" || !SENDER_KEY.test(m.sender_key))) throw new ArchiveFail(400, "INVALID_BODY");
    if (m.text !== undefined && m.text !== null && typeof m.text !== "string") throw new ArchiveFail(400, "INVALID_BODY");
    if (m.forwarded !== undefined && typeof m.forwarded !== "boolean") throw new ArchiveFail(400, "INVALID_BODY");
    const reply = m.reply_to === undefined || m.reply_to === null ? null : posInt(m.reply_to);
    if (m.reply_to !== undefined && m.reply_to !== null && reply === null) throw new ArchiveFail(400, "INVALID_BODY");
    let grouped: number | null = null;
    if (m.grouped_id !== undefined && m.grouped_id !== null) {
      const g = typeof m.grouped_id === "number" ? String(m.grouped_id) : m.grouped_id;
      if (typeof g !== "string" || !/^-?[1-9][0-9]{0,17}$/.test(g) || !Number.isSafeInteger(Number(g))) throw new ArchiveFail(400, "INVALID_BODY");
      grouped = Number(g);
    }
    const hasFile = m.file_name !== undefined && m.file_name !== null;
    if (hasFile && typeof m.file_name !== "string") throw new ArchiveFail(400, "INVALID_BODY");
    const fileName = hasFile ? cleanText(m.file_name, ARCHIVE_FILE_NAME_CHARS, true) : null;
    const kind = m.file_kind === undefined || m.file_kind === null ? null : m.file_kind;
    if (kind !== null && (typeof kind !== "string" || !(FILE_KINDS as readonly string[]).includes(kind))) throw new ArchiveFail(400, "INVALID_BODY");
    if ((kind === null) !== !hasFile) throw new ArchiveFail(400, "INVALID_BODY");
    const drive = m.drive_file_id === undefined || m.drive_file_id === null ? null : m.drive_file_id;
    if (drive !== null && (typeof drive !== "string" || !DRIVE_ID.test(drive))) throw new ArchiveFail(400, "INVALID_BODY");
    const md5 = m.md5 === undefined || m.md5 === null ? null : m.md5;
    if (md5 !== null && (typeof md5 !== "string" || !MD5.test(md5) || kind !== "doc" || drive === null)) throw new ArchiveFail(400, "INVALID_BODY");
    const text = cleanText(m.text, ARCHIVE_TEXT_CHARS);
    if (seen.has(id)) continue;   // 같은 묶음 안 겹침은 한 번만
    seen.add(id);
    if (!text && !fileName) { dropped++; continue; }
    rows.push({
      message_id: id, sent_at: new Date(at).toISOString(), day: kstDay(at), sender_key: (m.sender_key as string | null | undefined) ?? null, body: text,
      reply_to: reply, forwarded: m.forwarded === true, grouped_id: grouped, file_name: fileName, file_kind: fileName ? kind : null,
      drive_file_id: drive, md5: fileName ? md5 : null,
    });
  }
  return { room_key: b.room_key, room_label: label, rows, dropped };
}

export type ArchiveDb = {
  // 여러 줄 넣기(겹침은 건너뜀). 새로 들어간 줄 수를 돌려준다.
  insertIgnore: (table: string, conflict: string, rows: Record<string, unknown>[], returning: string | null) => Promise<number>;
};

/** 저장. 새로 들어간 메시지 수·이미 있던 수·버린 수·문서 수만 돌려준다(글·이름 없음). */
export async function runArchive(db: ArchiveDb, ws: string, input: ArchiveInput) {
  let added = 0, docs = 0;
  if (input.rows.length) {
    const rows = input.rows.map((r) => ({ workspace_id: ws, room_key: input.room_key, room_label: input.room_label, ...r }));
    added = await db.insertIgnore(ARCHIVE_TABLE, "workspace_id,room_key,message_id", rows, "message_id");
    const byMd5 = new Map<string, string>();
    for (const r of input.rows) if (r.md5 && r.drive_file_id && !byMd5.has(r.md5)) byMd5.set(r.md5, r.drive_file_id);
    if (byMd5.size) {
      await db.insertIgnore(ARCHIVE_FILES_TABLE, "workspace_id,md5",
        [...byMd5].map(([md5, drive]) => ({ workspace_id: ws, md5, drive_file_id: drive })), null);
      docs = byMd5.size;
    }
  }
  return { ok: true, received: input.rows.length + input.dropped, added, existing: input.rows.length - added, dropped: input.dropped, docs };
}
