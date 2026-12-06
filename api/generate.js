// 선생님이 붙여 넣은 기사로 복습 학습 세트를 만든다.
import Anthropic from "@anthropic-ai/sdk";
import { requireTeacher, denied, send, readJson, env } from "./_lib.js";
import { gradeOf } from "./_grades.js";
import { MCQ_TYPES, MIX, planText } from "./_types.js";

export const config = { maxDuration: 300 };

const str = { type: "string" };
const three = { type: "array", items: str };
const CARDS = {
  type: "array",
  items: { type: "object", additionalProperties: false, required: ["emoji", "title", "text"], properties: { emoji: str, title: str, text: str } },
};
const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["passage", "title", "vocab", "quiz", "topic", "summary", "important", "learned", "cards"],
  properties: {
    passage: str,
    title: str,
    vocab: {
      type: "array",
      items: {
        type: "object", additionalProperties: false,
        required: ["word", "hanja", "meaning", "example", "wrong"],
        properties: { word: str, hanja: str, meaning: str, example: str, wrong: three },
      },
    },
    quiz: {
      type: "array",
      items: {
        type: "object", additionalProperties: false,
        required: ["type", "q", "answer", "wrong", "whyWrong", "wrongKind", "explain", "para"],
        properties: { type: { type: "string", enum: MCQ_TYPES }, q: str, answer: str, wrong: three, whyWrong: three, wrongKind: { type: "array", items: { type: "string", enum: ["word", "opposite", "notin", "partial"] } }, explain: str, para: str },
      },
    },
    topic: { type: "object", additionalProperties: false, required: ["model", "wrong"], properties: { model: str, wrong: three } },
    summary: { type: "object", additionalProperties: false, required: ["points", "model"], properties: { points: three, model: str } },
    important: { type: "object", additionalProperties: false, required: ["hint", "model"], properties: { hint: str, model: str } },
    learned: { type: "object", additionalProperties: false, required: ["starters"], properties: { starters: three } },
    cards: CARDS,
  },
};
const WORDS_SCHEMA = {
  type: "object", additionalProperties: false, required: ["title", "vocab"],
  properties: {
    title: str,
    vocab: {
      type: "array",
      items: {
        type: "object", additionalProperties: false,
        required: ["word", "hanja", "meaning", "example", "wrong", "hint"],
        properties: { word: str, hanja: str, meaning: str, example: str, wrong: three, hint: str },
      },
    },
  },
};
const MODELS = { type: "object", additionalProperties: false, required: ["pro", "con"], properties: { pro: str, con: str } };
const DEBATE_SCHEMA = {
  type: "object", additionalProperties: false, required: ["title", "motion", "passage", "terms", "proHelp", "conHelp", "models"],
  properties: {
    title: str, motion: str, passage: str,
    terms: { type: "array", items: { type: "object", additionalProperties: false, required: ["word", "meaning"], properties: { word: str, meaning: str } } },
    proHelp: three, conHelp: three, models: MODELS,
  },
};
const MODELS_ONLY = { type: "object", additionalProperties: false, required: ["models"], properties: { models: MODELS } };
const CARDS_ONLY = { type: "object", additionalProperties: false, required: ["cards"], properties: { cards: CARDS } };

