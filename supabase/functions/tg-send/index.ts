// TGSEND PR3 텔레그램 보내기 입구(설계 docs/design/tg-send.md 8절). 첫 배포 전: first_deploy=true, verify_jwt=false
// (Claude 위임 열쇠 길은 함수가 OAuth userinfo로, 화면 길은 Auth /user + 위임 열쇠 401로 직접 확인한다 — handler.ts 맨 위).
// 비밀값: TG_API_ID·TG_API_HASH(텔레그램 앱 번호, 사용자가 대시보드에 직접), TG_SEND_SESSION_KEY(세션 잠금 열쇠 32바이트).
// 셋 중 하나라도 없으면 찾기·보내기·연결은 TG_NOT_READY로 닫힌다(상태 보기만 됨).
import { createTgSendHandler } from "./handler.ts";
import { connectGramjs } from "./telegram.ts";
import { FCM_SECRET_NAME } from "../_shared/fcm-send.ts";
import { withWebCors } from "../_shared/web-cors.ts";

const runtime = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;

Deno.serve(withWebCors(createTgSendHandler({
  env: {
    supabaseUrl: Deno.env.get("SUPABASE_URL") || "",
    anonKey: Deno.env.get("SUPABASE_ANON_KEY") || "",
    serviceKey: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "",
    apiId: Deno.env.get("TG_API_ID") || "",
    apiHash: Deno.env.get("TG_API_HASH") || "",
    sessionKey: Deno.env.get("TG_SEND_SESSION_KEY") || "",
    fcm: Deno.env.get(FCM_SECRET_NAME) || "", // 폰 알림(phone-push와 같은 비밀값)
  },
  connect: connectGramjs,
  waitUntil: (p) => {
    if (runtime?.waitUntil) runtime.waitUntil(p);
  },
})));
