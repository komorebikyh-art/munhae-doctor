// 문해력닥터 문제 유형 체계 v1 (2026-12-06). EBS·충남교육청 문해력 교재의 '구조'를 분석해 우리 말로 새로 정리한 것.
// 교재의 지문·문제·답은 옮기지 않는다. 5영역 15유형. 객관식(quiz)에 쓰는 유형은 MCQ, 서술형 단계(주제·요약·중요한 점·배운 점)는 S1·S3·C3에 해당.
export const AREAS = {
  V: "어휘", F: "사실 이해", S: "구조·요약", I: "추론", C: "적용·비판",
};
export const TYPES = {
  V1: { area: "V", name: "낱말 뜻 짐작", how: "앞뒤 문장을 보고 글 속 낱말의 뜻을 짐작하기" },
  V2: { area: "V", name: "어휘 활용", how: "글에 나온 낱말이 알맞게 쓰인 새 문장 고르기" },
  V3: { area: "V", name: "관용 표현·한자어", how: "관용 표현이나 한자어(글자 뜻)가 글에서 뜻하는 것 고르기" },
  V4: { area: "V", name: "낱말 관계", how: "글 속 낱말 짝의 관계(비슷한 말·반대말·포함 관계)가 같은 것 고르기" },
  V5: { area: "V", name: "여러 뜻 낱말", how: "뜻이 여러 개인 낱말이 글에서 어떤 뜻으로 쓰였는지, 같은 뜻으로 쓰인 문장 고르기" },
  F1: { area: "F", name: "세부 내용", how: "글에 그대로 나온 사실과 맞는 것/맞지 않는 것 고르기" },
  F2: { area: "F", name: "근거 찾기", how: "어떤 생각·사실의 근거가 되는 문장이나 문단 고르기" },
  F4: { area: "F", name: "답할 수 있는 질문", how: "이 글을 읽고 답할 수 있는 질문(또는 답할 수 없는 질문) 고르기" },
  F3: { area: "F", name: "가리키는 말·이어 주는 말", how: "'이것', '그' 같은 말이 가리키는 것, 또는 문장을 잇는 말(그래서·하지만 등) 고르기" },
  S1: { area: "S", name: "중심 내용", how: "핵심어나 문단·글 전체의 중심 내용 고르기" },
  S2: { area: "S", name: "순서·분류", how: "일이 일어난 순서, 과정, 무리 짓기(비교·대조) 정리하기" },
  S4: { area: "S", name: "관점·두 글 비교", how: "두 사람(또는 (가)(나) 두 글)의 생각이 어떻게 같고 다른지 고르기" },
  S3: { area: "S", name: "요약", how: "글 전체를 짧게 줄이기(서술형 '요약' 단계)" },
  I1: { area: "I", name: "숨은 까닭", how: "글에 직접 쓰여 있지 않은 원인·이유·인물의 마음 짐작하기" },
  I2: { area: "I", name: "생략·결과 짐작", how: "빠진 내용이나 앞으로 일어날 일 짐작하기" },
  I3: { area: "I", name: "비유·제목 의미", how: "비유적 표현이나 제목이 담은 뜻 알아내기" },
  C1: { area: "C", name: "새 상황 적용", how: "글에서 배운 내용을 다른 상황·그림·도식에 적용하기, 사실과 의견 구별하기, 다른 형식(일기·편지)으로 바꾼 글과 대조하기" },
  C2: { area: "C", name: "알맞지 않게 말한 친구", how: "글을 읽고 나눈 친구들의 말 가운데 글과 어긋나거나 근거가 없는 말 고르기" },
  C3: { area: "C", name: "생각·느낌 쓰기", how: "자기 생각·느낌·실천할 점을 근거와 함께 쓰기(서술형 '배운 점' 단계)" },
};
export const MCQ_TYPES = ["V1", "V2", "V3", "V4", "V5", "F1", "F2", "F3", "F4", "S1", "S2", "S4", "I1", "I2", "I3", "C1", "C2"];
// 학년군별 객관식 영역 비율(%)과 기본 문제 수. 교재 분석: 학년이 오를수록 사실→구조→추론→적용 쪽으로 무게가 옮겨 감.
// 12-06 ERI 진단평가 3~6학년 구조 분석 반영: 어휘 비중을 올리고(ERI 27~33%, 단 우리는 낱말 단계가 따로 있어 낮게), 5~6학년 추론·적용은 낮추고 관점·두 글 비교(S4)를 넣음.
export const MIX = {
  "1~2": { n: 4, ratio: { V: 20, F: 50, S: 20, I: 10, C: 0 }, types: { V: ["V1"], F: ["F1", "F3"], S: ["S1", "S2"], I: ["I1"], C: [] } },
  "3~4": { n: 6, ratio: { V: 20, F: 35, S: 15, I: 20, C: 10 }, types: { V: ["V1", "V2", "V4"], F: ["F1", "F2", "F3", "F4"], S: ["S1", "S2"], I: ["I1", "I2"], C: ["C2", "C1"] } },
  "5~6": { n: 8, ratio: { V: 20, F: 30, S: 20, I: 15, C: 15 }, types: { V: ["V1", "V3", "V4", "V5"], F: ["F1", "F2", "F3", "F4"], S: ["S1", "S2", "S4"], I: ["I1", "I2", "I3"], C: ["C1", "C2"] } },
};
// n문제를 영역 비율대로 나눔(큰 나머지 방식). 3문제 이상이면 F·I는 최소 1개.
export function plan(grade, n) {
  const M = MIX[grade] || MIX["3~4"];
  n = Math.max(3, Math.min(12, +n || M.n));
  const ks = Object.keys(M.ratio).filter((k) => M.ratio[k] > 0);
  const raw = ks.map((k) => ({ k, x: (M.ratio[k] * n) / 100 }));
  const out = Object.fromEntries(raw.map((r) => [r.k, Math.floor(r.x)]));
  let left = n - Object.values(out).reduce((a, b) => a + b, 0);
  raw.sort((a, b) => (b.x % 1) - (a.x % 1)).forEach((r) => { if (left > 0) { out[r.k]++; left-- } });
  for (const k of ["F", "I"]) if (out[k] === 0 && ks.includes(k)) { const big = ks.reduce((a, b) => (out[a] >= out[b] ? a : b)); out[big]--; out[k]++ }
  return { n, counts: out, types: M.types };
}
export const planText = (grade, n) => {
  const p = plan(grade, n);
  const lines = Object.entries(p.counts).filter(([, c]) => c > 0).map(([a, c]) => `  - ${AREAS[a]} ${c}문제: ${p.types[a].map((t) => `${t} ${TYPES[t].name}(${TYPES[t].how})`).join(" / ")} 가운데서 고르기`);
  return { n: p.n, text: `quiz는 정확히 ${p.n}문제. 영역별 문제 수:\n${lines.join("\n")}\n  쉬운 문제(사실)에서 어려운 문제(추론·적용) 순서로 놓으세요. 3학년 이상은 "알맞지 않은 것은?"처럼 끝까지 읽어야 하는 부정형 발문을 3분의 1쯤 섞으세요(1~2학년은 1개 이하).` };
};
