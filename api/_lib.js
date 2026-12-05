// 서버 전용 공통 함수. 파일 이름이 _로 시작하면 Vercel이 주소로 노출하지 않는다.
import { createClient } from "@supabase/supabase-js";

export const admin = () =>
  createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

// 요청의 로그인 토큰을 확인하고 선생님인지 본다. 아니면 null.
export async function requireTeacher(req) {
  const token = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const sb = admin();
  const { data, error } = await sb.auth.getUser(token);
  if (error || !data?.user) return null;
  const { data: prof } = await sb.from("profiles").select("role").eq("id", data.user.id).single();
  return prof?.role === "teacher" ? data.user : null;
}

export const send = (res, status, body) => res.status(status).json(body);

export async function readJson(req) {
  if (req.body && typeof req.body === "object") return req.body;
  let raw = "";
  for await (const chunk of req) raw += chunk;
  return raw ? JSON.parse(raw) : {};
}