const SYSTEM = `당신은 초등학생 문해력 수업(SRSD 기반 COGITO 과정)을 돕는 한국어 교사입니다.
학생들은 수업에서 어린이 신문 기사를 읽고 마인드맵, 주제, 요약, 중요한 점, 배운 점을 손으로 썼고, 집에서 이 학습 세트로 복습합니다.
기사에 없는 사실은 지어내지 말고, 학생 학년에 맞는 쉬운 말과 짧은 문장을 쓰세요.

만들 것:
- title: 기사 내용을 담은 짧은 제목(20자 이내)
- vocab(개수는 아래 학년 기준): 기사에 실제로 나오는 낱말 중 이 학년에게 어렵거나 중요한 것, 한자어 우선. word는 지문에 나온 형태 그대로, hanja는 한자어면 한자(예: 環境) 아니면 빈 문자열, meaning은 아이 눈높이 뜻 풀이 한 문장, example은 기사와 다른 상황의 쉬운 예문, wrong은 그럴듯하지만 틀린 뜻. meaning과 wrong 보기 모두 문장 형식·끝맺음·길이를 똑같이 맞추세요(예: 모두 "~하는 것을 말해요."처럼 같은 존댓말 어미). 정답만 어미나 길이가 달라 눈치로 고를 수 있으면 안 됩니다.
- quiz(개수·유형은 아래 학년 기준): type은 아래 '영역별 문제 수'에서 고른 유형 코드. wrong은 정답과 같은 문장 형식·끝맺음·비슷한 길이의 오답. whyWrong은 wrong과 같은 순서로, 그 보기가 왜 틀렸는지 학생에게 말하듯 한 문장씩(예: "2문단에 따르면 ~라서 맞지 않아요."). explain은 근거 위치를 먼저 짚는 한두 문장 해설("○문단에서 ~라고 했어요. 그래서 ~"). wrongKind는 wrong과 같은 순서로 오답의 종류: word(글에 나온 낱말을 썼지만 내용이 틀림), opposite(글과 반대), notin(글에 없는 내용·배경지식으로만 그럴듯함), partial(일부만 맞음). 한 문제의 오답은 되도록 서로 다른 종류로. para는 정답 근거가 있는 곳(예: "2문단", "1·3문단", 글 전체면 "전체").
  유형 코드 뜻: V1 낱말 뜻 짐작, V2 어휘 활용, V3 관용 표현·한자어, V4 낱말 관계(비슷한 말·반대말·포함 관계 짝), V5 여러 뜻 낱말(글에서 쓰인 뜻), F1 세부 내용, F2 근거 찾기, F3 가리키는 말·이어 주는 말, F4 이 글로 답할 수 있는 질문, S1 중심 내용, S2 순서·분류, S4 관점·두 글 비교(두 사람이나 두 문단의 생각 비교), I1 숨은 까닭, I2 생략·결과 짐작, I3 비유·제목 의미, C1 새 상황 적용, C2 알맞지 않게 말한 친구(친구 3~4명의 말 가운데 글과 어긋나는 말 고르기).
  발문은 유형에 맞게 다양하게: F1 "글의 내용과 맞지 않는 것은?", F2 "~라고 생각한 근거로 알맞은 것은?", F3 "밑줄 친 '이것'이 가리키는 것은?", I1 "~한 까닭으로 알맞은 것은?", I2 "이 뒤에 일어날 일로 알맞은 것은?", C1 "이 글의 내용을 바르게 적용한 것은?", C2 "이 글을 읽고 알맞지 않게 말한 친구는?" 처럼. 정답이 하나로 분명해야 합니다.
- topic: model은 기사 주제 한 문장, wrong은 너무 좁은 주제·너무 넓은 주제·기사와 어긋나는 주제(model과 같은 끝맺음·비슷한 길이)
- summary: points는 요약에 꼭 들어갈 핵심(짧게), model은 모범 요약
- important: hint는 중요한 점을 찾도록 돕는 질문 한 문장, model은 예시 답 1~2문장
- learned: starters는 배운 점을 쓰도록 돕는 문장 시작 2~3개(예: "이 기사를 읽고 새로 알게 된 것은")
- cards: 학생이 문제를 다 푼 뒤 기사 내용을 한눈에 정리해 보는 카드뉴스 4~6장. 기사 흐름 순서대로, 첫 장은 무슨 일이 있었는지, 가운데는 까닭·과정·사람들의 노력, 마지막 장은 "기억할 점"으로 마무리.
  각 장: emoji는 장면을 그림처럼 보여 주는 이모지 1~3개(예: "🦦💧"), title은 12자 이내 굵은 제목, text는 초등학생이 바로 이해하는 1~2문장(60자 이내). 기사에 없는 내용은 넣지 마세요.`;
