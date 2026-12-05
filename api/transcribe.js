// 선생님이 올린 스캔 PDF·사진(페이지 이미지)을 글로 옮긴다. 브라우저가 페이지를 JPEG로 바꿔 몇 장씩 보낸다.
import Anthropic from "@anthropic-ai/sdk";
import { requireTeacher, denied, send, readJson, env } from "./_lib.js";

export const config = { maxDuration: 300 };

const SYSTEM = `당신은 한국어 책·신문 스캔본의 글자를 그대로 옮겨 적는 사람입니다.
규칙:
- 이미지에 보이는 본문 글자를 빠짐없이, 고치거나 요약하지 말고 그대로 적으세요.
- 문단은 빈 줄 하나로 나누고, 한 문단 안에서 줄 끝에 끊긴 줄바꿈은 이어 붙이세요.
- 쪽 번호, 머리말·꼬리말, 책 제목 반복 같은 페이지 장식은 빼세요. 본문 제목과 소제목은 남기세요.
- 사진·그림 설명글은 [그림: …]처럼 한 줄로 남기세요.
- 잘 안 보이는 글자는 추측하지 말고 [?]로 표시하세요.
- 옮긴 글만 출력하세요. 설명이나 인사는 쓰지 마세요.`;

export default async function handler(req, res) {
  if (req.method !== "POST") return send(res, 405, { error: "POST만 받아요." });
  if (!(await requireTeacher(req))) return send(res, 401, denied(req));
  const { images = [] } = await readJson(req);
  if (!Array.isArray(images) || !images.length) return send(res, 400, { error: "이미지가 없어요." });
  if (images.length > 4) return send(res, 400, { error: "한 번에 4쪽까지만 보낼 수 있어요." });
  if (!images.every((d) => typeof d === "string" && /^[A-Za-z0-9+/=]+$/.test(d))) return send(res, 400, { error: "이미지 형식이 이상해요." });

  const key = env("ANTHROPIC_API_KEY");
  if (!/^sk-ant-[\x21-\x7e]+$/.test(key)) return send(res, 500, { error: "서버의 AI 키가 잘리거나 가려진 형태로 저장돼 있어요. 키 전체를 다시 넣어 주세요." });
  const client = new Anthropic({ apiKey: key });
  const content = [];
  images.forEach((data, i) => {
    content.push({ type: "text", text: `${i + 1}쪽` });
    content.push({ type: "image", source: { type: "base64", media_type: "image/jpeg", data } });
  });
  content.push({ type: "text", text: "위 쪽들의 본문을 순서대로 옮겨 적어 주세요." });
  try {
    const msg = await client.beta.messages
      .stream({
        model: "claude-opus-5-5",
        max_tokens: 16000,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        output_config: { effort: "low" },
        system: SYSTEM,
        messages: [{ role: "user", content }],
      })
      .finalMessage();
    if (msg.stop_reason === "refusal") return send(res, 422, { error: "이 이미지는 글로 옮기지 못했어요." });
    const text = msg.content.filter((b) => b.type === "text").map((b) => b.text).join("").trim();
    return send(res, 200, { text, cut: msg.stop_reason === "max_tokens" });
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) return send(res, 429, { error: "AI 사용이 잠시 많아요. 1~2분 뒤 다시 해 주세요." });
    if (e instanceof Anthropic.AuthenticationError) return send(res, 500, { error: "서버의 AI 키 설정을 확인해 주세요." });
    if (e instanceof Anthropic.APIError) return send(res, 502, { error: "AI 서버 오류예요. 다시 해 주세요." });
    console.error(e);
    return send(res, 500, { error: "알 수 없는 오류예요." });
  }
}
