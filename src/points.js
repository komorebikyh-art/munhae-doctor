// 포인트 규칙(2026-12-06 코모): 마감 안에 제출 +10, 글 점수(100점 환산) 100=5, 90~99=4, 80~89=3, 70~79=2, 그 아래 1
import { MAX } from "../api/_rubric.js";
export const ON_TIME = 10;
export const pct = (total) => Math.round(((total || 0) / MAX) * 100);
export const scorePts = (total) => { const p = pct(total); return p >= 100 ? 5 : p >= 90 ? 4 : p >= 80 ? 3 : p >= 70 ? 2 : 1 };
// 마감일(YYYY-MM-DD)은 한국 시간 그날 23:59:59까지
export const onTime = (submittedAt, due) => !due || new Date(submittedAt) <= new Date(due + "T23:59:59+09:00");
export function pointsFor(ev, set) {
  if (!ev || !set) return null;
  const t = onTime(ev.submitted_at, set.due) ? ON_TIME : 0, s = scorePts(ev.total);
  return { time: t, score: s, sum: t + s, pct: pct(ev.total) };
}
