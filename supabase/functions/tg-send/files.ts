// TGSEND2-FILE(요청 #4636, 설계 docs/design/tg-send-2.md 5절): 텔레그램 1:1 보내기 첨부의 드라이브 쪽.
// - 파일은 '이 작업공간 주인의 드라이브 연결'로만 읽는다(작업공간 id는 DB가 준 초안의 값). 본인 소유·내 드라이브·휴지통 아님·Google 문서 원본 아님만.
// - 초안 때는 정보(이름·크기·md5·바뀐 시각)만 읽고, 바이트는 확인 뒤 보낼 때 읽는다. 원본은 읽기만 한다(이름·권한·내용을 바꾸는 요청 없음).
// - Claude 대화에 올린 파일(content_base64)은 앱 폴더 아래 '텔레그램 보낼 파일'에 사본으로 두고 같은 길로 다룬다. 사본만 휴지통으로 치운다.
// - 파일 이름·내용·드라이브 응답은 기록(log)에 쓰지 않는다(오류 코드만).
import { createHash } from "node:crypto";
import { createDriveUpload, type UploadAdmin, UploadError } from "../_shared/drive-upload.ts";
import { moveDriveFileToTrash } from "../_shared/drive-trash.ts";
import { TG_SEND_FILES_FOLDER_NAME } from "../_shared/brand-folders.mjs";

// 기술 최대 크기(사용 한도 아님 — 설계 5.2). 한 번에 붙인 파일의 합이다: Edge 작업자 하나의 CPU 한도(2초)는 파일마다가 아니라 한 번의 보내기에 걸린다.
export const TG_FILE_LIMITS = Object.freeze({
  directBytes: 20 * 1024 * 1024,
  files: 10,
  inlineBytes: 8 * 1024 * 1024, // 대화에서 직접 올리는 파일 합(쓰기 묶음 첨부와 같은 상한)
  photoBytes: 10 * 1024 * 1024, // 텔레그램 사진(압축) 한도 — 넘으면 파일로
  captionChars: 1024, // 텔레그램 설명 글 한도 — 넘으면 글을 따로 먼저
  partBytes: 512 * 1024,
  bodyBytes: 12 * 1024 * 1024,
});

export type TgFile = {
  src: "drive" | "temp";
  id: string;
  name: string;
  size: number;
  mime: string;
  md5: string;
  modified: string;
  as: "photo" | "file";
};
export type FileAsk =
  | { drive: string; asFile: boolean }
  | { bytes: Uint8Array<ArrayBuffer>; name: string; mime: string; asFile: boolean };

// 첨부 거절: code는 Claude·화면에 보일 코드, detail은 보낸 기록에 남길 짧은 이름(대문자·밑줄).
export class FileRefusal extends Error {
  code: string;
  constructor(code: string) {
    super(code);
    this.code = code;
  }
}

const DRIVE_ID = /^[A-Za-z0-9_-]{10,255}$/;
const MIME = /^[^/\s]{1,127}\/[^/\s]{1,127}$/;
const CONTROL = /[\u0000-\u001f\u007f]/;
const PHOTO = new Set(["image/jpeg", "image/png"]);

// 입력 모양만 본다(네트워크 없음). 한 줄은 {drive_file_id} 또는 {content_base64, file_name, mime_type}, 둘 다 as_file(참·거짓) 선택.
export function parseFileAsks(value: unknown): FileAsk[] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > TG_FILE_LIMITS.files) return null;
  const out: FileAsk[] = [];
  let inline = 0;
  for (const v of value) {
    if (!v || typeof v !== "object" || Array.isArray(v)) return null;
    const { as_file: asFile = false, ...o } = v as Record<string, unknown>;
    if (typeof asFile !== "boolean") return null;
    const keys = Object.keys(o).sort().join(",");
    if (keys === "drive_file_id") {
      if (typeof o.drive_file_id !== "string" || !DRIVE_ID.test(o.drive_file_id)) return null;
      const id = o.drive_file_id;
      if (out.some((x) => "drive" in x && x.drive === id)) return null;
      out.push({ drive: id, asFile });
    } else if (keys === "content_base64,file_name,mime_type") {
      const name = typeof o.file_name === "string" ? o.file_name.trim() : "";
      const mime = typeof o.mime_type === "string" ? o.mime_type : "";
      if (!name || [...name].length > 255 || CONTROL.test(name) || !MIME.test(mime) || mime.startsWith("application/vnd.google-apps.")) return null;
      if (typeof o.content_base64 !== "string") return null;
      let bytes: Uint8Array<ArrayBuffer>;
      try {
        const bin = atob(o.content_base64);
        bytes = new Uint8Array(new ArrayBuffer(bin.length));
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      } catch {
        return null;
      }
      inline += bytes.length;
      if (!bytes.length) return null;
      if (inline > TG_FILE_LIMITS.inlineBytes) throw new FileRefusal("FILE_TOO_LARGE");
      out.push({ bytes, name, mime, asFile });
    } else return null;
  }
  return out;
}