const NEWS_N = { "1~2": 3, "3~4": 4, "5~6": 5 };
const gradeGuide = (g, adapt, qn) => { const G = gradeOf(g); return `
학년 기준(초등 ${g}학년) — 아래 기준이 위의 개수·형식보다 우선합니다:
- passage: ${adapt ? `기사를 이 학년이 혼자 읽을 수 있게 다시 쓴 지문. 분량·문장: ${G.passage} 사실·숫자·인용은 바꾸지 말고, 기사에 없는 내용은 더하지 마세요. 원문이 목표보다 짧으면 늘리지 말고 낱말·문장만 다듬으세요. 문단 사이는 빈 줄.` : "빈 문자열(\"\")로 두세요. 문제는 원문 기사 그대로를 기준으로 만듭니다."}
- 모든 문제는 ${adapt ? "passage(다시 쓴 지문)" : "원문 기사"}에 실제로 있는 내용과 낱말로 만드세요.
- vocab: ${G.vocab} 각 낱말의 wrong은 ${G.nWrong}개.
- quiz: ${planText(g, qn || NEWS_N[g]).text}
  오답 만들기: ${G.quiz.replace(/^\d+문제:[^.]*\.\s*/, "")} 각 문제의 wrong과 whyWrong은 ${G.nWrong}개.
- topic: ${G.topic} wrong은 ${G.nWrong}개.
- summary: ${G.summary}
- important: ${G.important}
- learned: ${G.learned}
- cards 글도 이 학년 눈높이로.` };
// 교과서·어린이 책 지문(2026-12-06 코모 요청): 같은 구성, '기사' 대신 '글'. 이야기 글이면 인물·사건 중심으로.
const BOOK_SYSTEM = SYSTEM.replace("학생들은 수업에서 어린이 신문 기사를 읽고 마인드맵, 주제, 요약, 중요한 점, 배운 점을 손으로 썼고, 집에서 이 학습 세트로 복습합니다.", "선생님이 교과서나 어린이 책의 한 부분을 지문으로 주었습니다. 학생은 집에서 이 글을 읽고 문해력 문제를 풉니다. 글이 이야기(동화·소설)면 인물의 마음·사건의 까닭·장면의 분위기를, 설명하는 글이면 개념·과정·까닭을, 주장하는 글이면 주장과 근거를 묻는 쪽으로 문제를 고르세요.").replaceAll("기사", "글");
const CARDS_SYSTEM = SYSTEM.split("만들 것:")[0] + `만들 것:
- cards: 학생이 문제를 다 푼 뒤 기사 내용을 한눈에 정리해 보는 카드뉴스 4~6장. 기사 흐름 순서대로, 첫 장은 무슨 일이 있었는지, 가운데는 까닭·과정·사람들의 노력, 마지막 장은 "기억할 점"으로 마무리.
  각 장: emoji는 장면을 그림처럼 보여 주는 이모지 1~3개(예: "🦦💧"), title은 12자 이내 굵은 제목, text는 초등학생이 바로 이해하는 1~2문장(60자 이내). 기사에 없는 내용은 넣지 마세요.`;

