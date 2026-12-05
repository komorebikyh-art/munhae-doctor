// 학생 계정 만들기·비밀번호 바꾸기·삭제 (선생님만).
// 학생은 이메일이 없으므로 "아이디@학생도메인" 형태의 내부용 이메일로 계정을 만든다. 메일은 보내지 않는다.
import { admin, requireTeacher, denied, send, readJson, env, safe } from "./_lib.js";

const DOMAIN = env("STUDENT_EMAIL_DOMAIN") || "students.example.com";
const okId = (s) => /^[a-z0-9][a-z0-9._-]{1,29}$/.test(s);
import { okPin, pinToPassword } from "../src/pin.js";
const okPw = (s) => /^\d{4}$/.test(s);

export default async function handler(req, res) {
  if (!(await requireTeacher(req))) return send(res, 401, denied(req));
  const sb = admin();
  const body = req.method === "GET" ? {} : await readJson(req);

  if (req.method === "POST") {
    const name = String(body.name || "").trim();
    const loginId = String(body.loginId || "").trim().toLowerCase();
    const password = String(body.password || "");
    if (!name) return send(res, 400, { error: "이름을 넣어 주세요." });
    if (!okId(loginId)) return send(res, 400, { error: "아이디는 영어 소문자·숫자로 2~30자예요." });
    if (!okPw(password)) return send(res, 400, { error: "비밀번호는 출결번호 숫자 4자리예요." });
    const { data, error } = await sb.auth.admin.createUser({
      email: `${loginId}@${DOMAIN}`, password: pinToPassword(password), email_confirm: true, user_metadata: { name },
    });
    if (error) return send(res, 400, { error: /already/i.test(error.message) ? "이미 있는 아이디예요." : safe(error.message) });
    const { error: e2 } = await sb.from("profiles").insert({ id: data.user.id, role: "student", name, login_id: loginId });
    if (e2) { await sb.auth.admin.deleteUser(data.user.id); return send(res, 500, { error: safe(e2.message) }); }
    return send(res, 200, { id: data.user.id, name, login_id: loginId });
  }

  if (req.method === "PATCH") {
    if (!okPw(String(body.password || ""))) return send(res, 400, { error: "비밀번호는 출결번호 숫자 4자리예요." });
    const { data: p } = await sb.from("profiles").select("role").eq("id", body.id).single();
    if (p?.role !== "student") return send(res, 404, { error: "학생을 찾지 못했어요." });
    const { error } = await sb.auth.admin.updateUserById(body.id, { password: pinToPassword(String(body.password)) });
    return error ? send(res, 400, { error: safe(error.message) }) : send(res, 200, { ok: true });
  }

  if (req.method === "DELETE") {
    const { data: p } = await sb.from("profiles").select("role").eq("id", body.id).single();
    if (p?.role !== "student") return send(res, 404, { error: "학생을 찾지 못했어요." });
    const { error } = await sb.auth.admin.deleteUser(body.id); // profiles·progress는 연쇄 삭제
    return error ? send(res, 400, { error: safe(error.message) }) : send(res, 200, { ok: true });
  }

  return send(res, 405, { error: "지원하지 않는 요청이에요." });
}
