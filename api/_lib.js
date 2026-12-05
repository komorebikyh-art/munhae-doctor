// 서버 전용 공통 함수. 파일 이름이 _로 시작하면 Vercel이 주소로 노출하지 않는다.
import { createClient } from "@supabase/supabase-js";

// 환경변수를 붙여 넣을 때 줄바꿈·공백이 섞여 들어가는 일이 많아서 모두 지운다.
export const env = (k) => (process.env[k] || "").replace(/\s+/g, "");

export const admin = () =>
  createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false },
  });

// 요청의 로그인 토큰을 확인하고 선생님인지 본다. 아니면 null.
// 실패 이유는 짧은 분류 코드만 남긴다. 오류 원문에는 키가 섞일 수 있어 절대 내보내지 않는다.
export async function requireTeacher(req) {
  const why = (w) => { req.authWhy = w; console.error("[auth]", w); return null; };
  const token = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  if (!token) return why("no-token");
  if (!env("SUPABASE_URL") || !env("SUPABASE_SERVICE_ROLE_KEY")) return why("server-env-missing");
  const sb = admin();
  const { data, error } = await sb.auth.getUser(token);
  if (error || !data?.user) return why(error?.status === 401 || error?.status === 403 || /session|jwt/i.test(error?.code || error?.message || "") ? "token-invalid" : error ? "server-key-problem" : "no-user");
  const { data: prof, error: pErr } = await sb.from("profiles").select("role").eq("id", data.user.id).single();
  if (pErr) return why("profile-missing");
  return prof?.role === "teacher" ? data.user : why("not-teacher");
}

// 로그인한 아무 사용자(학생 포함). 아니면 null.
export async function requireUser(req) {
  const token = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  if (!token || !env("SUPABASE_URL") || !env("SUPABASE_SERVICE_ROLE_KEY")) return null;
  const { data, error } = await admin().auth.getUser(token);
  return error || !data?.user ? null : data.user;
}

export const denied = (req) => ({ error: "선생님 로그인이 필요해요.", why: req.authWhy || "" });

// Supabase 오류 원문에 키가 섞일 수 있어 그런 경우는 일반 문구로 바꾼다.
export const safe = (m = "") => (/sb_secret|header|bearer|apikey/i.test(m) ? "서버 설정 오류예요." : m);

export const send = (res, status, body) => res.status(status).json(body);

export async function readJson(req) {
  if (req.body && typeof req.body === "object") return req.body;
  let raw = "";
  for await (const chunk of req) raw += chunk;
  return raw ? JSON.parse(raw) : {};
}
