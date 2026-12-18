// TRASH-자료실자료 ④: 30일 자동 비우기가 쓰는 '자료 하나 영구 삭제'. 공용 _shared/document-purge.ts에 서버 키 DB 읽기·쓰기와 그 작업공간의 Drive 토큰을 넣어 준다.
// Drive 토큰은 작업공간마다 한 번만 받는다(이 실행 안에서만). 토큰을 못 받은 실패는 driveAuth로 표시해 그 작업공간의 나머지를 다음 날로 미룬다.
// 자료 제목·파일 이름·Google 응답 원문은 로그에 쓰지 않는다.
import { type PurgeInput, purgeDocument } from "../_shared/document-purge.ts";
import { workspaceDriveToken } from "../_shared/workspace-drive-token.ts";
import { readBoundedJson } from "../_shared/bounded-json.mjs";

type Opts = { method?: string; body?: unknown; prefer?: string; range?: [number, number] };

export function createDocumentPurger(env: { url: string; key: string; fetch: typeof fetch }) {
  // 노트 첨부 검사(range)는 큰 응답이 올 수 있어 크기를 묶어 읽는다(document-actions db와 같은 규칙).
  const db = async (path: string, opts: Opts = {}) => {
    const headers: Record<string, string> = { apikey: env.key, Authorization: `Bearer ${env.key}`, "Content-Type": "application/json" };
    if (opts.prefer) headers.Prefer = opts.prefer;
    if (opts.range) { headers.Range = opts.range.join("-"); headers["Range-Unit"] = "items"; }
    const r = await env.fetch(`${env.url}/rest/v1/${path}`, { method: opts.method || "GET", headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) });
    if (!r.ok) { await r.body?.cancel().catch(() => {}); throw new Error(`DB 요청 실패 ${r.status}`); }
    if (opts.range) return { rows: await readBoundedJson(r), contentRange: r.headers.get("Content-Range") };
    const text = await r.text();
    return text ? JSON.parse(text) : null;
  };
  const tokens = new Map<string, Promise<string>>();
  return async (input: PurgeInput) => {
    let authFailed = false;
    const driveToken = async () => {
      let t = tokens.get(input.workspaceId);
      if (!t) {
        t = workspaceDriveToken({ rest: (path: string) => db(path) }, input.workspaceId, { fetch: env.fetch, log: (code) => console.error("drive-summary document purge token", { code }) });
        tokens.set(input.workspaceId, t);
        t.catch(() => { if (tokens.get(input.workspaceId) === t) tokens.delete(input.workspaceId); }); // 실패는 다음 실행에서 다시 받는다
      }
      try { return await t; } catch (e) { authFailed = true; throw e; }
    };
    try {
      return await purgeDocument(input, { db, driveToken, fetch: env.fetch });
    } catch (e) {
      throw Object.assign(e instanceof Error ? e : new Error("purge failed"), authFailed ? { driveAuth: true } : {});
    }
  };
}
