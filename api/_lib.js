// 서버 전용 공통 함수. 파일 이름이 _로 시작하면 Vercel이 주소로 노출하지 않는다.
import { createClient } from "@supabase/supabase-js";

export const admin = () =>
  createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

// 요청의 로그인 토큰을 확인하고 선생님인지 본다. 아니면 null.
// 실패 이유는 req.authWhy에 남기고 서버 로그에도 적는다(비밀값은 적지 않음).
export async function requireTeacher(req) {
  const why = (w) => { req.authWhy = w; console.error("[auth]", w); return null; };
  const token = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  if (!token) return why("no-token");
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) return why("server-env-missing");
  const sb = admin();
  const { data, error } = await sb.auth.getUser(token);
  if (error || !data?.user) return why("getUser: " + (error?.message || "no user"));
  const { data: prof, error: pErr } = await sb.from("profiles").select("role").eq("id", data.user.id).single();
  if (pErr) return why("profile: " + pErr.message);
  return prof?.role === "teacher" ? data.user : why("not-teacher");
}

export const denied = (req) => ({ error: "선생님 로그인이 필요해요.", why: req.authWhy || "" });

export const send = (res, status, body) => res.status(status).json(body);

export async function readJson(req) {
  if (req.body && typeof req.body === "object") return req.body;
  let raw = "";
  for await (const chunk of req) raw += chunk;
  return raw ? JSON.parse(raw) : {};
}