const WORDS_SYSTEM = (g) => { const G = gradeOf(g); return `당신은 초등학생 어휘 수업(COGITO 과정 '문해력 고수의 단어')을 돕는 한국어 교사입니다.
선생님이 준 낱말 목록으로 복습 문제를 만듭니다. 학생은 뜻을 고르고, 그 낱말을 넣은 문장을 말로 만들어 봅니다.
대상: 초등 ${g}학년. 이 학년 눈높이의 쉬운 말과 짧은 문장을 쓰세요.

만들 것:
- title: "낱말 복습: 첫 낱말 외 n개"처럼 짧은 제목(20자 이내)
- vocab: 목록의 모든 낱말을 순서대로, 빠짐없이, 더하지 말고.
  - word: 목록에 적힌 그대로(괄호 속 한자는 빼고).
  - hanja: 한자어면 한자(목록에 있으면 그것), 아니면 빈 문자열.
  - meaning: 아이 눈높이 뜻풀이 한 문장. 교재 문장을 흉내 내지 말고 당신의 말로.
  - wrong: 그럴듯하지만 틀린 뜻 ${G.nWrong}개. meaning과 wrong 보기 모두 문장 형식·끝맺음·길이를 똑같이 맞추세요(예: 모두 "~을 말해요."). 정답만 눈에 띄면 안 됩니다.
  - example: 그 낱말을 바르게 쓴 쉬운 예문 한 문장(학생이 말하기 전에 참고).
  - hint: 학생이 문장을 말할 때 떠올릴 상황 한 줄(예: "어제 학교에서 있었던 일로 말해 보세요.").
- 목록에 낱말이 아닌 줄(설명, 번호만 있는 줄)은 무시하세요.`; };

const DEBATE_SYSTEM = (g, hasArticle) => { const G = gradeOf(g); return `당신은 초등학생 토론 수업(COGITO 과정)을 돕는 한국어 교사입니다. 선생님이 준 토론 주제로 집에서 하는 토론 연습 세트를 만듭니다.
대상: 초등 ${g}학년. 쉬운 말, 짧은 문장.
만들 것:
- title: 20자 이내 제목
- motion: 논제. 찬반이 갈리는 한 문장, "~해야 한다." 꼴(예: "초등학생도 휴대전화를 학교에 가져와야 한다.").
- passage: ${hasArticle ? `선생님 지문을 이 학년이 읽기 좋게 다듬은 글. 분량·문장: ${G.passage} 사실은 바꾸지 말고 더하지 마세요.` : `논제를 이해할 배경글. 분량·문장: ${G.passage} 널리 알려진 일반 사실만 쓰고, 숫자·통계·사람 이름은 지어내지 마세요.`} 찬성과 반대 쪽 생각이 모두 공정하게 드러나야 합니다(한쪽 편들지 않기). 문단 사이는 빈 줄.
- terms: 논제를 이해하는 데 필요한 낱말 2~3개와 아이 눈높이 뜻.
- proHelp: 찬성 쪽 학생이 이유를 떠올리게 돕는 질문 2~3개(답을 알려 주지 말고 질문으로).
- conHelp: 반대 쪽 학생을 위한 같은 질문 2~3개.
${MODELS_RULE(g)}`; };
const MODELS_RULE = (g) => `- models: 학생이 토론을 마친 뒤 비교해 보는 모범답안. pro는 찬성 쪽, con은 반대 쪽 발표문. 초등 ${g}학년이 말할 법한 쉬운 말로, 각각 이 순서의 짧은 문단 4개를 빈 줄로 나눠 쓰세요:
  "[주장] …" (논제에 대한 내 입장 한 문장) / "[이유와 근거] 첫째, … 둘째, …" (이유 2개, 각 이유에 배경글이나 널리 알려진 일반 사실로 근거) / "[예상 반론과 반박] 상대편은 …라고 할 수 있어요. 하지만 …" / "[주장 다지기] 그래서 저는 …"
  두 답안의 길이와 정성이 비슷해야 하고(한쪽 편들지 않기), 숫자·통계·사람 이름은 지어내지 마세요.`;
const MODELS_SYSTEM = (g) => `당신은 초등학생 토론 수업(COGITO 과정)을 돕는 한국어 교사입니다. 논제와 배경글을 보고 찬성·반대 모범답안을 씁니다.
${MODELS_RULE(g)}`;