const driveCode = (e: unknown): FileRefusal => {
  if (e instanceof FileRefusal) return e;
  if (e instanceof UploadError) {
    if (e.status === 424) return new FileRefusal("DRIVE_NOT_CONNECTED");
    if (e.code === "drive_file_not_found") return new FileRefusal("FILE_NOT_FOUND");
    if (e.code === "drive_file_not_owned") return new FileRefusal("NOT_OWNED");
    if (e.code === "drive_file_type" || e.code === "file_metadata_invalid") return new FileRefusal("BAD_FILE");
    if (e.code === "file_too_large") return new FileRefusal("FILE_TOO_LARGE");
  }
  return new FileRefusal("UPSTREAM_UNAVAILABLE");
};

export type TgFiles = {
  prepare(ws: string, asks: FileAsk[], made: string[]): Promise<TgFile[]>;
  open(ws: string): Promise<string>;
  same(file: TgFile, token: string): Promise<boolean>;
  parts(file: TgFile, token: string): AsyncGenerator<Uint8Array<ArrayBuffer>>;
  discard(ws: string, ids: string[], token?: string): Promise<void>;
};

// rest: 서버 키로 'table?query' 읽기(행 배열). DB 확인을 지난 뒤에만 불린다(handler가 순서를 지킨다).
export function createTgFiles(deps: { fetch: typeof fetch; rest: (path: string) => Promise<unknown>; log: (code: string) => void }): TgFiles {
  const request = deps.fetch;
  const drive = createDriveUpload({ rest: deps.rest } as unknown as UploadAdmin, { fetch: request, log: deps.log });
  const open = (ws: string) => drive.driveToken(ws).catch((e) => { throw driveCode(e); });

  // 소유·자리·종류 검사는 첨부 공용(ownedFileInfo) 그대로, 여기서는 '바뀌었는지' 볼 지문(md5·바뀐 시각)만 더 읽는다.
  async function stamp(id: string, token: string): Promise<{ md5: string; modified: string } | null> {
    const r = await request(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?fields=id,md5Checksum,modifiedTime`, {
      headers: { Authorization: `Bearer ${token}` }, redirect: "error",
    }).catch(() => null);
    if (!r || r.status >= 500 || r.status === 429) throw new FileRefusal("UPSTREAM_UNAVAILABLE");
    const f = r.ok ? await r.json().catch(() => null) : null;
    return f && f.id === id && /^[0-9a-f]{32}$/.test(String(f.md5Checksum)) && /^\d{4}-\d{2}-\d{2}T[0-9:.]{8,15}Z$/.test(String(f.modifiedTime))
      ? { md5: f.md5Checksum, modified: f.modifiedTime }
      : null;
  }
  async function info(id: string, src: TgFile["src"], asFile: boolean, token: string): Promise<TgFile> {
    const f = await drive.ownedFileInfo(id, token, TG_FILE_LIMITS.directBytes);
    const s = await stamp(id, token);
    if (!s || CONTROL.test(f.name)) throw new FileRefusal("BAD_FILE");
    const photo = !asFile && PHOTO.has(f.mimeType) && f.size <= TG_FILE_LIMITS.photoBytes;
    return { src, id, name: f.name, size: f.size, mime: f.mimeType, md5: s.md5, modified: s.modified, as: photo ? "photo" : "file" };
  }
  async function tempFolder(ws: string, token: string): Promise<string> {
    const rows = await deps.rest(`app_drive_settings?workspace_id=eq.${encodeURIComponent(ws)}&select=root_folder_id&limit=1`).catch(() => null);
    const root = Array.isArray(rows) ? (rows[0] as { root_folder_id?: unknown } | undefined)?.root_folder_id : null;
    // 앱 폴더를 아직 모르면 새로 만들지 않는다(app-folders.mjs 규칙) — 드라이브에 먼저 올린 파일로 하라고 안내한다.
    if (typeof root !== "string" || !root) throw new FileRefusal("TEMP_FOLDER");
    try {
      return await drive.ensurePrivateChildFolder(root, TG_SEND_FILES_FOLDER_NAME, token);
    } catch (e) {
      throw e instanceof UploadError && e.status === 409 ? new FileRefusal("TEMP_FOLDER") : e;
    }
  }

  return {
    open,
    // 초안: 내 드라이브 파일을 먼저 모두 확인하고(거절이면 아무것도 올리지 않음), 그다음 대화에 올린 파일을 사본으로. 만든 사본 id는 made에 바로 적는다.
    async prepare(ws, asks, made) {
      try {
        const inline = asks.reduce((n, a) => n + ("bytes" in a ? a.bytes.length : 0), 0);
        const token = await open(ws);
        const out: (TgFile | null)[] = [];
        for (const a of asks) out.push("drive" in a ? await info(a.drive, "drive", a.asFile, token) : null);
        if (out.reduce((n, f) => n + (f?.size ?? 0), inline) > TG_FILE_LIMITS.directBytes) throw new FileRefusal("FILE_TOO_LARGE");
        if (inline) {
          const folder = await tempFolder(ws, token);
          for (let i = 0; i < asks.length; i++) {
            const a = asks[i];
            if (!("bytes" in a)) continue;
            const id = await drive.upload(new File([a.bytes], a.name, { type: a.mime }), folder, token);
            made.push(id);
            const f = await info(id, "temp", a.asFile, token);
            if (f.md5 !== createHash("md5").update(a.bytes).digest("hex")) throw new FileRefusal("UPSTREAM_UNAVAILABLE");
            out[i] = f;
          }
        }
        return out as TgFile[];
      } catch (e) {
        throw driveCode(e);
      }
    },
    // 보내는 순간: 확인한 때와 같은 파일인가(소유·자리·이름·크기·종류·md5·바뀐 시각). 지웠거나 남의 것이 됐어도 '다름'.
    async same(file, token) {
      try {
        const now = await info(file.id, file.src, false, token);
        return now.name === file.name && now.size === file.size && now.mime === file.mime && now.md5 === file.md5 && now.modified === file.modified;
      } catch (e) {
        const r = driveCode(e);
        if (r.code === "UPSTREAM_UNAVAILABLE" || r.code === "DRIVE_NOT_CONNECTED") throw r;
        return false;
      }
    },
    // 512 KB 조각으로 흘려 준다(파일을 통째로 메모리에 두지 않음). 끝에서 받은 바이트의 크기·md5가 확인한 값과 다르면 CHANGED_FILE — 올리기가 끝나지 않아 보내지지 않는다.
    async *parts(file, token) {
      const res = await request(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(file.id)}?alt=media`, {
        headers: { Authorization: `Bearer ${token}` }, redirect: "error",
      }).catch(() => null);
      if (!res || !res.ok || !res.body) throw new FileRefusal("UPSTREAM_UNAVAILABLE");
      const md5 = createHash("md5");
      const reader = res.body.getReader();
      let part = new Uint8Array(TG_FILE_LIMITS.partBytes), at = 0, total = 0;
      try {
        while (true) {
          const { done, value } = await reader.read().catch(() => { throw new FileRefusal("UPSTREAM_UNAVAILABLE"); });
          if (done) break;
          total += value.length;
          if (total > file.size) throw new FileRefusal("CHANGED_FILE");
          md5.update(value);
          for (let from = 0; from < value.length;) {
            const n = Math.min(part.length - at, value.length - from);
            part.set(value.subarray(from, from + n), at);
            at += n;
            from += n;
            // 마지막 조각은 지문을 확인한 뒤에 준다.
            if (at === part.length && total - value.length + from < file.size) {
              yield part;
              part = new Uint8Array(TG_FILE_LIMITS.partBytes);
              at = 0;
            }
          }
        }
        if (total !== file.size || md5.digest("hex") !== file.md5) throw new FileRefusal("CHANGED_FILE");
        yield part.slice(0, at);
      } finally {
        await reader.cancel().catch(() => {});
      }
    },
    // 사본 치우기: '텔레그램 보낼 파일' 폴더 바로 안의 내 파일만 휴지통으로(완전 삭제 아님). 실패해도 보내기 결과에는 영향 없음.
    async discard(ws, ids, known) {
      if (!ids.length) return;
      try {
        const token = known ?? await open(ws);
        const folder = await tempFolder(ws, token);
        for (const id of ids) {
          const r = await moveDriveFileToTrash(request, id, folder, token);
          if (r === "retry" || r === "unknown") deps.log("tg_file_discard_failed");
        }
      } catch {
        deps.log("tg_file_discard_failed");
      }
    },
  };
}
