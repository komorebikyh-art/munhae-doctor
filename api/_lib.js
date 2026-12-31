// 서버 전용 공통 함수. 파일 이름이 _로 시작하면 Vercel이 주소로 노출하지 않는다.
import Anthropic from "@anthropic-ai/sdk";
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

// AI 호출 실패를 원인별 안내로 바꾼다. AI 오류가 아니면 null.
// 원문은 서버 로그에만 남기고, 화면에는 분류한 문구와 코드만 보낸다.
export function aiFail(e, tag, { student = false } = {}) {
  if (!(e instanceof Anthropic.APIError)) return null;
  const type = e.type || e.error?.error?.type || "", msg = String(e.message || ""), s = e.status;
  const spend = e.error?.error?.details?.error_code === "enforced_spend_limit_reached";
  console.error(`[${tag}] ai`, s || e.name, type, e.requestID || "", msg.replace(/sk-ant-\S+/g, "(key)").slice(0, 300));
  const out = (status, code, teacher, kid = "지금은 AI를 쓸 수 없어요. 선생님께 알려 주세요.") =>
    ({ status, body: { error: `${student ? kid : teacher} (${code})`, code } });
  if (s === 402 || type === "billing_error" || /credit balance/i.test(msg)) return out(503, "AI-CREDIT", "AI 사용 크레딧이나 결제에 문제가 있어요. Claude Console의 결제 화면을 확인해 주세요.");
  if (spend || /usage limits?/i.test(msg)) return out(503, "AI-LIMIT", "AI 사용 한도에 닿았어요. Claude Console에서 한도를 확인해 주세요.");
  if (s === 429 || type === "rate_limit_error") return out(429, "AI-BUSY", "AI 사용이 잠시 많아요. 1~2분 뒤 다시 눌러 주세요.", "AI 사용이 잠시 많아요. 조금 뒤 다시 눌러 주세요.");
  if (s === 401 || s === 403) return out(500, "AI-KEY", "서버의 AI 키 설정을 확인해 주세요.");
  if (s >= 400 && s < 500) return out(502, `AI-${s}`, "AI가 요청을 받아들이지 않았어요. 다시 눌러도 같으면 이 코드를 알려 주세요.");
  return out(502, `AI-${s || (type === "overloaded_error" ? 529 : "NET")}`, "AI 서버가 잠시 불안정해요. 1~2분 뒤 다시 눌러 주세요.", "AI 서버가 잠시 불안정해요. 조금 뒤 다시 눌러 주세요.");
}