export default async function handler(req, res) {
  if (req.method !== "POST") return send(res, 405, { error: "POST만 받아요." });
  if (!(await requireTeacher(req))) return send(res, 401, denied(req));
  const body = await readJson(req);
  const { article = "", grade = "3~4", only = "", adapt = false, kind = "news" } = body;
  const isWords = kind === "words", isDebate = kind === "debate", isBook = kind === "textbook";
  const cardsOnly = only === "cards", modelsOnly = only === "models";
  if (isWords ? !article.trim() : isDebate ? article.trim().length < 5 : article.trim().length < 80) return send(res, 400, { error: isWords ? "낱말을 한 개 이상 넣어 주세요." : isDebate ? "토론 주제를 적어 주세요." : "기사 본문을 80자 이상 붙여 넣어 주세요." });
  if (article.length > 20000) return send(res, 400, { error: "기사가 너무 길어요. 2만 자 이하로 줄여 주세요." });

  const key = env("ANTHROPIC_API_KEY");
  if (!/^sk-ant-[\x21-\x7e]+$/.test(key)) return send(res, 500, { error: "서버의 AI 키가 잘리거나 가려진 형태로 저장돼 있어요. 키 전체를 다시 넣어 주세요." });
  const client = new Anthropic({ apiKey: key });
  try {
    const msg = await client.beta.messages
      .stream({
        model: "claude-opus-5-5",
        max_tokens: 16000,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default", // 안전 분류기가 거절하면 서버가 다른 모델로 다시 시도
        output_config: { effort: cardsOnly || isWords || modelsOnly ? "low" : "medium", format: { type: "json_schema", schema: modelsOnly ? MODELS_ONLY : cardsOnly ? CARDS_ONLY : isWords ? WORDS_SCHEMA : isDebate ? DEBATE_SCHEMA : SCHEMA } },
        system: modelsOnly ? MODELS_SYSTEM(grade) : cardsOnly ? CARDS_SYSTEM : isWords ? WORDS_SYSTEM(grade) : isDebate ? DEBATE_SYSTEM(grade, !!body.article2) : (isBook ? BOOK_SYSTEM : SYSTEM) + "\n" + gradeGuide(grade, !!adapt, isBook ? +body.qn || (MIX[grade] || MIX["3~4"]).n : 0),
        messages: [{ role: "user", content: modelsOnly ? `<motion>\n${article}\n</motion>\n\n<passage>\n${String(body.article2 || "").slice(0, 20000)}\n</passage>` : isDebate ? `<topic>\n${article}\n</topic>${body.article2 ? `\n\n<article>\n${String(body.article2).slice(0, 20000)}\n</article>` : ""}` : isWords ? `<word_list>\n${article}\n</word_list>` : `대상: 초등 ${grade}학년\n\n<article>\n${article}\n</article>` }],
      })
      .finalMessage();
    if (msg.stop_reason === "refusal") return send(res, 422, { error: "AI가 이 기사로는 문제를 만들지 않았어요. 다른 기사로 해 주세요." });
    if (msg.stop_reason === "max_tokens") return send(res, 502, { error: "답이 너무 길어 잘렸어요. 다시 눌러 주세요." });
    const text = msg.content.filter((b) => b.type === "text").map((b) => b.text).join("");
    const out = JSON.parse(text);
    if ((!adapt && !isDebate) || isWords) out.passage = "";
    return send(res, 200, out);
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) return send(res, 429, { error: "AI 사용이 잠시 많아요. 1~2분 뒤 다시 눌러 주세요." });
    if (e instanceof Anthropic.AuthenticationError) return send(res, 500, { error: "서버의 AI 키 설정을 확인해 주세요." });
    if (e instanceof Anthropic.APIError) return send(res, 502, { error: "AI 서버 오류예요. 다시 눌러 주세요." });
    if (e instanceof SyntaxError) return send(res, 502, { error: "AI 답을 읽지 못했어요. 다시 눌러 주세요." });
    console.error(e);
    return send(res, 500, { error: "알 수 없는 오류예요." });
  }
}
