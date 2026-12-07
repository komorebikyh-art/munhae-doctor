import { createClient } from "@supabase/supabase-js";
import { filesToPages } from "./pages.js";
import { pinToPassword } from "./pin.js";
import { pointsFor, ON_TIME } from "./points.js";
const POINTS_ON = false; // 포인트 기능 보류(2026-12-06 코모). true로 바꾸면 다시 켜짐
import { RUBRIC } from "../api/_rubric.js";
import { DEBATE_RUBRIC, SIDES, AI_TURNS } from "../api/_debate.js";

// 초대·비밀번호 찾기 메일 링크로 들어왔는지(Supabase가 주소의 #를 지우기 전에 읽어 둠)
let AUTH_TYPE = /type=(invite|recovery)/.exec(location.hash)?.[1] || "";
// 로그인 유지(2026-12-06 코모 요청): 켜면 localStorage(브라우저를 닫아도 유지), 끄면 sessionStorage(창을 닫으면 로그아웃).
const KEEP = "md-keep";
const keepOn = () => { try { return localStorage.getItem(KEEP) !== "0" } catch { return true } };
const store = () => (keepOn() ? localStorage : sessionStorage);
const authStorage = { getItem: (k) => store().getItem(k), setItem: (k, v) => store().setItem(k, v), removeItem: (k) => { localStorage.removeItem(k); sessionStorage.removeItem(k) } };
const sb = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_ANON_KEY, { auth: { storage: authStorage } });
const STU_DOMAIN = import.meta.env.VITE_STUDENT_EMAIL_DOMAIN || "students.example.com";

const $ = (s) => document.querySelector(s);
const app = $("#app"), topNav = $("#topNav");
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const LS = { get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d } catch { return d } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)) } catch {} } };
const hash = (s) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0 };
const shuffle = (arr, seed) => { const a = arr.slice(); let x = hash(seed) || 1; for (let i = a.length - 1; i > 0; i--) { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; const j = (x >>> 0) % (i + 1); [a[i], a[j]] = [a[j], a[i]] } return a };
const goHome = () => { if (location.hash) history.replaceState(null, "", location.pathname + location.search); route() };

/* ---------- 화면 색(2026-12-06 코모 요청: 풀이닥터처럼 옐로우·블루 고르기) ----------
   html.ty = 옐로우. 기기마다 localStorage md-theme에 저장. */
const THEME = "md-theme";
const isYellow = () => document.documentElement.classList.contains("ty");
function setTheme(t) {
  document.documentElement.classList.toggle("ty", t === "yellow");
  try { localStorage.setItem(THEME, t) } catch {}
  const y = t === "yellow";
  const m = document.querySelector(".top img.mdh"); if (m) m.src = y ? "/brand/munhae-wordmark.svg" : "/brand/munhae-wordmark-white.svg";
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", y ? "#ffbe00" : "#0b2db2");
  document.querySelectorAll("[data-theme]").forEach((b) => b.classList.toggle("on", b.dataset.theme === t));
}
const themeSw = () => `<div class="thsw" role="group" aria-label="화면 색"><button type="button" data-theme="blue" class="${isYellow() ? "" : "on"}"><i class="b"></i>블루</button><button type="button" data-theme="yellow" class="${isYellow() ? "on" : ""}"><i class="y"></i>옐로우</button></div>`;
document.addEventListener("click", (e) => { const b = e.target.closest("[data-theme]"); if (b) setTheme(b.dataset.theme) });
$("#thbtn").onclick = () => setTheme(isYellow() ? "blue" : "yellow");
setTheme(isYellow() ? "yellow" : "blue");

let me = null;            // {id, role, name, login_id}
let sets = [], students = [];
let draft = null, busy = false, errMsg = "", tTab = "sets", resultsFor = null, reportFor = null, reportDays = 0;

/* ---------- 데이터 ---------- */
const CONTENT_KEYS = ["vocab", "quiz", "topic", "summary", "important", "learned", "cards", "assigned", "due", "original", "kind", "motion", "passage", "terms", "proHelp", "conHelp", "facts", "models"];
/* 숙제 날짜: 'YYYY-MM-DD'(기기 현지 날짜) */
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const today = () => ymd(new Date());
/* 학습 세트 종류(2026-12-06 코모). ready=false는 구성 확정 전 */
const KINDS = [
  { id: "news", name: "어린이 뉴스", icon: "📰", ready: true },
  { id: "words", name: "문해력 고수의 단어 복습", icon: "🔤", ready: true },
  { id: "srsd", name: "SRSD 따라 글쓰기", icon: "✍️" },
  { id: "debate", name: "토론 연습", icon: "🗣️", ready: true },
  { id: "textbook", name: "교과서·책 지문 문해력", icon: "📘", ready: true },
];
const WSTEPS = ["낱말 보기", "뜻 찾기", "문장 말하기", "끝"];
const isW = (s) => s?.kind === "words";
const DSTEPS = ["논제 읽기", "입장 고르기", "주장 세우기", "상대 생각", "주장 펼치기", "AI와 토론", "끝"];
const isD = (s) => s?.kind === "debate";
const isN = (s) => !isW(s) && !isD(s);
const nSteps = (s) => (isW(s) ? WSTEPS.length - 1 : isD(s) ? DSTEPS.length - 1 : STEPS.length - 1);
// 문제 유형 체계 v1(api/_types.js와 같은 코드). 학생 결과·리포트에서 영역별로 묶어 본다.
const AREAS = { V: "어휘", F: "사실 이해", S: "구조·요약", I: "추론", C: "적용·비판" };
const TYPE_NAMES = { V1: "낱말 뜻 짐작", V2: "어휘 활용", V3: "관용 표현·한자어", V4: "낱말 관계", V5: "여러 뜻 낱말", F1: "세부 내용", F2: "근거 찾기", F3: "가리키는 말·이어 주는 말", F4: "답할 수 있는 질문", S1: "중심 내용", S2: "순서·분류", S4: "관점·두 글 비교", I1: "숨은 까닭", I2: "생략·결과 짐작", I3: "비유·제목 의미", C1: "새 상황 적용", C2: "알맞지 않게 말한 친구" };
const isB = (s) => s?.kind === "textbook";
const docW = (s) => (isB(s) ? "글" : "기사");
const kindOf = (s) => KINDS.find((k) => k.id === (s?.kind || "news")) || KINDS[0];
const forSet = (s) => (s.assignees ? students.filter((x) => s.assignees.includes(x.id)) : students);
const whoLabel = (s) => { if (!s.assignees) return "전체 학생"; const n = forSet(s);
  const ks = KLASSES.map(([k]) => k).filter((k) => { const m = students.filter((x) => x.klass === k); return m.length && m.every((x) => s.assignees.includes(x.id)) });
  const rest = n.filter((x) => !ks.includes(x.klass));
  if (ks.length) return ks.map((k) => k + "반").join(", ") + (rest.length ? ` + ${rest.length}명` : ""); return n.length ? (n.length <= 3 ? n.map((x) => x.name).join(", ") : `${n.slice(0, 2).map((x) => x.name).join(", ")} 외 ${n.length - 2}명`) : "배정한 학생 없음" };
const assignedOf = (s) => s.assigned || (s.createdAt ? ymd(new Date(s.createdAt)) : today());
const md = (ds) => { if (!ds) return ""; const [, m, d] = ds.split("-"); const w = "일월화수목금토"[new Date(ds + "T00:00").getDay()]; return `${+m}/${+d}(${w})` };
const daysLeft = (ds) => Math.round((new Date(ds + "T00:00") - new Date(today() + "T00:00")) / 864e5);
const dueTag = (ds) => { if (!ds) return ""; const n = daysLeft(ds); return n < 0 ? '<span class="tag late">마감 지났어요</span>' : n === 0 ? '<span class="tag due0">오늘까지</span>' : `<span class="tag ${n <= 2 ? "due0" : "dueN"}">D-${n}</span>` };
const fromRow = (r) => ({ assignees: r.assignees ?? null, id: r.id, title: r.title, article: r.article, source: r.source, grade: r.grade, published: r.published, createdAt: r.created_at, ...r.content, createdBy: r.created_by || null });
function normCards(x) {
  const s = (v) => (typeof v === "string" ? v.trim() : "");
  return (Array.isArray(x) ? x.slice(0, 8) : []).map((c) => ({ emoji: s(c?.emoji).slice(0, 16), title: s(c?.title), text: s(c?.text) })).filter((c) => c.title || c.text);
}
function normalize(o) {
  const s = (x) => (typeof x === "string" ? x.trim() : ""), arr = (x, n) => (Array.isArray(x) ? x.slice(0, n) : []);
  const w3 = (x) => { const a = arr(x, 3).map(s); while (a.length < 3) a.push(""); return a };
  return {
    passage: s(o.passage),
    title: s(o.title),
    vocab: arr(o.vocab, 8).map((v) => ({ word: s(v.word), hanja: s(v.hanja), meaning: s(v.meaning), example: s(v.example), wrong: w3(v.wrong), hint: s(v.hint) })).filter((v) => v.word),
    quiz: arr(o.quiz, 12).map((q) => ({ type: TYPE_NAMES[q.type] ? q.type : "", q: s(q.q), answer: s(q.answer), wrong: w3(q.wrong), whyWrong: w3(q.whyWrong), wrongKind: arr(q.wrongKind, 3).map(s), explain: s(q.explain), para: s(q.para) })).filter((q) => q.q),
    topic: { model: s(o.topic?.model), wrong: w3(o.topic?.wrong) },
    summary: { points: arr(o.summary?.points, 5).map(s), model: s(o.summary?.model) },
    important: { hint: s(o.important?.hint), model: s(o.important?.model) },
    learned: { starters: arr(o.learned?.starters, 4).map(s) },
    cards: normCards(o.cards),
  };
}
async function loadSets() {
  const { data, error } = await sb.from("sets").select("*").order("created_at", { ascending: false });
  if (error) throw error;
  sets = data.map(fromRow).sort((a, b) => assignedOf(b).localeCompare(assignedOf(a)) || (b.createdAt || "").localeCompare(a.createdAt || ""));
}
// 반(2026-12-07 코모 요청): 초급반 초2~3, 중급반 초3~4, 고급반 초5~6
const KLASSES = [["초급", "초2~3"], ["중급", "초3~4"], ["고급", "초5~6"]];
const kOrd = (k) => { const i = KLASSES.findIndex(([x]) => x === k); return i < 0 ? 9 : i };
const kTag = (k) => (k ? `<span class="tag kl k${kOrd(k)}">${esc(k)}반</span>` : "");
let stuFilter = "";
let teacherNames = {};   // 세트를 만든·고친 선생님 이름(2026-12-06 코모 요청)
async function loadStudents() {
  const [{ data }, { data: ts }] = await Promise.all([
    sb.from("profiles").select("*").eq("role", "student").order("name"), // * : 반(klass) 칸이 아직 없어도 동작
    sb.from("profiles").select("id,name").eq("role", "teacher"),
  ]);
  students = (data || []).sort((a, b) => kOrd(a.klass) - kOrd(b.klass) || a.name.localeCompare(b.name, "ko"));
  teacherNames = Object.fromEntries((ts || []).map((t) => [t.id, t.name]));
}
const tName = (id) => (id ? teacherNames[id] || "(지운 선생님)" : "");
function byLine(s) {
  const a = tName(s.createdBy), b = tName(s.editedBy);
  if (!a && !b) return "";
  return "✍️ " + (a ? esc(a) + " 선생님" : "") + (b && b !== a ? `${a ? " · " : ""}고친 사람 ${esc(b)} 선생님` : "");
}
async function api(path, method, body) {
  const { data: { session } } = await sb.auth.getSession();
  const r = await fetch(path, { method, headers: { "content-type": "application/json", authorization: "Bearer " + (session?.access_token || "") }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401) throw new Error("로그인이 끝났어요. 새로고침한 뒤 다시 로그인해 주세요. (쓰던 내용은 이 기기에 남아 있어요)");
  if (!r.ok) throw new Error(j.error || "서버 오류 (" + r.status + ")");
  return j;
}
function scores(set, st) {
  const vOk = set.vocab.filter((v, i) => shuffle([v.meaning, ...v.wrong.filter(Boolean)], set.id + "v" + i)[st.v?.[i]] === v.meaning).length;
  const qOk = set.quiz.filter((q, i) => shuffle([q.answer, ...q.wrong.filter(Boolean)], set.id + "q" + i)[st.q?.[i]] === q.answer).length;
  return { vOk, qOk, doneN: Object.keys(st.done || {}).length };
}

/* ---------- 로그인 ---------- */
let loginTab = "student";
function loginView(msg = "") {
  topNav.innerHTML = "";
  document.body.classList.add("auth");
  app.innerHTML = `<div class="authwrap"><img class="eumw" src="/brand/eum-logo.png" alt="이음과지음학원 · 생각을 잇다, 공부의 힘을 짓다"><section class="authcard">
  <h1 class="logo"><img src="/brand/munhae-wordmark.svg" alt="문해력닥터"></h1>
  <p class="sub tagl"><span>COGITO 문해력</span><i aria-hidden="true"></i><span>선생님 · 학생 로그인</span></p>
  <div class="seg" role="tablist"><button type="button" role="tab" aria-selected="${loginTab === "student"}" class="${loginTab === "student" ? "on" : ""}" data-lt="student">학생</button><button type="button" role="tab" aria-selected="${loginTab === "teacher"}" class="${loginTab === "teacher" ? "on" : ""}" data-lt="teacher">선생님</button></div>
  <p class="hello">${loginTab === "student" ? "복습하러 왔어요!" : "선생님 로그인"}</p>
  <form id="lf" autocomplete="on">
    ${loginTab === "student"
      ? `<label for="li">아이디</label><input id="li" autocapitalize="off" autocomplete="username" placeholder="선생님께 받은 아이디">
         <label for="lp">비밀번호 (출결번호 4자리)</label><input id="lp" type="password" inputmode="numeric" maxlength="6" autocomplete="current-password">`
      : `<label for="li">이메일</label><input id="li" type="email" autocomplete="username">
         <label for="lp">비밀번호</label><input id="lp" type="password" autocomplete="current-password">`}
    ${msg ? `<p class="err">${esc(msg)}</p>` : ""}
    <label class="keep"><input type="checkbox" id="lk" ${keepOn() ? "checked" : ""}> 로그인 유지 <span class="muted">(내 기기에서만 켜 주세요)</span></label>
    <div class="btns"><button id="lb">들어가기</button></div>
    ${loginTab === "teacher" ? '<p class="foot"><a href="#" id="forgot">비밀번호를 잊었어요</a></p>' : '<p class="foot">비밀번호를 잊었으면 선생님께 말해 주세요.</p>'}
  </form>
  </section>${themeSw()}<p class="authfoot">© 이음과지음학원 · 생각을 잇다, 공부의 힘을 짓다</p></div>`;
  app.querySelectorAll("[data-lt]").forEach((b) => (b.onclick = () => { loginTab = b.dataset.lt; loginView() }));
  $("#forgot") && ($("#forgot").onclick = async (e) => {
    e.preventDefault(); const email = $("#li").value.trim();
    if (!/^\S+@\S+\.\S+$/.test(email)) return loginView("위 이메일 칸에 이메일을 넣고 다시 눌러 주세요.");
    const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + "/" });
    loginView(error ? "메일을 보내지 못했어요: " + error.message : "비밀번호를 새로 정하는 메일을 보냈어요. 메일함을 확인해 주세요.");
  });
  $("#lf").onsubmit = async (e) => {
    e.preventDefault();
    const id = $("#li").value.trim(), pw = $("#lp").value;
    if (!id || !pw) return loginView("아이디와 비밀번호를 넣어 주세요.");
    $("#lb").disabled = true; $("#lb").textContent = "들어가는 중…";
    try { localStorage.setItem(KEEP, $("#lk").checked ? "1" : "0") } catch {}
    const email = loginTab === "student" ? `${id.toLowerCase()}@${STU_DOMAIN}` : id;
    const { error } = await sb.auth.signInWithPassword({ email, password: loginTab === "student" ? pinToPassword(pw) : pw });
    if (error) return loginView(loginTab === "student" ? "아이디나 비밀번호가 달라요. 다시 해 볼까요?" : "로그인하지 못했어요: " + error.message);
    await boot();
  };
}
async function logout() { await sb.auth.signOut({ scope: "local" }); me = null; sets = []; students = []; draft = null; resultsFor = null; reportFor = null; goHomeSilently(); loginView() }
function goHomeSilently() { if (location.hash) history.replaceState(null, "", location.pathname + location.search) }

/* ---------- 선생님 ---------- */
const form = { adapt: true, kind: "news", words: "", wsrc: "", wn: "all", dtopic: "", darticle: "", dsrc: "", ...LS.get("mhd-form", { article: "", source: "", grade: "3~4" }) };
const tabs = () => `<nav class="tabs"><button class="${tTab === "sets" ? "on" : ""}" data-tab="sets">복습 세트</button><button class="${tTab === "students" ? "on" : ""}" data-tab="students">학생 계정 (${students.length})</button>${POINTS_ON ? `<button class="${tTab === "points" ? "on" : ""}" data-tab="points">⭐ 포인트</button>` : ""}</nav>`;
function bindTabs() { app.querySelectorAll("[data-tab]").forEach((b) => (b.onclick = () => { tTab = b.dataset.tab; errMsg = ""; teacherView() })) }
function teacherNav() { topNav.innerHTML = `<span class="who">${esc(me.name)} 선생님</span><button class="small ghost" id="out">로그아웃</button>`; $("#out").onclick = logout }
function teacherView() {
  teacherNav();
  if (draft) return editorView();
  if (resultsFor) return resultsView(resultsFor);
  if (reportFor) return reportView(reportFor);
  if (tTab === "students") return studentsAdmin();
  if (tTab === "points" && POINTS_ON) return pointsAdmin();
  const K = kindOf(form);
  app.innerHTML = `${tabs()}
  <h1>학습 세트 만들기</h1>
  <div class="kinds">${KINDS.map((k) => `<button type="button" class="${k.id === K.id ? "on" : ""}" data-kind="${k.id}">${k.icon} ${esc(k.name)}${k.ready ? "" : ' <small>준비 중</small>'}</button>`).join("")}</div>
  ${K.ready ? "" : `<div class="card note"><h3>${K.icon} ${esc(K.name)}</h3><p>이 종류는 학습 구성을 선생님과 정한 뒤에 열려요. 지금은 '어린이 뉴스'로 만들 수 있어요.</p></div>`}
  <div ${K.ready ? "" : "hidden"}>
  <p class="muted">${K.id === "textbook" ? "글을" : "기사를"} 붙여 넣으면 AI가 낱말, 내용 확인, 주제, 요약 문제를 만들어요. 고친 뒤 저장하면 학생들 목록에 나타나요.</p>
  <div class="card">
    ${K.id === "debate" ? `<label for="dtopic">토론 주제 (논제)</label><input id="dtopic" value="${esc(form.dtopic)}" placeholder="예: 초등학생도 휴대전화를 학교에 가져와야 한다">` : ""}
    <div class="srcrow"><label for="art" style="margin:0">${K.id === "words" ? "낱말 목록 (한 줄에 하나)" : K.id === "debate" ? "지문 (선택: 기사나 읽을 글)" : K.id === "textbook" ? "지문 (교과서·어린이 책의 한 부분)" : "기사 본문"}</label>
      <span class="filebtn"><button type="button" class="small ghost" id="ocrBtn">${K.id === "words" ? "📷 교재 사진에서 낱말 뽑기" : "📷 사진·PDF에서 글 가져오기 (여러 장)"}</button><input type="file" id="ocrFile" accept="application/pdf,image/*" multiple hidden></span></div>
    <p class="muted" id="ocrMsg" style="margin:4px 0 6px">${K.id === "debate" ? "붙여 넣은 지문이 있으면 학년에 맞게 다듬어 쓰고, 비워 두면 AI가 찬반 양쪽이 공정하게 담긴 배경글을 새로 써요." : K.id === "words" ? "단어 교재 쪽을 찍어 올리면 AI가 익힐 낱말만 뽑아 아래에 적어 줘요. 뜻풀이·예문은 옮기지 않고, 뜻과 보기는 AI가 새로 만들어요. 직접 적어도 돼요." : "글을 붙여 넣거나, 책·신문 쪽을 찍은 사진(여러 장 한 번에 골라도 되고, 한 장씩 여러 번 올려도 이어 붙어요)이나 PDF를 올리면 AI가 글로 바꿔 아래 칸에 넣어 줘요."}</p>
    <textarea id="art" style="min-height:${K.id === "words" ? 180 : 220}px" placeholder="${K.id === "words" ? "예:\n관찰 (觀察)\n신호\n보금자리" : K.id === "textbook" ? "교과서나 어린이 책에서 읽힐 부분을 붙여 넣어 주세요. (이야기 글, 설명하는 글, 주장하는 글 모두 돼요)" : "어린이 신문 기사 본문을 붙여 넣어 주세요."}">${esc(K.id === "words" ? form.words : K.id === "debate" ? form.darticle : form.article)}</textarea>
    <div class="grid2">
      <div><label for="src">${K.id === "words" ? "교재 (책 이름, 쪽)" : K.id === "textbook" ? "출처 (책 이름, 쪽)" : "출처 (신문 이름, 날짜)"}</label><input id="src" value="${esc(K.id === "words" ? form.wsrc : K.id === "debate" ? form.dsrc : form.source)}" placeholder="${K.id === "words" ? "예: 문해력 고수의 단어 2권 12~13쪽" : K.id === "textbook" ? "예: 국어 3-2 가, 56~58쪽" : "예: 어린이신문 2026.12.3"}"></div>
      <div><label for="gr">학년</label><select id="gr">${["1~2", "3~4", "5~6"].map((g) => `<option ${g === form.grade ? "selected" : ""}>${g}</option>`).join("")}</select></div>
    </div>
    ${K.id === "words" ? `<div class="grid2"><div><label for="wn">문제 수</label><select id="wn"><option value="all" ${form.wn === "all" ? "selected" : ""}>목록 전체</option>${[3, 5, 7, 10, 15, 20].map((n) => `<option value="${n}" ${String(form.wn) === String(n) ? "selected" : ""}>${n}문제</option>`).join("")}</select></div>
      <div><p class="muted" id="wnInfo" style="margin:30px 0 0"></p></div></div>` : ""}
    ${K.id === "textbook" ? `<div class="grid2"><div><label for="qn">내용 문제 수</label><select id="qn"><option value="">학년 기본 (1~2학년 4 · 3~4학년 6 · 5~6학년 8문제)</option>${[3, 4, 5, 6, 8, 10].map((n) => `<option value="${n}" ${String(form.qn) === String(n) ? "selected" : ""}>${n}문제</option>`).join("")}</select></div>
      <div><p class="muted" style="margin:30px 0 0">어휘·사실·구조·추론·적용 5영역을 학년 비율대로 섞어 내요.</p></div></div>` : ""}
    ${K.id === "news" || K.id === "textbook" ? `<p class="muted" id="fit" style="margin:6px 0 0"></p>` : ""}
    <label class="chk" ${K.id !== "news" && K.id !== "textbook" ? "hidden" : ""}><input type="checkbox" id="adapt" ${form.adapt ? "checked" : ""}> 학년에 맞게 지문 다듬기 <span class="muted">(1~2학년 250~450자 · 3~4학년 500~800자 · 5~6학년 650~1000자, 사실은 그대로)</span></label>
    ${errMsg ? `<p class="err">${esc(errMsg)}</p>` : ""}
    <div class="btns"><button id="gen" ${busy ? "disabled" : ""}>${busy ? '<span class="spin"></span>만드는 중… <span id="sec">0</span>초' : "학습 세트 만들기"}</button></div>
    <p class="muted">${K.id === "words" ? "보통 10~30초 걸려요." : "보통 30초~1분 걸려요."}</p>
  </div></div>
  <h2 style="margin-top:34px">저장한 세트</h2>
  <div class="card">${sets.length ? sets.map((s) => `
    <div class="setrow"><span class="t">${esc(s.title || "제목 없음")}${s.published ? "" : ' <span class="tag">숨김</span>'}${assignedOf(s) > today() ? ' <span class="tag">예약</span>' : ""}<br><span class="muted">${esc(s.grade)}학년 · 내준 날 ${md(assignedOf(s))}${s.due ? ` · 마감 ${md(s.due)}` : " · 마감 없음"}<br>${kindOf(s).icon} ${esc(kindOf(s).name)} · 👥 ${esc(whoLabel(s))}${byLine(s) ? "<br>" + byLine(s) : ""}</span></span>
    <button class="small" data-res="${esc(s.id)}">학생 결과</button>
    <button class="small ghost" data-open="${esc(s.id)}">미리 보기</button>
    <button class="small ghost" data-edit="${esc(s.id)}">고치기</button>
    <button class="small ghost" data-pub="${esc(s.id)}">${s.published ? "숨기기" : "보이기"}</button>
    <button class="del" data-rm="${esc(s.id)}">삭제</button></div>`).join("") : '<p class="muted" style="margin:0">아직 저장한 세트가 없어요. 위에서 첫 세트를 만들어 보세요.</p>'}</div>`;
  bindTabs();
  const wInfo = () => { const e = $("#wnInfo"); if (!e) return; const n = $("#art").value.split("\n").map((x) => x.trim()).filter(Boolean).length; const k = form.wn === "all" ? n : Math.min(n, +form.wn); e.textContent = n ? `목록 ${n}개 중 ${k}개를 ${k < n ? "무작위로 골라" : "모두"} 내요.` : "" };
  const sync = () => { if (K.id === "words") { form.words = $("#art").value; form.wsrc = $("#src").value; form.wn = $("#wn").value; wInfo() } else if (K.id === "debate") { form.dtopic = $("#dtopic").value; form.darticle = $("#art").value; form.dsrc = $("#src").value } else { form.article = $("#art").value; form.source = $("#src").value; if ($("#qn")) form.qn = $("#qn").value } form.grade = $("#gr").value; form.adapt = $("#adapt").checked; LS.set("mhd-form", form) };
  ["#art", "#src", "#gr", "#adapt"].forEach((s) => $(s).addEventListener("input", sync)); $("#adapt").addEventListener("change", sync);
  if ($("#wn")) { $("#wn").addEventListener("change", sync); wInfo() }
  if ($("#dtopic")) $("#dtopic").addEventListener("input", sync);
  if ($("#qn")) $("#qn").addEventListener("change", sync);
  // 지문 길이가 학년 기준에 맞는지 바로 알려 줌(교재 분석 기준, 공백 뺀 글자 수)
  const FIT = { "1~2": [250, 450], "3~4": [500, 800], "5~6": [650, 1000] };
  const fit = () => { const e = $("#fit"); if (!e) return; const t = $("#art").value, n = t.replace(/\s/g, "").length; if (!n) { e.textContent = ""; return }
    const p = t.split(/\n\s*\n/).filter((x) => x.trim()).length, [lo, hi] = FIT[$("#gr").value] || FIT["3~4"];
    e.innerHTML = `지문 ${n}자 · ${p}문단 — ${$("#gr").value}학년 기준 ${lo}~${hi}자. ` + (n < lo ? "조금 짧아요. 그대로 써도 되고, 문제 수를 줄이면 좋아요." : n > hi * 1.8 ? "꽤 길어요. 한 번에 읽기 좋게 나누어 내는 걸 권해요." : n > hi ? "기준보다 길어요. '학년에 맞게 지문 다듬기'를 켜면 줄여 줘요." : "알맞아요 👍") };
  ["#art", "#gr"].forEach((x) => $(x).addEventListener("input", fit)); fit();
  app.querySelectorAll("[data-kind]").forEach((b) => (b.onclick = () => { form.kind = b.dataset.kind; LS.set("mhd-form", form); errMsg = ""; teacherView() }));
  $("#ocrBtn").onclick = () => $("#ocrFile").click();
  $("#ocrFile").onchange = async (e) => {
    const files = [...e.target.files]; e.target.value = "";
    if (!files.length) return;
    const btn = $("#ocrBtn"), msg = $("#ocrMsg"), art = $("#art"), gen = $("#gen");
    btn.disabled = true; gen.disabled = true;
    const say = (t, bad) => { msg.textContent = t; msg.className = bad ? "err" : "muted" };
    const out = []; let batch = [], done = 0, cut = false;
    const flush = async (total) => {
      if (!batch.length) return;
      say(`${done + 1}~${done + batch.length}쪽 글자를 읽는 중… (전체 ${total}쪽)`);
      const r = await api("/api/transcribe", "POST", { images: batch, mode: K.id === "words" ? "words" : "" });
      out.push(r.text); cut = cut || r.cut; done += batch.length; batch = [];
    };
    try {
      say("파일을 여는 중…");
      const { total, skipped } = await filesToPages(files, 30, async (b64, i, n) => {
        batch.push(b64);
        if (batch.length === 3 || batch.reduce((a, x) => a + x.length, 0) > 3_000_000) await flush(n);
        else say(`${i + 1}/${n}쪽 준비 중…`);
      });
      await flush(total);
      if (!total) throw new Error("PDF나 사진 파일만 올릴 수 있어요.");
      const text = out.join("\n\n").trim();
      art.value = (art.value.trim() ? art.value.trimEnd() + "\n\n" : "") + text; sync();
      say(`${total}쪽을 글로 바꿨어요.${skipped ? ` (30쪽이 넘어 ${skipped}쪽은 뺐어요)` : ""}${cut ? " 글이 길어 끝이 잘렸을 수 있어요." : ""} 틀린 글자가 없는지 확인하고 고쳐 주세요.`);
      art.focus(); art.scrollTop = art.scrollHeight;
    } catch (err) {
      if (out.length) { art.value = (art.value.trim() ? art.value.trimEnd() + "\n\n" : "") + out.join("\n\n"); sync() }
      say((out.length ? `${done}쪽까지만 가져왔어요. ` : "") + (err.message || "파일을 읽지 못했어요."), true);
    }
    btn.disabled = false; gen.disabled = false;
  };
  $("#gen").onclick = async () => {
    sync(); errMsg = "";
    if (K.id === "debate") {
      if (form.dtopic.trim().length < 5) { errMsg = "토론 주제를 적어 주세요."; return teacherView() }
      busy = true; teacherView();
      const t0 = Date.now(), tk = setInterval(() => { const e = $("#sec"); if (e) e.textContent = Math.round((Date.now() - t0) / 1000) }, 1000);
      try {
        const [o, box] = await Promise.all([
          api("/api/generate", "POST", { article: form.dtopic.trim(), article2: form.darticle.trim(), grade: form.grade, kind: "debate" }),
          api("/api/research", "POST", { mode: "box", motion: form.dtopic.trim(), grade: form.grade }).catch(() => ({ facts: [] })),
        ]);
        const s2 = (x) => (typeof x === "string" ? x.trim() : ""), a2 = (x) => (Array.isArray(x) ? x.map(s2).filter(Boolean) : []);
        if (!s2(o.motion) || !s2(o.passage)) throw new Error("AI 답이 비어 있어요. 다시 눌러 주세요.");
        draft = { id: crypto.randomUUID(), title: s2(o.title), motion: s2(o.motion), article: s2(o.passage), original: form.darticle.trim(), terms: (o.terms || []).map((t) => ({ word: s2(t.word), meaning: s2(t.meaning) })).filter((t) => t.word), proHelp: a2(o.proHelp), conHelp: a2(o.conHelp), facts: box.facts || [], models: { pro: s2(o.models?.pro), con: s2(o.models?.con) },
          vocab: [], quiz: [], cards: [], topic: { model: "", wrong: [] }, summary: { points: [], model: "" }, important: { hint: "", model: "" }, learned: { starters: [] },
          source: form.dsrc.trim(), grade: form.grade, published: true, kind: "debate", assigned: today(), due: "", isNew: true };
      } catch (e) { errMsg = e.message }
      clearInterval(tk); busy = false; teacherView(); scrollTo(0, 0); return;
    }
    if (K.id === "words") {
      let lines = [...new Set(form.words.split("\n").map((x) => x.trim()).filter(Boolean))];
      if (!lines.length) { errMsg = "낱말을 한 개 이상 적어 주세요."; return teacherView() }
      const want = form.wn === "all" ? lines.length : Math.min(lines.length, +form.wn);
      if (want < lines.length) { const idx = lines.map((_, i) => i); for (let i = idx.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]] } lines = idx.slice(0, want).sort((a, b) => a - b).map((i) => lines[i]) }
      if (lines.length > 20) { errMsg = "한 세트에 낱말은 20개까지예요. 문제 수를 20개 이하로 골라 주세요."; return teacherView() }
      busy = true; teacherView();
      const t0 = Date.now(), tk = setInterval(() => { const e = $("#sec"); if (e) e.textContent = Math.round((Date.now() - t0) / 1000) }, 1000);
      try {
        const n = normalize(await api("/api/generate", "POST", { article: lines.join("\n"), grade: form.grade, kind: "words" }));
        if (!n.vocab.length) throw new Error("AI 답이 비어 있어요. 다시 눌러 주세요.");
        draft = { id: crypto.randomUUID(), article: "", original: "", source: form.wsrc.trim(), grade: form.grade, published: true, ...n, quiz: [], cards: [], kind: "words", assigned: today(), due: "", isNew: true };
      } catch (e) { errMsg = e.message }
      clearInterval(tk); busy = false; teacherView(); scrollTo(0, 0); return;
    }
    if (form.article.trim().length < 80) { errMsg = (form.kind === "textbook" ? "지문을" : "기사 본문을") + " 80자 이상 붙여 넣어 주세요."; return teacherView() }
    busy = true; teacherView();
    const t0 = Date.now(), tk = setInterval(() => { const e = $("#sec"); if (e) e.textContent = Math.round((Date.now() - t0) / 1000) }, 1000);
    try {
      const n = normalize(await api("/api/generate", "POST", { article: form.article, grade: form.grade, adapt: !!form.adapt, kind: form.kind === "textbook" ? "textbook" : "news", qn: form.kind === "textbook" ? +form.qn || 0 : 0 }));
      if (!n.vocab.length || !n.quiz.length) throw new Error("AI 답이 비어 있어요. 다시 눌러 주세요.");
      const adapted = n.passage && n.passage.length >= 80;
      draft = { id: crypto.randomUUID(), article: adapted ? n.passage : form.article.trim(), original: adapted ? form.article.trim() : "", source: form.source.trim(), grade: form.grade, published: true, ...n, kind: form.kind || "news", assigned: today(), due: "", isNew: true };
    } catch (e) { errMsg = e.message }
    clearInterval(tk); busy = false; teacherView(); scrollTo(0, 0);
  };
  const find = (id) => sets.find((x) => x.id === id);
  app.querySelectorAll("[data-open]").forEach((b) => (b.onclick = () => studentView(find(b.dataset.open), "peek")));
  app.querySelectorAll("[data-res]").forEach((b) => (b.onclick = () => { resultsFor = b.dataset.res; teacherView(); scrollTo(0, 0) }));
  app.querySelectorAll("[data-edit]").forEach((b) => (b.onclick = () => { draft = structuredClone(find(b.dataset.edit)); teacherView(); scrollTo(0, 0) }));
  app.querySelectorAll("[data-pub]").forEach((b) => (b.onclick = async () => {
    const s = find(b.dataset.pub); b.disabled = true;
    const { error } = await sb.from("sets").update({ published: !s.published }).eq("id", s.id);
    if (!error) s.published = !s.published; teacherView();
  }));
  app.querySelectorAll("[data-rm]").forEach((b) => (b.onclick = async () => {
    if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = "정말 삭제? (학생 기록도 지워져요)"; return }
    await sb.from("sets").delete().eq("id", b.dataset.rm); sets = sets.filter((x) => x.id !== b.dataset.rm); teacherView();
  }));
}
function field(path, val, label, big) { return `<label>${esc(label)}</label>${big ? `<textarea data-p="${path}">${esc(val)}</textarea>` : `<input data-p="${path}" value="${esc(val)}">`}` }
function editorView() {
  const d = draft;
  app.innerHTML = `
  <h1>학습 세트 확인하기</h1>
  ${!d.isNew && byLine(d) ? `<p class="muted" style="margin:0 0 4px">${byLine(d)}</p>` : ""}
  <p class="muted">AI가 만든 내용이에요. 틀리거나 어려운 곳을 고치고, 필요 없는 문제는 빼 주세요.</p>
  <div class="card">${field("title", d.title, "제목")}
    <div class="grid2"><div><label for="dAs">숙제 내준 날</label><input type="date" id="dAs" value="${esc(d.assigned || assignedOf(d))}"></div>
    <div><label for="dDue">제출 마감일</label><input type="date" id="dDue" value="${esc(d.due || "")}"></div></div>
    <p class="muted" style="margin:6px 0 0">내준 날을 앞으로의 날짜로 하면 그날부터 학생에게 보여요. 마감일은 비워 둬도 돼요.</p></div>
  <div class="card"><h3>받을 학생</h3>
    <div class="whoseg"><label><input type="radio" name="who" value="all" ${d.assignees ? "" : "checked"}> 전체 학생</label><label><input type="radio" name="who" value="pick" ${d.assignees ? "checked" : ""}> 골라서 보내기</label></div>
    <div id="pickBox" ${d.assignees ? "" : "hidden"}>
      ${students.length ? `<div class="btns" style="margin:8px 0"><button class="small ghost" id="pkAll" type="button">모두 고르기</button><button class="small ghost" id="pkNone" type="button">모두 빼기</button>${KLASSES.filter(([k]) => students.some((x) => x.klass === k)).map(([k]) => `<button class="small ghost" type="button" data-pkk="${k}">+ ${k}반</button>`).join("")}<span class="muted" id="pkN"></span></div>
      <div class="picks">${students.map((x) => `<label class="pick"><input type="checkbox" data-pk="${esc(x.id)}" ${d.assignees?.includes(x.id) ? "checked" : ""}> ${esc(x.name)} ${kTag(x.klass)}<span class="muted">${esc(x.login_id)}</span></label>`).join("")}</div>` : '<p class="muted">학생 계정이 아직 없어요. \'학생 계정\' 탭에서 먼저 만들어 주세요.</p>'}
    </div>
    <p class="muted" style="margin:6px 0 0">'전체 학생'은 나중에 새로 만든 학생에게도 보여요. 고른 학생에게만 숙제 목록에 나타나요.</p></div>
  ${isD(d) ? `<div class="card"><h3>🗣️ 논제</h3>${field("motion", d.motion, "논제 (찬반이 갈리는 한 문장)")}</div>
  <div class="card"><h3>배경글 <span class="muted" style="font-weight:400;font-size:15px">${esc(d.grade)}학년 · ${(d.article || "").replace(/\s/g, "").length}자</span></h3><textarea data-p="article" class="psg">${esc(d.article)}</textarea>
    ${d.original ? `<details class="orig"><summary>선생님이 넣은 원문 보기</summary><div class="clip">${esc(d.original).replace(/\n/g, "<br>")}</div></details>` : ""}</div>
  <div class="card"><h3>알아 둘 낱말</h3>${(d.terms || []).map((t, i) => `<div class="grid2"><div>${field(`terms.${i}.word`, t.word, "낱말")}</div><div>${field(`terms.${i}.meaning`, t.meaning, "뜻")}</div></div>`).join("")}</div>
  <div class="card"><h3>생각 도우미 질문</h3><p class="muted">학생이 이유를 떠올릴 때 보는 질문이에요. 답을 알려 주지 않게 질문으로 써 주세요.</p>
    <div class="grid2"><div>${(d.proHelp || []).map((x, i) => field(`proHelp.${i}`, x, "찬성 쪽 " + (i + 1))).join("")}</div><div>${(d.conHelp || []).map((x, i) => field(`conHelp.${i}`, x, "반대 쪽 " + (i + 1))).join("")}</div></div></div>
  <div class="card"><h3>🏅 모범답안 <span class="muted" style="font-weight:400;font-size:15px">학생이 제출한 뒤 끝 화면에서 보여요</span></h3>
    ${d.models?.pro || d.models?.con ? `<div class="grid2"><div>${field("models.pro", d.models.pro, "👍 찬성 모범답안", 1)}</div><div>${field("models.con", d.models.con, "👎 반대 모범답안", 1)}</div></div>` : '<p class="muted">아직 모범답안이 없어요.</p>'}
    <div class="btns"><button class="ghost" id="mkModels" type="button">${d.models?.pro ? "모범답안 다시 만들기" : "모범답안 만들기"}</button></div></div>
  <div class="card"><h3>📚 자료 상자 <span class="muted" style="font-weight:400;font-size:15px">어린이 신문·공공기관·백과사전에서만 찾아요</span></h3>
    ${(d.facts || []).length ? d.facts.map((f, i) => `<div class="item"><div class="hd"><b>${f.side === "pro" ? "👍 찬성" : "👎 반대"} · ${esc(f.title)}</b><button class="del" data-del="facts.${i}">빼기</button></div>${field(`facts.${i}.fact`, f.fact, "내용", 1)}<p class="muted" style="margin:4px 0 0">출처: <a href="${esc(f.url)}" target="_blank" rel="noopener noreferrer">${esc(f.source)}</a></p></div>`).join("") : '<p class="muted">아직 자료가 없어요.</p>'}
    <div class="btns"><button class="ghost" id="mkFacts" type="button">${(d.facts || []).length ? "자료 다시 찾기" : "자료 찾기"}</button></div></div>` : ""}
  ${!isN(d) ? "" : `<div class="card"><h3>지문 <span class="muted" style="font-weight:400;font-size:15px">${esc(d.grade)}학년 · ${(d.article || "").replace(/\s/g, "").length}자${d.original ? " · 학년에 맞게 다듬음" : ""}</span></h3>
    <textarea data-p="article" class="psg">${esc(d.article)}</textarea>
    ${d.original ? `<details class="orig"><summary>원문 기사 보기</summary><div class="clip">${esc(d.original).replace(/\n/g, "<br>")}</div></details>` : ""}
    <p class="muted" style="margin:6px 0 0">학생은 이 지문을 읽어요. 낱말이 지문에 그대로 있어야 형광펜이 칠해져요.</p></div>`}
  ${isD(d) ? "" : `<div class="card"><h3>1. 낱말 (${d.vocab.length}개)</h3>${d.vocab.map((v, i) => `<div class="item"><div class="hd"><b>${esc(v.word)}</b><button class="del" data-del="vocab.${i}">빼기</button></div>
    <div class="grid2"><div>${field(`vocab.${i}.word`, v.word, "낱말")}</div><div>${field(`vocab.${i}.hanja`, v.hanja, "한자")}</div></div>
    ${field(`vocab.${i}.meaning`, v.meaning, "뜻 (정답)")}${field(`vocab.${i}.example`, v.example, "예문")}${isW(d) ? field(`vocab.${i}.hint`, v.hint || "", "말하기 도움말") : ""}
    <div class="grid2">${v.wrong.map((w, j) => `<div>${field(`vocab.${i}.wrong.${j}`, w, "틀린 뜻 " + (j + 1))}</div>`).join("")}</div></div>`).join("")}</div>`}
  ${!isN(d) ? "" : `<div class="card"><h3>2. 내용 확인 (${d.quiz.length}문제)</h3>${d.quiz.map((q, i) => `<div class="item"><div class="hd"><b>문제 ${i + 1}${q.type ? ` <span class="tag">${AREAS[q.type[0]]} · ${TYPE_NAMES[q.type]}</span>` : ""}${q.para ? ` <span class="muted" style="font-weight:400">근거 ${esc(q.para)}</span>` : ""}</b><button class="del" data-del="quiz.${i}">빼기</button></div>
    ${field(`quiz.${i}.q`, q.q, "질문")}${field(`quiz.${i}.answer`, q.answer, "정답")}
    <div class="grid2">${q.wrong.map((w, j) => `<div>${field(`quiz.${i}.wrong.${j}`, w, "오답 " + (j + 1))}${q.whyWrong?.[j] != null ? field(`quiz.${i}.whyWrong.${j}`, q.whyWrong[j], "왜 틀렸나") : ""}</div>`).join("")}</div>${field(`quiz.${i}.explain`, q.explain, "해설")}</div>`).join("")}</div>
  <div class="card"><h3>3. 주제</h3>${field("topic.model", d.topic.model, "주제 (정답)", 1)}<div class="grid2">${d.topic.wrong.map((w, j) => `<div>${field(`topic.wrong.${j}`, w, "틀린 주제 " + (j + 1))}</div>`).join("")}</div></div>
  <div class="card"><h3>4. 요약</h3>${d.summary.points.map((p, i) => field(`summary.points.${i}`, p, "핵심 내용 " + (i + 1))).join("")}${field("summary.model", d.summary.model, "모범 요약", 1)}</div>
  <div class="card"><h3>7. 카드뉴스 <span class="muted" style="font-weight:400;font-size:15px">학생이 제출하면 보여 줘요</span></h3>
    ${d.cards?.length ? d.cards.map((c, i) => `<div class="item"><div class="hd"><b>${esc(c.emoji)} ${i + 1}장</b><button class="del" data-del="cards.${i}">빼기</button></div>
      <div class="grid2"><div>${field(`cards.${i}.emoji`, c.emoji, "그림(이모지)")}</div><div>${field(`cards.${i}.title`, c.title, "제목")}</div></div>${field(`cards.${i}.text`, c.text, "내용")}</div>`).join("")
      : `<p class="muted">아직 카드뉴스가 없어요.</p><div class="btns"><button class="ghost" id="mkCards">카드뉴스 만들기</button></div>`}</div>`}
  ${errMsg ? `<p class="err">${esc(errMsg)}</p>` : ""}
  <div class="btns"><button id="save">저장하기</button><button class="ghost" id="prev">학생 화면 미리 보기</button><button class="ghost" id="cancel">취소</button></div>`;
  app.querySelectorAll("[data-p]").forEach((el) => el.addEventListener("input", () => {
    const ks = el.dataset.p.split("."); let o = draft; ks.slice(0, -1).forEach((k) => (o = o[k])); o[ks.at(-1)] = el.value;
  }));
  app.querySelectorAll("[data-del]").forEach((b) => (b.onclick = () => { const [k, i] = b.dataset.del.split("."); draft[k].splice(+i, 1); editorView() }));
  const pkSync = () => { draft.assignees = [...app.querySelectorAll("[data-pk]:checked")].map((c) => c.dataset.pk); $("#pkN") && ($("#pkN").textContent = `${draft.assignees.length}명 골랐어요`) };
  app.querySelectorAll('[name="who"]').forEach((r) => (r.onchange = () => { const pick = r.value === "pick" && r.checked; if (r.checked) { $("#pickBox").hidden = !pick; if (pick) pkSync(); else draft.assignees = null } }));
  app.querySelectorAll("[data-pk]").forEach((c) => (c.onchange = pkSync));
  $("#pkAll") && ($("#pkAll").onclick = () => { app.querySelectorAll("[data-pk]").forEach((c) => (c.checked = true)); pkSync() });
  app.querySelectorAll("[data-pkk]").forEach((b) => (b.onclick = () => { const ids = new Set(students.filter((x) => x.klass === b.dataset.pkk).map((x) => x.id)); app.querySelectorAll("[data-pk]").forEach((c) => { if (ids.has(c.dataset.pk)) c.checked = true }); pkSync() }));
  $("#pkNone") && ($("#pkNone").onclick = () => { app.querySelectorAll("[data-pk]").forEach((c) => (c.checked = false)); pkSync() });
  if (draft.assignees) pkSync();
  $("#dAs").onchange = (e) => (draft.assigned = e.target.value || today());
  $("#dDue").onchange = (e) => (draft.due = e.target.value);
  $("#cancel").onclick = () => { draft = null; errMsg = ""; teacherView() };
  $("#prev").onclick = () => studentView(draft, true);
  $("#mkFacts") && ($("#mkFacts").onclick = async () => {
    const b = $("#mkFacts"); b.disabled = true; b.innerHTML = '<span class="spin"></span>찾는 중… (30초쯤)';
    try { const r = await api("/api/research", "POST", { mode: "box", motion: draft.motion, grade: draft.grade }); if (!r.facts?.length) throw new Error("자료를 찾지 못했어요. 다시 눌러 주세요."); draft.facts = r.facts; errMsg = "" }
    catch (e) { errMsg = e.message }
    editorView();
  });
  $("#mkModels") && ($("#mkModels").onclick = async () => {
    const b = $("#mkModels"); b.disabled = true; b.innerHTML = '<span class="spin"></span>만드는 중… (20초쯤)';
    try { const r = await api("/api/generate", "POST", { kind: "debate", only: "models", article: draft.motion, article2: draft.article, grade: draft.grade }); if (!r.models?.pro || !r.models?.con) throw new Error("모범답안이 비어 있어요. 다시 눌러 주세요."); draft.models = { pro: r.models.pro.trim(), con: r.models.con.trim() }; errMsg = "" }
    catch (e) { errMsg = e.message }
    editorView();
  });
  $("#mkCards") && ($("#mkCards").onclick = async () => {
    const b = $("#mkCards"); b.disabled = true; b.innerHTML = '<span class="spin"></span>만드는 중…';
    try { const r = await api("/api/generate", "POST", { article: draft.article, grade: draft.grade, only: "cards" }); draft.cards = normCards(r.cards); if (!draft.cards.length) throw new Error("카드가 비어 있어요. 다시 눌러 주세요."); errMsg = "" }
    catch (e) { errMsg = e.message }
    editorView();
  });
  $("#save").onclick = async () => {
    if (!draft.assigned) draft.assigned = assignedOf(draft);
    if (isD(draft)) { draft.passage = draft.article; if (!(draft.motion || "").trim()) { errMsg = "논제를 적어 주세요."; return editorView() } }
    if (draft.assignees && !draft.assignees.length) { errMsg = "받을 학생을 한 명 이상 골라 주세요."; return editorView() }
    if (draft.due && draft.due < draft.assigned) { errMsg = "마감일이 내준 날보다 앞서요. 날짜를 확인해 주세요."; return editorView() }
    const b = $("#save"); b.disabled = true; b.textContent = "저장 중…";
    const row = { id: draft.id, title: draft.title, article: draft.article, source: draft.source, grade: draft.grade, published: draft.published ?? true, assignees: draft.assignees?.length ? draft.assignees : null,
      content: { ...Object.fromEntries(CONTENT_KEYS.map((k) => [k, draft[k]])), editedBy: me.id }, updated_at: new Date().toISOString() };
    if (draft.isNew) row.created_by = me.id;
    const { error } = await sb.from("sets").upsert(row);
    if (error) { errMsg = "저장하지 못했어요: " + error.message; return editorView() }
    draft = null; errMsg = ""; await loadSets(); teacherView(); scrollTo(0, 0);
  };
}
async function pointsAdmin() {
  app.innerHTML = `${tabs()}<h1>⭐ 포인트</h1><p class="muted">불러오는 중이에요…</p>`; bindTabs();
  const [{ data: evs }, { data: sp }] = await Promise.all([sb.from("evals").select("student_id,set_id,total,submitted_at"), sb.from("point_spends").select("*").order("created_at", { ascending: false })]);
  const byId = Object.fromEntries(sets.map((x) => [x.id, x]));
  const rows = students.map((st) => {
    const mine = (evs || []).filter((e) => e.student_id === st.id && byId[e.set_id]);
    const earned = mine.reduce((a, e) => a + pointsFor(e, byId[e.set_id]).sum, 0);
    const onTimeN = mine.filter((e) => pointsFor(e, byId[e.set_id]).time).length;
    const spent = (sp || []).filter((x) => x.student_id === st.id).reduce((a, x) => a + x.amount, 0);
    return { ...st, earned, spent, left: earned - spent, n: mine.length, onTimeN };
  }).sort((a, b) => b.left - a.left);
  const nameOf = Object.fromEntries(students.map((x) => [x.id, x.name]));
  app.innerHTML = `${tabs()}
  <h1>⭐ 포인트</h1>
  <p class="muted">마감 안에 제출하면 +${ON_TIME}점, 글 점수(100점 환산)에 따라 100점 +5, 90점대 +4, 80점대 +3, 70점대 +2, 그 아래 +1점이 쌓여요. 선물을 주면 남은 포인트에서 빠져요.</p>
  <div class="card">${rows.length ? rows.map((r) => `<div class="ptrow">
    <span class="t"><b>${esc(r.name)}</b> <span class="muted">${esc(r.login_id)}</span><br><span class="muted">제출 ${r.n}개 · 마감 지킴 ${r.onTimeN}개 · 모은 ${r.earned} · 쓴 ${r.spent}</span></span>
    <span class="ptn">${r.left}<small>점</small></span>
    <button class="small" data-gift="${esc(r.id)}" ${r.left > 0 ? "" : "disabled"}>선물 주기</button>
    <div class="pwbox" id="gb-${esc(r.id)}" hidden><input type="number" min="1" max="${r.left}" inputmode="numeric" placeholder="쓸 포인트" id="ga-${esc(r.id)}"><input placeholder="선물 (예: 문화상품권)" id="gm-${esc(r.id)}"><button class="small" data-gsave="${esc(r.id)}" data-max="${r.left}">차감하기</button><span class="muted" id="gx-${esc(r.id)}"></span></div>
  </div>`).join("") : '<p class="muted">학생 계정이 아직 없어요.</p>'}</div>
  <h2 style="margin-top:30px">선물 준 기록</h2>
  <div class="card">${(sp || []).length ? sp.map((x) => `<div class="ptrow"><span class="t"><b>${esc(nameOf[x.student_id] || "(지운 학생)")}</b> −${x.amount}점 ${x.memo ? "· " + esc(x.memo) : ""}<br><span class="muted">${esc(new Date(x.created_at).toLocaleString("ko-KR"))}</span></span><button class="small ghost" data-gdel="${esc(x.id)}">되돌리기</button></div>`).join("") : '<p class="muted">아직 없어요.</p>'}</div>`;
  bindTabs();
  app.querySelectorAll("[data-gift]").forEach((b) => (b.onclick = () => { const box = $("#gb-" + b.dataset.gift); box.hidden = !box.hidden; if (!box.hidden) $("#ga-" + b.dataset.gift).focus() }));
  app.querySelectorAll("[data-gsave]").forEach((b) => (b.onclick = async () => {
    const id = b.dataset.gsave, n = parseInt($("#ga-" + id).value, 10), m = $("#gx-" + id);
    if (!(n > 0) || n > +b.dataset.max) { m.textContent = `1~${b.dataset.max} 사이로 넣어 주세요.`; return }
    b.disabled = true;
    const { error } = await sb.from("point_spends").insert({ student_id: id, amount: n, memo: $("#gm-" + id).value.trim(), created_by: me.id });
    if (error) { m.textContent = "저장하지 못했어요."; b.disabled = false; return }
    pointsAdmin();
  }));
  app.querySelectorAll("[data-gdel]").forEach((b) => (b.onclick = async () => {
    if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = "정말 되돌릴까요?"; return }
    await sb.from("point_spends").delete().eq("id", b.dataset.gdel); pointsAdmin();
  }));
}
function studentsAdmin() {
  const shown = stuFilter === "" ? students : students.filter((x) => (stuFilter === "none" ? !x.klass : x.klass === stuFilter));
  app.innerHTML = `${tabs()}
  <h1>학생 계정</h1>
  <p class="muted">학생마다 아이디를 만들고, 비밀번호는 학원 출결번호(숫자 4자리)를 넣어 주세요. 학생은 집이나 학원에서 이 주소로 들어와 '학생' 탭에서 로그인해요.</p>
  <div class="card"><h3>학생 추가</h3>
    <div class="grid2"><div><label for="sn">이름</label><input id="sn" placeholder="예: 김하늘" autocomplete="off"></div>
    <div><label for="sid">아이디 (영어 소문자·숫자)</label><input id="sid" placeholder="예: haneul" autocapitalize="off" autocomplete="off"></div></div>
    <div class="grid2"><div><label for="spw">비밀번호 (출결번호 4자리)</label><input id="spw" inputmode="numeric" maxlength="4" placeholder="예: 0412" autocomplete="off"></div>
    <div><label for="sk">반</label><select id="sk"><option value="">반 미정</option>${KLASSES.map(([k, g]) => `<option value="${k}" ${stuFilter === k ? "selected" : ""}>${k}반 (${g})</option>`).join("")}</select></div></div>
    ${errMsg ? `<p class="err">${esc(errMsg)}</p>` : ""}
    <div class="btns"><button id="addS">추가하기</button></div>
    <p class="muted">출결번호가 바뀌면 아래 목록에서 '비밀번호 바꾸기'로 새 번호를 넣어 주세요.</p></div>
  <div class="kinds kfil">${[["", "전체"], ...KLASSES.map(([k]) => [k, k + "반"]), ["none", "반 미정"]].map(([v, n]) => `<button type="button" class="${stuFilter === v ? "on" : ""}" data-kf="${v}">${n} <small>${(v === "" ? students : students.filter((x) => (v === "none" ? !x.klass : x.klass === v))).length}</small></button>`).join("")}</div>
  <div class="card">${shown.length ? `<table><thead><tr><th>이름</th><th>반</th><th>아이디</th><th></th></tr></thead><tbody>${shown.map((s) => `<tr><td><b>${esc(s.name)}</b></td><td><select class="ksel" data-ks="${esc(s.id)}" aria-label="${esc(s.name)} 반"><option value="">미정</option>${KLASSES.map(([k]) => `<option ${s.klass === k ? "selected" : ""}>${k}</option>`).join("")}</select></td><td>${esc(s.login_id)}</td>
    <td style="text-align:right;white-space:nowrap"><button class="small" data-rep="${esc(s.id)}">📊 리포트</button> <button class="small ghost" data-pw="${esc(s.id)}">비밀번호 바꾸기</button> <button class="del" data-rs="${esc(s.id)}">삭제</button></td></tr>`).join("")}</tbody></table>` : `<p class="muted" style="margin:0">${students.length ? "이 반에는 아직 학생이 없어요." : "아직 학생이 없어요."}</p>`}</div>`;
  bindTabs();
  app.querySelectorAll("[data-kf]").forEach((b) => (b.onclick = () => { stuFilter = b.dataset.kf; studentsAdmin() }));
  app.querySelectorAll("[data-ks]").forEach((sel) => (sel.onchange = async () => {
    const s = students.find((x) => x.id === sel.dataset.ks), old = s.klass || ""; sel.disabled = true;
    try { await api("/api/students", "PATCH", { id: s.id, klass: sel.value }); s.klass = sel.value || null; errMsg = "" } catch (e) { sel.value = old; errMsg = e.message }
    studentsAdmin();
  }));
  $("#addS").onclick = async () => {
    const b = $("#addS"); b.disabled = true; errMsg = "";
    try { await api("/api/students", "POST", { name: $("#sn").value, loginId: $("#sid").value, password: $("#spw").value, klass: $("#sk").value }); await loadStudents() }
    catch (e) { errMsg = e.message }
    studentsAdmin(); $("#sn").focus();
  };
  app.querySelectorAll("[data-rep]").forEach((b) => (b.onclick = () => { reportFor = b.dataset.rep; teacherView(); scrollTo(0, 0) }));
  app.querySelectorAll("[data-pw]").forEach((b) => (b.onclick = () => {
    const box = document.createElement("span"); box.className = "pwbox";
    box.innerHTML = `<input inputmode="numeric" maxlength="4" placeholder="새 출결번호" aria-label="새 출결번호"><button class="small">저장</button>`;
    b.replaceWith(box); const inp = box.querySelector("input"), ok = box.querySelector("button"); inp.focus();
    ok.onclick = async () => {
      if (!/^\d{4}$/.test(inp.value)) { inp.focus(); ok.textContent = "숫자 4자리"; return }
      ok.disabled = true;
      try { await api("/api/students", "PATCH", { id: b.dataset.pw, password: inp.value }); box.textContent = "바꿨어요" }
      catch (e) { ok.disabled = false; ok.textContent = e.message }
    };
  }));
  app.querySelectorAll("[data-rs]").forEach((b) => (b.onclick = async () => {
    if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = "정말 삭제? (기록도 지워져요)"; return }
    try { await api("/api/students", "DELETE", { id: b.dataset.rs }); await loadStudents() } catch (e) { errMsg = e.message }
    studentsAdmin();
  }));
}
const RUB = [["topic", "주제", "topicW"], ["summary", "요약", "sum"], ["important", "중요한 점", "imp"], ["learned", "배운 점", "learn"]];
async function resultsView(id) {
  const set = sets.find((x) => x.id === id); if (!set) { resultsFor = null; return teacherView() }
  app.innerHTML = '<p class="muted"><span class="spin"></span>결과를 불러오는 중…</p>';
  const [{ data: rows }, { data: evs }] = await Promise.all([sb.from("progress").select("*").eq("set_id", id), sb.from("evals").select("*").eq("set_id", id)]);
  if (resultsFor !== id) return;
  const bySid = Object.fromEntries((rows || []).map((r) => [r.student_id, r]));
  const evBy = Object.fromEntries((evs || []).map((r) => [r.student_id, r]));
  const nv = set.vocab.length, nq = set.quiz.length;
  const ans = (t) => (t ? esc(t) : '<span class="muted">안 썼어요</span>');
  const when = (t) => esc(new Date(t).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "numeric", minute: "2-digit" }));
  const who = forSet(set), nSub = who.filter((s) => evBy[s.id]).length;
  app.innerHTML = `<div class="btns" style="margin:0 0 12px"><button class="small ghost" id="bk">← 세트 목록</button></div>
  <h1>${esc(set.title)}</h1><p class="muted">받은 학생: ${esc(whoLabel(set))} · 제출 ${nSub}/${who.length}명. 이름을 누르면 쓴 글과 AI 평가가 보여요. AI 평가는 참고용이니 코멘트를 고쳐 남겨 주세요.</p>
  ${isN(set) && rows?.length ? (() => { const tot = {}; rows.forEach((r) => { const sc = areaScore(set, r.state || {}); for (const a in sc) { const t = (tot[a] ||= [0, 0]); t[0] += sc[a][0]; t[1] += sc[a][1] } }); const l = areaLine(tot); return l ? `<div class="card"><h3>영역별 정답 (푼 학생 전체)</h3><p class="areas">${l}</p>${set.quiz.some((q) => q.type) ? `<p class="muted" style="margin:6px 0 0">${set.quiz.map((q, i) => { if (!q.type) return ""; let o = 0, n = 0; rows.forEach((r) => { const p = r.state?.q?.[i]; if (p == null) return; n++; if (shuffle([q.answer, ...q.wrong.filter(Boolean)], set.id + "q" + i)[p] === q.answer) o++ }); return n ? `${i + 1}번 ${TYPE_NAMES[q.type]} ${o}/${n}` : "" }).filter(Boolean).join(" · ")}</p>` : ""}</div>` : "" })() : ""}
  ${who.length ? `<div class="card">${who.map((s) => { const r = bySid[s.id], ev = evBy[s.id]; const st = r?.state || {}, it = ev?.result?.items || {};
    return `<details class="res"><summary><b>${esc(s.name)}</b><span>${ev ? `<span class="tag ok">제출 ${when(ev.submitted_at)}</span> ${isW(set) ? "문장" : isD(set) ? `토론${ev.result?.badge ? " " + esc(ev.result.badge) : ""}` : "글"} ${ev.total}/${ev.result?.max || 12} · ` : r ? '<span class="tag">푸는 중</span> ' : ""}${r ? `${Math.min(r.done_n, nSteps(set))}/${nSteps(set)}단계 · ${isW(set) ? `뜻 ${r.v_ok}/${nv}` : isD(set) ? (SIDES[st.side] ? SIDES[st.side] + " 입장" : "입장 안 고름") : `낱말 ${r.v_ok}/${nv} · 내용 ${r.q_ok}/${nq}`}` : '<span class="muted">아직 안 했어요</span>'}</span></summary>
    ${r && isW(set) ? set.vocab.map((v, i) => { const w = ev?.result?.words?.[i]; return `<div class="evrow"><p><b>${esc(v.word)}</b>${w ? ` <span class="sc s${w.score}">${w.score}/3</span>` : ""}${st.voice?.["s" + i] ? ' <span class="tag">🎤 말로</span>' : ""}<br>${ans(st.sent?.[i])}</p>${w?.comment ? `<p class="evc">AI: ${esc(w.comment)}</p>` : ""}</div>` }).join("") : ""}
    ${r && isD(set) ? `<div class="evrow"><p><b>주장</b> ${ans(st.claim)}<br><b>이유·근거</b> ${ans([st.r1, st.e1].filter(Boolean).join(" / "))} · ${ans([st.r2, st.e2].filter(Boolean).join(" / "))}<br><b>예상 반론 → 받아치기</b> ${ans(st.opp)} → ${ans(st.reb)}</p></div>
      ${(st.chat || []).length ? `<div class="chat small">${st.chat.map((m) => `<div class="bub ${m.who}"><span class="who">${m.who === "ai" ? "🤖 반박이" : "🙋 " + esc(s.name)}${m.v ? " 🎤" : ""}</span>${esc(m.text)}</div>`).join("")}</div>` : ""}
      ${DEBATE_RUBRIC.map((rb) => it[rb.key] ? `<div class="evrow"><p><b>${rb.name}</b> <span class="sc s${it[rb.key].score}">${it[rb.key].score}/3</span></p>${it[rb.key].comment ? `<p class="evc">AI: ${esc(it[rb.key].comment)}</p>` : ""}</div>` : "").join("")}` : ""}
    ${r && isN(set) && areaLine(areaScore(set, st)) ? `<p class="areas"><b>영역별</b> ${areaLine(areaScore(set, st))}</p>` : ""}
    ${r && isN(set) ? RUB.filter(([k, , f]) => k === "topic" || k === "summary" || it[k] || st[f]).map(([k, n, f]) => `<div class="evrow"><p><b>${n}</b>${it[k] ? ` <span class="sc s${it[k].score}">${it[k].score}/3</span>` : ""}<br>${ans(st[f])}</p>${it[k]?.comment ? `<p class="evc">AI: ${esc(it[k].comment)}</p>` : ""}</div>`).join("") : ""}
    ${ev ? `<p class="model"><b>학생에게 보인 말</b><br>👍 ${esc(ev.result?.praise)}<br>👉 ${esc(ev.result?.next)}</p>
      <label for="tn-${esc(s.id)}">선생님 코멘트 (학생에게도 보여요)</label><textarea id="tn-${esc(s.id)}" data-tn="${esc(s.id)}" style="min-height:80px">${esc(ev.teacher_note)}</textarea>
      <div class="btns" style="margin-top:8px"><button class="small" data-tns="${esc(s.id)}">코멘트 저장</button><span class="muted" id="tm-${esc(s.id)}"></span></div>` : ""}
    ${r ? `<p class="muted">마지막 기록: ${when(r.updated_at)}</p>` : ""}</details>` }).join("")}</div>`
    : '<p class="note">학생 계정이 아직 없어요. "학생 계정" 탭에서 먼저 만들어 주세요.</p>'}
  ${isD(set) ? `<details class="res" style="margin-top:18px"><summary><b>토론 채점 기준표 보기 (초안)</b></summary>${DEBATE_RUBRIC.map((r) => `<p><b>${esc(r.name)}</b><br>${[3, 2, 1].map((n) => `<span class="sc s${n}">${n}점</span> ${esc(r.levels[n])}`).join("<br>")}</p>`).join("")}</details>` : ""}
  ${!isN(set) ? "" : `<details class="res" style="margin-top:18px"><summary><b>채점 기준표 보기 (초안)</b></summary><p class="muted">주제·요약을 각각 1~3점으로 봐요(6점 만점). 맞춤법은 점수에 넣지 않아요. 기준을 바꾸고 싶으면 말씀해 주세요.</p>
    ${RUBRIC.map((r) => `<p><b>${esc(r.name)}</b><br>${[3, 2, 1].map((n) => `<span class="sc s${n}">${n}점</span> ${esc(r.levels[n])}`).join("<br>")}</p>`).join("")}</details>`}`;
  $("#bk").onclick = () => { resultsFor = null; teacherView() };
  app.querySelectorAll("[data-tns]").forEach((b) => (b.onclick = async () => {
    const sid = b.dataset.tns, v = $("#tn-" + sid).value, m = $("#tm-" + sid); b.disabled = true;
    const { error } = await sb.from("evals").update({ teacher_note: v, updated_at: new Date().toISOString() }).eq("set_id", id).eq("student_id", sid);
    m.textContent = error ? "저장하지 못했어요." : "저장했어요."; b.disabled = false;
  }));
}

// 영역별 맞힘: 낱말 단계는 V(어휘), 내용 문제는 유형 코드의 첫 글자. 유형이 없는 예전 문제는 F로 본다.
function areaScore(set, st) {
  const out = {}; const add = (a, ok) => { const x = (out[a] ||= [0, 0]); x[1]++; if (ok) x[0]++ };
  set.vocab.forEach((v, i) => { if (st.v?.[i] == null) return; add("V", shuffle([v.meaning, ...v.wrong.filter(Boolean)], set.id + "v" + i)[st.v[i]] === v.meaning) });
  set.quiz.forEach((q, i) => { if (st.q?.[i] == null) return; add(q.type?.[0] || "F", shuffle([q.answer, ...q.wrong.filter(Boolean)], set.id + "q" + i)[st.q[i]] === q.answer) });
  return out;
}
const areaLine = (sc) => Object.keys(AREAS).filter((a) => sc[a]).map((a) => { const [o, n] = sc[a], p = Math.round((o / n) * 100); return `<span class="area ${p >= 80 ? "hi" : p >= 50 ? "mid" : "lo"}">${AREAS[a]} ${o}/${n}</span>` }).join(" ");

/* ---------- 학생별 학습 리포트(2026-12-06) ---------- */
const HABITS = {
  notin: ["글에 없는 내용을 고름", "알고 있는 상식으로 답하는 습관이 보여요. 답을 고르기 전에 '지문 어디에 그렇게 쓰여 있지?' 하고 근거 문장을 찾아 밑줄 긋는 연습을 해요."],
  word: ["낱말만 같은 보기에 속음", "지문에 나온 낱말이 보이면 바로 고르는 편이에요. 보기 문장 전체의 뜻이 지문과 같은지 끝까지 확인해요."],
  opposite: ["반대로 읽음", "'맞는 것/맞지 않는 것'을 헷갈리거나 내용을 거꾸로 이해했어요. 발문을 끝까지 읽고 '않는'에 동그라미 치는 습관을 들여요."],
  partial: ["일부만 맞는 보기를 고름", "앞부분만 맞으면 고르는 편이에요. 보기의 뒷부분까지 지문과 맞는지 확인해요."],
};
const pct = (o, n) => (n ? Math.round((o / n) * 100) : 0);
const ymdK = (t) => ymd(new Date(t));
async function reportView(sid) {
  const stu = students.find((x) => x.id === sid); if (!stu) { reportFor = null; return teacherView() }
  app.innerHTML = '<p class="muted"><span class="spin"></span>리포트를 모으는 중…</p>';
  const [{ data: rows }, { data: evs }] = await Promise.all([sb.from("progress").select("set_id,state,updated_at,done_n").eq("student_id", sid), sb.from("evals").select("set_id,total,result,submitted_at,teacher_note").eq("student_id", sid)]);
  if (reportFor !== sid) return;
  const since = reportDays ? Date.now() - reportDays * 864e5 : 0;
  const setBy = Object.fromEntries(sets.map((x) => [x.id, x]));
  const evBy = Object.fromEntries((evs || []).map((e) => [e.set_id, e]));
  const done = (rows || []).filter((r) => setBy[r.set_id] && new Date(r.updated_at).getTime() >= since).sort((a, b) => a.updated_at.localeCompare(b.updated_at));
  const mine = sets.filter((x) => (!x.assignees || x.assignees.includes(sid)) && x.published && assignedOf(x) <= today() && new Date(assignedOf(x) + "T23:59:59+09:00").getTime() >= since);
  const subs = mine.filter((x) => evBy[x.id]), onT = subs.filter((x) => !x.due || new Date(evBy[x.id].submitted_at) <= new Date(x.due + "T23:59:59+09:00"));
  // 영역·유형·오답 습관·낱말
  const area = {}, type = {}, habit = {}, missed = []; let wrongN = 0;
  const add = (o, k, ok) => { const x = (o[k] ||= [0, 0]); x[1]++; if (ok) x[0]++ };
  for (const r of done) {
    const set = setBy[r.set_id], st = r.state || {};
    if (isD(set)) continue;
    set.vocab.forEach((v, i) => { const p = st.v?.[i]; if (p == null) return; const ok = shuffle([v.meaning, ...v.wrong.filter(Boolean)], set.id + "v" + i)[p] === v.meaning; add(area, "V", ok); if (!ok) missed.push(v.word) });
    set.quiz.forEach((q, i) => { const p = st.q?.[i]; if (p == null) return; const opts = shuffle([q.answer, ...q.wrong.filter(Boolean)], set.id + "q" + i), ok = opts[p] === q.answer;
      add(area, q.type?.[0] || "F", ok); if (q.type) add(type, q.type, ok);
      if (!ok) { wrongN++; const j = q.wrong.indexOf(opts[p]), k = q.wrongKind?.[j]; if (HABITS[k] && q.type !== "C2") habit[k] = (habit[k] || 0) + 1 } });
  }
  const areaKeys = Object.keys(AREAS).filter((a) => area[a]);
  const weak = Object.entries(type).filter(([, [, n]]) => n >= 2).map(([k, [o, n]]) => [k, o, n, pct(o, n)]).sort((a, b) => a[3] - b[3] || b[2] - a[2]).filter((x) => x[3] < 80).slice(0, 3);
  const habitTop = Object.entries(habit).sort((a, b) => b[1] - a[1]);
  // 서술형·낱말 문장·토론 점수 추이
  const trend = done.map((r) => ({ set: setBy[r.set_id], ev: evBy[r.set_id] })).filter((x) => x.ev);
  const items = {}; trend.filter((x) => isN(x.set)).forEach((x) => RUB.forEach(([k]) => { const sc = x.ev.result?.items?.[k]?.score; if (sc) add(items, k, 0), (items[k][0] += sc) }));
  const badges = trend.filter((x) => isD(x.set) && x.ev.result?.badge).map((x) => x.ev.result.badge);
  // 다음에 할 일(규칙 기반)
  const tips = [];
  const lowA = areaKeys.map((a) => [a, pct(...area[a]), area[a][1]]).filter((x) => x[2] >= 3).sort((a, b) => a[1] - b[1])[0];
  if (lowA && lowA[1] < 70) tips.push(`<b>${AREAS[lowA[0]]}</b> 영역이 가장 약해요(${lowA[1]}%). 다음 세트에서 이 영역 문제를 조금 늘려 볼게요.`);
  if (habitTop[0] && habitTop[0][1] >= 2) tips.push(`<b>${HABITS[habitTop[0][0]][0]}</b>: ${HABITS[habitTop[0][0]][1]}`);
  if (weak[0]) tips.push(`<b>${TYPE_NAMES[weak[0][0]]}</b> 문제를 자주 틀려요(${weak[0][1]}/${weak[0][2]}).`);
  if (mine.length && subs.length < mine.length) tips.push(`받은 숙제 ${mine.length}개 중 ${mine.length - subs.length}개를 아직 내지 않았어요.`);
  if (!tips.length && done.length) tips.push("고르게 잘하고 있어요. 지문 길이나 학년 단계를 한 단계 올려 봐도 좋아요.");
  const bar = (label, o, n) => { const p = pct(o, n); return `<div class="rbar"><span class="rl">${label}</span><span class="rt"><i class="${p >= 80 ? "hi" : p >= 50 ? "mid" : "lo"}" style="width:${Math.max(p, 2)}%"></i></span><span class="rv">${p}% <small>${o}/${n}</small></span></div>` };
  const period = reportDays ? `최근 ${reportDays / 7}주` : "전체 기간";
  app.innerHTML = `<div class="btns noprint" style="margin:0 0 12px"><button class="small ghost" id="bk">← 학생 목록</button>
    <select id="rd" class="small" style="width:auto">${[[0, "전체 기간"], [28, "최근 4주"], [56, "최근 8주"]].map(([d, l]) => `<option value="${d}" ${d === reportDays ? "selected" : ""}>${l}</option>`).join("")}</select>
    <button class="small" id="pr">🖨️ 인쇄·PDF 저장</button></div>
  <section class="report">
  <div class="rhead"><img src="/brand/eum-wordmark.png" alt="이음과지음학원"><div><h1>${esc(stu.name)} 학습 리포트</h1><p class="muted">COGITO 문해력 · ${period} · ${today().replace(/-/g, ".")} 기준</p></div></div>
  ${!done.length ? '<div class="card note"><p>이 기간에 푼 숙제가 아직 없어요.</p></div>' : `
  <div class="card"><div class="kpis">
    <div><span class="muted">받은 숙제</span><b>${mine.length}</b></div>
    <div><span class="muted">제출</span><b>${subs.length}</b></div>
    <div><span class="muted">마감 지킴</span><b>${subs.length ? pct(onT.length, subs.length) + "%" : "-"}</b></div>
    <div><span class="muted">푼 문제</span><b>${areaKeys.reduce((a, k) => a + area[k][1], 0)}</b></div></div></div>
  <div class="card"><h3>영역별 정답률</h3><p class="muted">낱말 뜻·내용 확인 문제를 5영역으로 묶었어요. 80% 이상이면 초록, 50% 아래면 빨강이에요.</p>
    ${areaKeys.length ? areaKeys.map((a) => bar(AREAS[a], ...area[a])).join("") : '<p class="muted">객관식 문제를 푼 기록이 없어요.</p>'}</div>
  <div class="grid2">
    <div class="card"><h3>더 연습할 유형</h3>${weak.length ? `<ol class="rlist">${weak.map(([k, o, n]) => `<li><b>${TYPE_NAMES[k]}</b> <span class="muted">${o}/${n}</span></li>`).join("")}</ol>` : '<p class="muted">2번 이상 나온 유형 중 80% 아래인 것이 없어요. 👍</p>'}</div>
    <div class="card"><h3>오답 습관</h3>${habitTop.length ? `<ul class="rlist">${habitTop.map(([k, n]) => `<li>${HABITS[k][0]} <span class="muted">${n}번</span></li>`).join("")}</ul>` : `<p class="muted">${wrongN ? "아직 습관을 판단할 만큼 쌓이지 않았어요." : "틀린 문제가 없어요."}</p>`}</div>
  </div>
  ${Object.keys(items).length ? `<div class="card"><h3>생각 쓰기 (평균 점수, 3점 만점)</h3>${RUB.filter(([k]) => items[k]).map(([k, n]) => { const [t, c] = items[k]; return bar(n, t, c * 3).replace(/<small>.*?<\/small>/, `<small>평균 ${(t / c).toFixed(1)}점</small>`) }).join("")}</div>` : ""}
  ${trend.length ? `<div class="card"><h3>숙제별 점수</h3><table class="rtab"><thead><tr><th>날짜</th><th>숙제</th><th>점수</th></tr></thead><tbody>${trend.map((x) => `<tr><td>${md(ymdK(x.ev.submitted_at))}</td><td>${kindOf(x.set).icon} ${esc(x.set.title)}</td><td><b>${x.ev.total}</b>/${x.ev.result?.max || 12}${x.ev.result?.badge ? " " + esc(x.ev.result.badge) : ""}</td></tr>`).join("")}</tbody></table></div>` : ""}
  ${missed.length ? `<div class="card"><h3>다시 볼 낱말</h3><p>${[...new Set(missed)].map((w) => `<span class="tag">${esc(w)}</span>`).join(" ")}</p></div>` : ""}
  ${badges.length ? `<div class="card"><h3>토론 배지</h3><p>${badges.map((b) => `<span class="badge">${esc(b)}</span>`).join(" ")}</p></div>` : ""}
  <div class="card fbx"><h3>다음에 할 일</h3><ul class="rlist">${tips.map((t) => `<li>${t}</li>`).join("")}</ul>
    <label for="rnote" class="noprint">선생님 한마디 (인쇄에 함께 나와요, 저장되지 않아요)</label><textarea id="rnote" placeholder="예: 요즘 근거를 찾아 쓰는 힘이 좋아졌어요."></textarea><p class="printonly" id="rnoteP"></p></div>`}
  </section>`;
  $("#bk").onclick = () => { reportFor = null; teacherView() };
  $("#rd").onchange = (e) => { reportDays = +e.target.value; reportView(sid) };
  $("#pr").onclick = () => { const n = $("#rnote"); if (n) $("#rnoteP").textContent = n.value ? "선생님 한마디: " + n.value : ""; print() };
}

/* ---------- 학생 ---------- */
function studentNav() {
  topNav.innerHTML = `<span class="who">${esc(me.name)}</span><button class="small ghost" id="home2">목록</button> <button class="small ghost" id="out">나가기</button>`;
  $("#home2").onclick = goHome; $("#out").onclick = logout;
}
async function studentHome() {
  studentNav();
  const [{ data: rows }, { data: evs }] = await Promise.all([
    sb.from("progress").select("set_id,done_n").eq("student_id", me.id),
    sb.from("evals").select("set_id,total,submitted_at").eq("student_id", me.id)]);
  const { data: sp } = await sb.from("point_spends").select("amount,memo,created_at").eq("student_id", me.id);
  const evBy = Object.fromEntries((evs || []).map((e) => [e.set_id, e]));
  const setBy = Object.fromEntries(sets.map((x) => [x.id, x]));
  const earned = (evs || []).reduce((a, e) => a + (setBy[e.set_id] ? pointsFor(e, setBy[e.set_id]).sum : 0), 0);
  const spent = (sp || []).reduce((a, x) => a + x.amount, 0);
  const p = Object.fromEntries((rows || []).map((r) => [r.set_id, r]));
  const sent = new Set((evs || []).map((r) => r.set_id));
  const t = today(), vis = sets.filter((s) => assignedOf(s) <= t);
  const isDone = (s) => sent.has(s.id) || (p[s.id]?.done_n ?? 0) >= nSteps(s);
  const todo = vis.filter((s) => !isDone(s)).sort((a, b) => (a.due || "9999").localeCompare(b.due || "9999") || assignedOf(b).localeCompare(assignedOf(a)));
  const done = vis.filter(isDone);
  const card = (s, d) => { const r = p[s.id], fresh = !r && !d;
    return `<button class="choice art hw${d ? " fin" : ""}" data-s="${esc(s.id)}"><span class="hwt"><span class="kicon" title="${esc(kindOf(s).name)}">${kindOf(s).icon}</span>${fresh ? '<span class="tag new">새 숙제</span>' : ""}${d ? "" : dueTag(s.due)}<b>${esc(s.title || "제목 없음")}</b></span>
      <span class="muted">${md(assignedOf(s))} 내줌${s.due ? ` · ${md(s.due)}까지` : ""} · ${d ? `제출했어요 ✓${POINTS_ON && evBy[s.id] ? ` · <b class="ptplus">+${pointsFor(evBy[s.id], s).sum}점</b>` : ""}` : r ? `${Math.min(r.done_n, nSteps(s))}/${nSteps(s)}단계 했어요` : "아직 안 했어요"}</span></button>` };
  const recent = done.slice(0, 5), old = done.slice(5);
  app.innerHTML = `<h1>${esc(me.name)}, 반가워요!</h1>
  ${POINTS_ON ? `<div class="ptbox"><span>⭐ 내 포인트</span><b>${earned - spent}<small>점</small></b><span class="muted">모은 ${earned} · 선물로 쓴 ${spent}</span></div>` : ""}
  <h2 class="hwh">해야 할 숙제 <span class="cnt">${todo.length}</span></h2>
  ${todo.length ? todo.map((s) => card(s, 0)).join("") : '<p class="note">해야 할 숙제를 다 했어요. 잘했어요! 🎉</p>'}
  ${done.length ? `<details class="hwd"${todo.length ? "" : " open"}><summary>다 한 숙제 <span class="cnt">${done.length}</span></summary>
    ${recent.map((s) => card(s, 1)).join("")}
    ${old.length ? `<details class="hwd sub"><summary>지난 숙제 ${old.length}개 더 보기</summary>${old.map((s) => card(s, 1)).join("")}</details>` : ""}</details>` : ""}`;
  app.querySelectorAll("[data-s]").forEach((b) => (b.onclick = () => (location.hash = "s-" + b.dataset.s)));
}
// 중요한 점·배운 점 단계는 뺌(2026-12-06 코모: 과하고 문해력이 부족한 아이에게 어려움). 예전 답·평가는 결과 화면에서 그대로 보임.
const STEPS = ["기사 읽기", "낱말", "내용 확인", "주제", "요약", "끝"];
const BSTEPS = ["글 읽기", ...STEPS.slice(1)];
// 책 지문 세트는 화면 문구의 '기사'를 '글'로(조사까지 맞춤). 지문 본문에는 쓰지 않는다.
const toGeul = (h) => h.replace(/기사는/g, "글은").replace(/기사를/g, "글을").replace(/기사가/g, "글이").replace(/기사와/g, "글과").replace(/기사/g, "글");
async function studentView(set, preview) {
  const live = !preview && me.role === "student";
  const blank = { step: 0, v: {}, q: {}, topicW: "", topicC: null, sum: "", sumChk: {}, imp: "", impShown: false, learn: "", sent: {}, side: "", first: "", claim: "", r1: "", e1: "", r2: "", e2: "", opp: "", reb: "", speech: "", chat: [], msg: "", done: {} };
  const W = isW(set), D = isD(set), STP = W ? WSTEPS : D ? DSTEPS : isB(set) ? BSTEPS : STEPS, LAST = STP.length - 1, SUB = LAST - 1;
  let aiBusy = false, aiErr = "", qBusy = false, qErr = "";
  const key = "mhd-ans-" + me.id + "-" + set.id;
  let st = preview ? null : LS.get(key, null);
  if (live) {
    app.innerHTML = '<p class="muted"><span class="spin"></span>불러오는 중…</p>';
    const { data: r } = await sb.from("progress").select("state,updated_at").eq("student_id", me.id).eq("set_id", set.id).maybeSingle();
    if (r?.state && (!st || Date.parse(r.updated_at) > (st._t || 0))) st = r.state;
  }
  st = { ...blank, ...(st || {}) };
  if (st.step > LAST) st.step = LAST;
  let tmr = null, writing = false, again = false, saveErr = false;
  const push = async () => {
    if (writing) { again = true; return } writing = true;
    const sc = scores(set, st);
    const { error } = await sb.from("progress").upsert({ student_id: me.id, set_id: set.id, state: st, v_ok: sc.vOk, q_ok: sc.qOk, done_n: sc.doneN, updated_at: new Date().toISOString() });
    saveErr = !!error; const n = $("#saveNote"); if (n) n.hidden = !saveErr;
    writing = false; if (again) { again = false; push() }
  };
  let evalBusy = false, evalErr = "", fb = null, note = "", ev = null;
  const loadEv = async () => { const { data } = await sb.from("evals").select("result,teacher_note,total,submitted_at").eq("student_id", me.id).eq("set_id", set.id).maybeSingle(); ev = data; if (data) { fb = data.result; note = data.teacher_note } };
  const submit = async () => {
    evalBusy = true; evalErr = ""; draw();
    clearTimeout(tmr); await push();
    try { const r = await api("/api/evaluate", "POST", { setId: set.id }); fb = r; st.submitted = Date.now(); save(); await loadEv() }
    catch (e) { evalErr = e.message }
    evalBusy = false; if (st.step === LAST) draw();
  };
  if (live) await loadEv();
  const save = () => { if (preview) return; st._t = Date.now(); LS.set(key, st); if (live) { clearTimeout(tmr); tmr = setTimeout(push, 1200) } };

  if (preview) { topNav.innerHTML = `<button class="small ghost" id="back">${preview === true ? "고치기로 돌아가기" : "세트 목록으로"}</button>`; $("#back").onclick = () => (preview === true ? editorView() : teacherView()) }
  else studentNav();

  const marked = () => { let h = esc(set.article); const ws = set.vocab.map((v) => v.word).filter(Boolean).sort((a, b) => b.length - a.length);
    for (const w of ws) { const e = esc(w); h = h.split(e).join("\u0000" + e + "\u0001") } return h.replace(/\u0000/g, "<mark>").replace(/\u0001/g, "</mark>") };
  const mcq = (id, opts, answer, picked, explain, why) => opts.map((o, i) => {
    let cls = "choice"; if (picked != null) { if (o === answer) cls += " ok"; else if (i === picked) cls += " no" }
    return `<button class="${cls}" data-c="${id}" data-i="${i}" ${picked != null ? "disabled" : ""}>${esc(o)}</button>` }).join("") +
    (picked != null ? `<div class="fb ${opts[picked] === answer ? "ok" : "no"}">${opts[picked] === answer ? "맞았어요!" : `아쉬워요. 초록색이 정답이에요.${why?.[opts[picked]] ? `<br>❓ 내가 고른 답: ${esc(why[opts[picked]])}` : ""}<br>`}${explain ? " " + esc(explain) : ""}</div>` : "");
  /* 🎤 말로 답하기: 브라우저 내장 음성 인식(무료, 녹음 파일은 저장하지 않고 글자만 남김) */
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const MIC = isD(set) ? { dfirst: "first", dclaim: "claim", dr1: "r1", de1: "e1", dr2: "r2", de2: "e2", dopp: "opp", dreb: "reb", dsp: "speech", dmsg: "msg" } : { tw: "topicW", sm: "sum", im: "imp", le: "learn" };
  const micIds = () => [...Object.keys(MIC), ...(W ? set.vocab.map((_, i) => "sn" + i) : [])];
  const setAns = (id, val) => { if (MIC[id]) { st[MIC[id]] = val; st.voice = { ...(st.voice || {}), [MIC[id]]: 1 } } else { const i = +id.slice(2); st.sent = { ...st.sent, [i]: val }; st.voice = { ...(st.voice || {}), ["s" + i]: 1 } } };
  let rec = null, recId = null, micMsg = "";
  const stopMic = () => { if (rec) { const r = rec; rec = null; recId = null; try { r.stop() } catch {} } };
  const startMic = (id) => {
    stopMic(); micMsg = "";
    const r = new SR(); r.lang = "ko-KR"; r.continuous = true; r.interimResults = true;
    const ta0 = $("#" + id), base0 = ta0.value; let base = base0 && !/\s$/.test(base0) ? base0 + " " : base0, fin = "";
    r.onresult = (e) => {
      let interim = ""; for (let i = e.resultIndex; i < e.results.length; i++) { const t = e.results[i][0].transcript; if (e.results[i].isFinal) fin += t.trim() + " "; else interim += t }
      const ta = $("#" + id); if (!ta) return;
      ta.value = (base + fin + interim).replace(/\s+$/, interim ? "" : " ").trimStart();
      setAns(id, ta.value.trim()); save();
      ta.dispatchEvent(new Event("input"));
    };
    r.onerror = (e) => { micMsg = e.error === "not-allowed" || e.error === "service-not-allowed" ? "마이크를 쓸 수 있게 허락해 주세요. (주소창 옆 자물쇠 → 마이크 허용)" : e.error === "no-speech" ? "소리가 들리지 않았어요. 다시 눌러 말해 보세요." : "음성 인식이 잠깐 멈췄어요. 다시 눌러 주세요."; };
    r.onend = () => { if (rec === r) { rec = null; recId = null } attachMics() };
    rec = r; recId = id; r.start(); attachMics();
  };
  const attachMics = () => {
    micIds().forEach((id) => {
      const ta = $("#" + id); if (!ta) return;
      let box = ta.nextElementSibling?.classList?.contains("micbox") ? ta.nextElementSibling : null;
      if (!box) { box = document.createElement("div"); box.className = "micbox"; ta.after(box) }
      if (!SR) { box.innerHTML = '<span class="muted">🎤 이 브라우저에서는 말로 답하기를 쓸 수 없어요. 크롬이나 사파리로 열어 보세요.</span>'; return }
      const on = recId === id;
      box.innerHTML = `<button type="button" class="mic${on ? " on" : ""}">${on ? "■ 그만 말하기" : "🎤 말로 답하기"}</button><span class="muted">${on ? "듣고 있어요… 또박또박 말해 보세요." : micMsg && !rec ? esc(micMsg) : "말한 내용이 글로 바뀌어요. 바뀐 글은 고칠 수 있어요."}</span>`;
      box.querySelector("button").onclick = () => (on ? stopMic() : startMic(id));
    });
  };
  const draw = () => {
    const y0 = scrollY;
    const s = st.step, doneN = Object.keys(st.done).length;
    let body = "";
    if (W) {
      const has = (i) => { const w = set.vocab[i].word.replace(/다$/, ""); return (st.sent[i] || "").replace(/\s/g, "").includes(w.replace(/\s/g, "")) };
      if (s === 0) body = `<h2>${esc(set.title)}</h2><p class="muted">오늘 익힐 낱말이에요. 하나씩 소리 내어 읽어 보세요.</p><div class="wgrid">${set.vocab.map((v) => `<div class="card wcard"><span class="word">${esc(v.word)}</span>${v.hanja ? `<span class="hanja">${esc(v.hanja)}</span>` : ""}</div>`).join("")}</div>${set.source ? `<p class="muted">교재: ${esc(set.source)}</p>` : ""}`;
      if (s === 2) body = `<h2>문장 말하기</h2><p class="muted">🎤를 누르고 낱말이 들어간 문장을 말해 보세요. 말한 문장은 고칠 수 있어요.</p>` + set.vocab.map((v, i) => `<div class="card"><span class="word">${esc(v.word)}</span>${v.hanja ? `<span class="hanja">${esc(v.hanja)}</span>` : ""}
        <p style="margin:6px 0">‘${esc(v.word)}’ 낱말을 넣어 문장을 만들어 말해 보세요.${v.hint ? ` <span class="muted">${esc(v.hint)}</span>` : ""}</p>
        <textarea id="sn${i}" data-sn="${i}" style="min-height:70px" placeholder="예: …">${esc(st.sent[i] || "")}</textarea>
        <p class="muted wchk" id="wc${i}">${st.sent[i] ? (has(i) ? "✓ 낱말이 들어 있어요." : "⚠ 낱말이 들어갔는지 확인해 보세요.") : ""}</p>
        ${st.sent[i] && v.example ? `<details class="orig"><summary>예문 보기</summary><p class="model">${esc(v.example)}</p></details>` : ""}</div>`).join("");
      if (s === LAST) {
        const vOk = scores(set, st).vOk, ws = ev?.result?.words || [];
        const fbBox = !live ? "" : evalBusy ? '<div class="card fbx"><span class="spin"></span>선생님께 제출하고 있어요…</div>'
          : evalErr ? `<div class="card fbx"><p class="err">${esc(evalErr)}</p><div class="btns"><button id="resub">다시 제출하기</button></div></div>`
          : fb ? `<div class="card fbx"><h3>📝 선생님께 제출했어요</h3><p>👍 ${esc(fb.praise)}</p><p>👉 ${esc(fb.next)}</p>${note ? `<p class="model"><b>선생님 한마디</b><br>${esc(note)}</p>` : ""}</div>`
          : st.done[SUB] ? '<div class="card fbx"><p>아직 제출하지 않았어요.</p><div class="btns"><button id="resub">제출하기</button></div></div>' : "";
        body = fbBox + `<h2>오늘 낱말 복습 끝!</h2><div class="card"><span class="muted">뜻 찾기</span><br><span class="big">${vOk}/${set.vocab.length}</span></div>
        <div class="card"><h3>내가 만든 문장</h3>${set.vocab.map((v, i) => `<p><b>${esc(v.word)}</b>${ws[i] ? ` <span class="sc s${ws[i].score}">${"⭐".repeat(ws[i].score)}</span>` : ""}<br>${esc(st.sent[i] || "") || '<span class="muted">아직 안 했어요</span>'}</p>`).join("")}</div>
        ${live ? "" : '<p class="note">미리 보기라 저장·제출되지 않아요.</p>'}<div class="btns"><button class="ghost" id="reset">처음부터 다시 하기</button></div>`;
      }
    }
    if (D) {
      const ta = (id, k, ph, h = 70) => `<textarea id="${id}" data-dk="${k}" style="min-height:${h}px" placeholder="${esc(ph)}">${esc(st[k] || "")}</textarea>`;
      const sideName = SIDES[st.side] || "", other = SIDES[st.side === "pro" ? "con" : "pro"] || "";
      const helps = (st.side === "pro" ? set.proHelp : st.side === "con" ? set.conHelp : []) || [];
      const motionBox = `<div class="motion"><span>🗣️ 오늘의 논제</span><b>${esc(set.motion)}</b>${sideName ? `<em class="side ${st.side}">나는 ${sideName}</em>` : ""}</div>`;
      if (s === 0) body = `<h2>${esc(set.title)}</h2>${motionBox}<div class="clip">${esc(set.article).replace(/\n/g, "<br>")}${set.source ? `<span class="src">출처: ${esc(set.source)}</span>` : ""}</div>
        ${(set.terms || []).length ? `<div class="card"><h3>알아 둘 낱말</h3>${set.terms.map((t) => `<p><b>${esc(t.word)}</b> ${esc(t.meaning)}</p>`).join("")}</div>` : ""}`;
      if (s === 1) body = `<h2>입장 고르기</h2>${motionBox}<div class="sides"><button class="sidebtn pro ${st.side === "pro" ? "on" : ""}" data-side="pro" ${st.chat.length ? "disabled" : ""}>👍 찬성<small>논제에 찬성해요</small></button><button class="sidebtn con ${st.side === "con" ? "on" : ""}" data-side="con" ${st.chat.length ? "disabled" : ""}>👎 반대<small>논제에 반대해요</small></button></div>
        ${st.chat.length ? '<p class="muted">AI와 토론을 시작해서 입장을 바꿀 수 없어요.</p>' : ""}
        ${st.side ? `<div class="card"><h3>왜 ${sideName}인가요? 처음 생각을 한두 문장으로 말해 보세요.</h3>${ta("dfirst", "first", "나는 ~라고 생각해요. 왜냐하면 …")}</div>` : '<p class="muted">찬성과 반대 중 하나를 골라요. 정답은 없어요. 까닭을 잘 말하는 것이 중요해요.</p>'}`;
      if (s >= 2 && s <= 5 && !st.side) body = `<h2>${STP[s]}</h2><p class="note">먼저 '2. 입장 고르기'에서 찬성이나 반대를 골라 주세요.</p>`;
      const factCard = (f, key) => `<div class="fact ${f.side}"><b>${f.side === "pro" ? "👍" : "👎"} ${esc(f.title || "")}</b><p>${esc(f.fact || f.a)}</p>${(f.sources || (f.url ? [f] : [])).map((x) => `<a href="${esc(x.url)}" target="_blank" rel="noopener noreferrer">📎 ${esc(x.source)}</a>`).join(" ")}
</div>`; // '근거에 넣기' 버튼은 뺌(12-06 코모: 아이들이 생각 없이 눌러 버릴 수 있음). 읽고 자기 말로 쓰게 한다.
      const facts = set.facts || [], mine = facts.filter((f) => f.side === st.side), theirs = facts.filter((f) => f.side !== st.side);
      const qa = st.qa || [];
      const boxHtml = (focusOther) => `<div class="card"><h3>📚 자료 상자</h3><p class="muted">믿을 만한 곳에서 모은 자료예요. 읽어 보고, 근거로 쓸 내용은 <b>내 말로 바꿔서</b> 적어요. 어디서 봤는지(출처)도 함께 적으면 더 믿음직해요.</p>
        ${facts.length ? `${(focusOther ? theirs : mine).map((f) => factCard(f, "f" + facts.indexOf(f))).join("")}
        ${(focusOther ? mine : theirs).length ? `<details class="orig"><summary>${focusOther ? "내 쪽" : "상대 쪽"} 자료도 보기</summary>${(focusOther ? mine : theirs).map((f) => factCard(f, "f" + facts.indexOf(f))).join("")}</details>` : ""}` : '<p class="muted">이 토론에는 자료 상자가 없어요.</p>'}</div>
        <div class="card"><h3>🔎 질문 도우미</h3><p class="muted">궁금한 것을 물어보면 어린이 신문·공공기관·백과사전에서 찾아 알려 줘요. <b>${Math.max(0, 5 - qa.length)}번</b> 더 물어볼 수 있어요.</p>
          ${qa.map((x, i) => `<div class="qa"><p class="q">🙋 ${esc(x.q)}</p>${factCard({ side: st.side, title: "", a: x.a, sources: x.sources }, "q" + i)}</div>`).join("")}
          ${qBusy ? '<p><span class="spin"></span>찾아보는 중… (10~30초)</p>' : qa.length < 5 ? `<div class="askrow"><input id="dq" maxlength="200" placeholder="예: 초등학생은 하루에 휴대전화를 얼마나 쓸까?"><button id="dAsk">물어보기</button></div>` : ""}
          ${qErr ? `<p class="err">${esc(qErr)}</p>` : ""}</div>`;
      if (s >= 2 && s <= 5 && !st.side) {}
      else if (s === 2) body = `<h2>주장 세우기</h2>${motionBox}
        <div class="card tip"><b>주장 → 이유 → 근거</b><br>주장은 내 생각 한 문장, 이유는 '왜냐하면', 근거는 이유가 맞다는 증거(지문 속 사실이나 내 경험)예요.</div>
        ${helps.length ? `<div class="card"><h3>💡 생각 도우미</h3>${helps.map((h) => `<p>· ${esc(h)}</p>`).join("")}</div>` : ""}
        <div class="card"><h3>내 주장</h3>${ta("dclaim", "claim", `나는 '${(set.motion || "").replace(/[.。]\s*$/, "")}'에 ${sideName}합니다.`, 60)}</div>
        <div class="card"><h3>이유 1</h3>${ta("dr1", "r1", "왜냐하면 …", 60)}<label style="margin-top:8px">근거 1 (지문 속 사실이나 내 경험)</label>${ta("de1", "e1", "예를 들어 …", 60)}</div>
        <div class="card"><h3>이유 2</h3>${ta("dr2", "r2", "또 …", 60)}<label style="margin-top:8px">근거 2</label>${ta("de2", "e2", "실제로 …", 60)}</div>${boxHtml(false)}`;
      else if (s === 3) body = `<h2>상대 생각해 보기</h2>${motionBox}
        <div class="card tip">토론을 잘하는 친구는 상대가 할 말을 미리 생각해요. ${other} 쪽 친구라면 내 주장에 뭐라고 할까요?</div>
        <div class="card"><h3>${other} 쪽이 할 것 같은 말</h3>${ta("dopp", "opp", `${other} 쪽은 "…"라고 할 것 같아요.`)}</div>
        <div class="card"><h3>나는 이렇게 받아칠래요</h3>${ta("dreb", "reb", "~라고 할 수 있지만, ~이기 때문에 ~입니다.")}</div>${boxHtml(true)}`;
      else if (s === 4) body = `<h2>주장 펼치기</h2>${motionBox}
        <div class="card"><h3>내가 정리한 것</h3><p><b>주장</b> ${esc(st.claim) || '<span class="muted">아직 없어요</span>'}</p><p><b>이유 1</b> ${esc(st.r1)} <span class="muted">${esc(st.e1)}</span></p><p><b>이유 2</b> ${esc(st.r2)} <span class="muted">${esc(st.e2)}</span></p></div>
        <div class="card"><h3>🎤 1분 동안 내 주장을 말해 보세요</h3><p class="muted">"저는 ~에 ${sideName}합니다. 첫째, … 둘째, … 그래서 ~해야 합니다." 순서로 말하면 좋아요.</p>
        <div class="btns" style="margin:0 0 8px"><button class="small ghost" id="fillSp">정리한 것 불러오기</button></div>${ta("dsp", "speech", "저는 …", 140)}</div>`;
      else if (s === 5) {
        const aiN = st.chat.filter((m) => m.who === "ai").length, over = aiN >= AI_TURNS;
        const lab = aiN <= 2 ? ["", "반론하기: 반박이의 말에 답해 보세요", "반론하기: 한 번 더 받아쳐 보세요"][aiN] : "주장 다지기: 토론 내용을 모아 내 주장을 다시 말해 보세요";
        body = `<h2>AI와 토론하기</h2>${motionBox}
          <div class="chat">${st.chat.map((m) => `<div class="bub ${m.who}"><span class="who">${m.who === "ai" ? `🤖 반박이 (${other})` : `🙋 나 (${sideName})`}</span>${esc(m.text)}</div>`).join("")}
          ${aiBusy ? '<div class="bub ai"><span class="who">🤖 반박이</span><span class="spin"></span>생각하는 중…</div>' : ""}</div>
          ${aiErr ? `<p class="err">${esc(aiErr)}</p>` : ""}
          ${preview === true ? '<p class="note">저장한 뒤 세트 목록의 \'미리 보기\'에서 AI 토론을 해 볼 수 있어요.</p>'
            : !st.chat.length ? `<div class="card"><p>반박이는 <b>${other}</b> 쪽이에요. 내가 정리한 주장 펼치기로 토론을 시작해요. 반박이가 질문하면 답하고, 마지막엔 주장 다지기로 마무리해요.</p><div class="btns"><button id="dStart" ${aiBusy || !(st.speech || st.claim).trim() ? "disabled" : ""}>🔔 토론 시작하기</button></div>${(st.speech || st.claim).trim() ? "" : '<p class="muted">먼저 \'5. 주장 펼치기\'를 해 주세요.</p>'}</div>`
            : over ? '<p class="note">🎉 토론이 끝났어요! \'다음\'을 눌러 선생님께 제출해요.</p>'
            : st.chat.at(-1).who === "ai" && !aiBusy ? `<div class="card"><h3>${lab}</h3>${ta("dmsg", "msg", "~라고 했는데, 나는 …", 90)}<div class="btns"><button id="dSend">보내기</button></div></div>`
            : st.chat.at(-1).who === "me" && !aiBusy ? '<div class="btns"><button id="dRetry">반박이에게 다시 보내기</button></div>' : ""}`;
      }
      if (s === LAST) {
        const it = ev?.result?.items || {};
        const fbBox = !live ? "" : evalBusy ? '<div class="card fbx"><span class="spin"></span>선생님께 제출하고 있어요…</div>'
          : evalErr ? `<div class="card fbx"><p class="err">${esc(evalErr)}</p><div class="btns"><button id="resub">다시 제출하기</button></div></div>`
          : fb ? `<div class="card fbx"><h3>📝 선생님께 제출했어요</h3>${fb.badge ? `<p class="badge">${esc(fb.badge)}</p>` : ""}<p>👍 ${esc(fb.praise)}</p><p>👉 ${esc(fb.next)}</p>${note ? `<p class="model"><b>선생님 한마디</b><br>${esc(note)}</p>` : ""}</div>`
          : st.done[SUB] ? '<div class="card fbx"><p>아직 제출하지 않았어요.</p><div class="btns"><button id="resub">제출하기</button></div></div>' : "";
        const mo = set.models || {}, mine = st.side === "con" ? "con" : "pro", order = [mine, mine === "pro" ? "con" : "pro"];
        const para = (t) => esc(t).split(/\n\s*\n/).map((x) => `<p>${x.replace(/\[([^\]]{1,12})\]/, "<b>$1</b><br>").replace(/\n/g, "<br>")}</p>`).join("");
        const modelBox = !(mo.pro || mo.con) ? "" : !(fb || ev || !live) ? '<p class="note">선생님께 제출하면 찬성·반대 모범답안을 볼 수 있어요.</p>'
          : `<h3 style="margin-top:22px">🏅 모범답안과 비교해 봐요</h3><p class="muted">내 정리와 어떤 점이 같고 다른지 살펴보세요. 상대편 답안을 읽으면 다음 토론에서 받아치기가 쉬워져요.</p>` +
            order.filter((k) => mo[k]).map((k, i) => `<details class="card model-ans ${k}" ${i === 0 ? "open" : ""}><summary><b>${k === "pro" ? "👍 찬성" : "👎 반대"} 모범답안</b>${k === st.side ? ' <span class="tag">내 입장</span>' : ""}</summary>${para(mo[k])}</details>`).join("");
        body = fbBox + `<h2>오늘 토론 끝!</h2>${motionBox}<div class="card"><h3>내 토론 정리</h3><p><b>주장</b> ${esc(st.claim) || "-"}</p><p><b>이유</b> ${esc(st.r1)} / ${esc(st.r2)}</p><p><b>받아치기</b> ${esc(st.reb) || "-"}</p>
          ${ev ? DEBATE_RUBRIC.map((r) => it[r.key] ? `<p><b>${r.name}</b> <span class="sc s${it[r.key].score}">${"⭐".repeat(it[r.key].score)}</span></p>` : "").join("") : ""}</div>
          ${modelBox}
          ${live ? "" : '<p class="note">미리 보기라 저장·제출되지 않아요.</p>'}<div class="btns"><button class="ghost" id="reset">처음부터 다시 하기</button></div>`;
      }
    }
    if ((W && s !== 1) || D) { /* 위에서 만든 body 사용 */ }
    else if (s === 0) body = `<h2>${esc(set.title)}</h2><p class="muted">형광펜 친 낱말을 눈여겨보며 천천히 읽어 보세요.</p><div class="clip">${marked()}${set.source ? `<span class="src">출처: ${esc(set.source)}</span>` : ""}</div>`;
    if (!D && s === 1) body = `<h2>낱말 뜻 알기</h2>` + set.vocab.map((v, i) => { const opts = shuffle([v.meaning, ...v.wrong.filter(Boolean)], set.id + "v" + i);
      return `<div class="card"><span class="word">${esc(v.word)}</span>${v.hanja ? `<span class="hanja">${esc(v.hanja)}</span>` : ""}<p style="margin:6px 0 2px">이 낱말의 뜻으로 알맞은 것은?</p>${mcq("v" + i, opts, v.meaning, st.v[i])}
      ${st.v[i] != null && v.example ? `<p class="model">예문: ${esc(v.example)}</p>` : ""}</div>` }).join("");
    if (!W && !D && s === 2) body = `<h2>내용 확인하기</h2>` + set.quiz.map((q, i) => { const opts = shuffle([q.answer, ...q.wrong.filter(Boolean)], set.id + "q" + i);
      const why = Object.fromEntries(q.wrong.map((w, j) => [w, q.whyWrong?.[j] || ""]));
      return `<div class="card">${q.type ? `<span class="qtype">${esc(TYPE_NAMES[q.type])}</span>` : ""}<h3>${i + 1}. ${esc(q.q)}</h3>${mcq("q" + i, opts, q.answer, st.q[i], q.explain + (st.q[i] != null && q.para && q.para !== "전체" ? ` (근거: ${q.para})` : ""), why)}</div>` }).join("");
    if (!W && !D && s === 3) { const opts = shuffle([set.topic.model, ...set.topic.wrong.filter(Boolean)], set.id + "t");
      body = `<h2>주제 찾기</h2><div class="card"><h3>① 이 기사는 무엇에 대한 글인가요? 내 말로 한 문장으로 써 보세요.</h3><textarea id="tw" placeholder="이 기사는 …에 대한 글이다.">${esc(st.topicW)}</textarea></div>
      <div class="card"><h3>② 기사의 주제로 가장 알맞은 것을 골라 보세요.</h3>${st.topicW.trim().length < 5 ? '<p class="muted">먼저 ①을 써야 고를 수 있어요.</p>' : mcq("t", opts, set.topic.model, st.topicC)}
      ${st.topicC != null ? '<p class="muted">내가 쓴 문장과 정답을 비교해 보세요. 비슷한 말이 들어 있나요?</p>' : ""}</div>` }
    if (!W && !D && s === 4) body = `<h2>요약하기</h2><div class="card"><p>기사의 중요한 내용만 골라 3~4문장으로 줄여 써 보세요. <b>누가, 무엇을, 왜, 어떻게</b>를 떠올리면 쉬워요.</p><textarea id="sm" style="min-height:150px">${esc(st.sum)}</textarea>
      <div class="btns"><button id="smChk" ${st.sum.trim().length < 20 ? "disabled" : ""}>다 썼어요, 점검하기</button></div></div>
      ${st.sumChk.on ? `<div class="card"><h3>스스로 점검하기</h3><p class="muted">내 요약에 들어 있는 것에 체크해 보세요.</p>${set.summary.points.filter(Boolean).map((p, i) => `<label class="chk"><input type="checkbox" data-sc="${i}" ${st.sumChk[i] ? "checked" : ""}> ${esc(p)}</label>`).join("")}
      <p style="margin-top:14px"><b>모범 요약</b></p><p class="model">${esc(set.summary.model)}</p></div>` : ""}`;
    if (!W && !D && s === LAST) { const { vOk, qOk } = scores(set, st);
      const cards = (set.cards || []).filter((c) => c.title || c.text), showCards = cards.length && (st.done[SUB] || preview);
      const fbBox = !live ? "" : evalBusy ? '<div class="card fbx"><span class="spin"></span>선생님께 제출하고 있어요…</div>'
        : evalErr ? `<div class="card fbx"><p class="err">${esc(evalErr)}</p><div class="btns"><button id="resub">다시 제출하기</button></div></div>`
        : fb ? `<div class="card fbx"><h3>📝 선생님께 제출했어요</h3><p>👍 ${esc(fb.praise)}</p><p>👉 ${esc(fb.next)}</p>${POINTS_ON && ev ? (() => { const pt = pointsFor(ev, set); return `<p class="ptget">⭐ 포인트 <b>+${pt.sum}점</b> <span class="muted">(${pt.time ? `마감 지킴 +${pt.time}` : "마감이 지나 제출 +0"} · 글 점수 ${pt.pct}점 +${pt.score})</span></p>` })() : ""}${note ? `<p class="model"><b>선생님 한마디</b><br>${esc(note)}</p>` : ""}</div>`
        : st.done[SUB] ? '<div class="card fbx"><p>아직 제출하지 않았어요.</p><div class="btns"><button id="resub">제출하기</button></div></div>' : "";
      body = fbBox + (showCards ? `<h2>📖 기사 한눈에 보기</h2><p class="muted">옆으로 넘기며 오늘 읽은 기사를 정리해 보세요.</p>
      <div class="cn" id="cn">${cards.map((c, i) => `<section class="cnc c${i % 4}" aria-label="${i + 1}번째 카드"><span class="cnn">${i + 1} / ${cards.length}</span><div class="cne" aria-hidden="true">${esc(c.emoji)}</div><h3>${esc(c.title)}</h3><p>${esc(c.text)}</p></section>`).join("")}</div>
      <div class="cnnav"><button class="small ghost" id="cnP" aria-label="이전 카드">◀</button><span id="cnI">1 / ${cards.length}</span><button class="small ghost" id="cnN" aria-label="다음 카드">▶</button></div>` : "") +
      `<h2${showCards ? ' style="margin-top:28px"' : ""}>오늘 복습 끝!</h2><div class="card"><div class="grid2"><div><span class="muted">낱말</span><br><span class="big">${vOk}/${set.vocab.length}</span></div><div><span class="muted">내용 확인</span><br><span class="big">${qOk}/${set.quiz.length}</span></div></div></div>
      <div class="card"><h3>내가 쓴 글</h3><p><b>주제</b><br>${esc(st.topicW) || '<span class="muted">아직 안 썼어요</span>'}</p><p><b>요약</b><br>${esc(st.sum) || '<span class="muted">아직 안 썼어요</span>'}</p>${st.imp ? `<p><b>중요한 점</b><br>${esc(st.imp)}</p>` : ""}${st.learn ? `<p><b>배운 점</b><br>${esc(st.learn)}</p>` : ""}</div>
      ${live ? "" : '<p class="note">미리 보기라 저장·제출되지 않아요.</p>'}<div class="btns"><button class="ghost" id="reset">처음부터 다시 하기</button></div>` }
    if (isB(set) && s !== 0) body = toGeul(body);
    app.innerHTML = `${preview === true ? '<p class="note">미리 보기예요. 아직 저장하지 않았어요.</p>' : preview ? '<p class="note">선생님 미리 보기예요. 학생 결과에는 들어가지 않아요.</p>' : ""}
      <p class="err" id="saveNote" ${saveErr ? "" : "hidden"}>인터넷 연결이 불안해 아직 저장하지 못했어요. 이 기기에는 남아 있어요.</p>
      <div class="bar"><i style="width:${Math.round((doneN / (SUB + 1)) * 100)}%"></i></div>
      <nav class="steps">${STP.map((n, i) => `<button class="${i === s ? "on" : ""} ${st.done[i] ? "done" : ""}" data-go="${i}">${i < LAST ? i + 1 + ". " : ""}${n}</button>`).join("")}</nav>
      ${body}
      ${(!W && !D && s >= 1 && s < LAST) || (D && s >= 1 && s <= 5) ? `<button class="peekbtn" id="peekBtn" aria-haspopup="dialog">${isB(set) ? "📘" : "📰"} 지문 보기</button>
      <dialog class="peek" id="peek" aria-label="기사 다시 보기"><div class="peekhd"><b>${esc(set.title)}</b><button class="small ghost" id="peekX">닫기</button></div><div class="clip">${D ? esc(set.article).replace(/\n/g, "<br>") : marked()}${set.source ? `<span class="src">출처: ${esc(set.source)}</span>` : ""}</div></dialog>` : ""}
      <div class="btns" style="justify-content:space-between">${s > 0 ? '<button class="ghost" id="prevS">이전</button>' : "<span></span>"}${s < LAST ? `<button id="nextS">${s === SUB ? "제출하기" : "다음"}</button>` : ""}</div>`;
    if ($("#peekBtn")) { const d = $("#peek"); $("#peekBtn").onclick = () => d.showModal(); $("#peekX").onclick = () => d.close(); d.onclick = (e) => { if (e.target === d) d.close() } }
    const cn = $("#cn");
    if (cn) { const n = cn.children.length, idx = () => Math.round(cn.scrollLeft / cn.clientWidth);
      const go = (d) => cn.scrollTo({ left: (idx() + d) * cn.clientWidth, behavior: "smooth" });
      $("#cnP").onclick = () => go(-1); $("#cnN").onclick = () => go(1);
      cn.addEventListener("scroll", () => { $("#cnI").textContent = `${Math.min(n, idx() + 1)} / ${n}` }, { passive: true }) }
    { const on = app.querySelector(".steps .on"), bar = on?.parentElement; if (bar) bar.scrollLeft = on.offsetLeft - bar.offsetLeft - (bar.clientWidth - on.offsetWidth) / 2 }
    scrollTo(0, y0);
    attachMics();
    app.querySelectorAll("[data-go]").forEach((b) => (b.onclick = () => { stopMic(); st.step = +b.dataset.go; save(); draw(); scrollTo(0, 0) }));
    $("#prevS") && ($("#prevS").onclick = () => { stopMic(); st.step--; save(); draw(); scrollTo(0, 0) });
    $("#nextS") && ($("#nextS").onclick = () => { stopMic(); st.done[s] = 1; st.step++; save(); if (s === SUB && live) submit(); draw(); scrollTo(0, 0) });
    $("#resub") && ($("#resub").onclick = () => submit());
    app.querySelectorAll("[data-c]").forEach((b) => (b.onclick = () => { const c = b.dataset.c, i = +b.dataset.i;
      if (c === "t") st.topicC = i; else st[c[0]][+c.slice(1)] = i; save(); draw() }));
    const bind = (id, k, re) => { const e = $("#" + id); if (e) e.addEventListener("input", () => { st[k] = e.value; save(); if (re) re() }) };
    bind("tw", "topicW", () => { if ((st.topicW.trim().length >= 5) !== !!app.querySelector('[data-c="t"]') && st.topicC == null) { const p = $("#tw").selectionStart; draw(); const t = $("#tw"); t.focus(); t.setSelectionRange(p, p) } });
    bind("sm", "sum", () => { $("#smChk").disabled = st.sum.trim().length < 20 });
    bind("im", "imp", () => { $("#imShow").disabled = st.imp.trim().length < 10 });
    bind("le", "learn");
    app.querySelectorAll("[data-dk]").forEach((e) => e.addEventListener("input", () => { st[e.dataset.dk] = e.value; save() }));
    app.querySelectorAll("[data-side]").forEach((b) => (b.onclick = () => { st.side = b.dataset.side; save(); draw() }));
    $("#fillSp") && ($("#fillSp").onclick = () => { st.speech = [st.claim, st.r1 && "첫째, " + st.r1 + " " + st.e1, st.r2 && "둘째, " + st.r2 + " " + st.e2, st.claim && "그래서 " + st.claim].filter(Boolean).join(" ").replace(/\s+/g, " ").trim(); save(); draw() });
    const askAI = async () => {
      aiBusy = true; aiErr = ""; draw();
      try { const r = await api("/api/debate", "POST", { setId: set.id, side: st.side, chat: st.chat }); st.chat = [...st.chat, { who: "ai", text: r.text }]; save() }
      catch (e) { aiErr = e.message }
      aiBusy = false; if (st.step === 5) { draw(); const c = app.querySelector(".chat"); c?.lastElementChild?.scrollIntoView({ block: "nearest", behavior: "smooth" }) }
    };
    $("#dRetry") && ($("#dRetry").onclick = () => askAI());
    app.querySelectorAll("[data-use]").forEach((b) => (b.onclick = () => {
      const k = b.dataset.use, to = b.dataset.to; let txt = "";
      if (k[0] === "f") { const f = (set.facts || [])[+k.slice(1)]; if (f) txt = `${f.fact} (출처: ${f.source})` }
      else { const x = (st.qa || [])[+k.slice(1)]; if (x) txt = `${x.a}${x.sources?.[0] ? ` (출처: ${x.sources[0].source})` : ""}` }
      if (!txt) return; st[to] = (st[to] || "").trim() ? st[to].trimEnd() + " " + txt : txt; save();
      if (st.step !== 2) { st.step = 2; draw(); scrollTo(0, 0) } else draw();
      const el = $("#d" + to); el && el.scrollIntoView({ block: "center" });
    }));
    $("#dAsk") && ($("#dAsk").onclick = async () => {
      const q = ($("#dq").value || "").trim(); if (q.length < 4) { qErr = "궁금한 것을 조금 더 자세히 적어 주세요."; return draw() }
      if (preview === true) { qErr = "저장한 뒤 미리 보기에서 써 볼 수 있어요."; return draw() }
      qBusy = true; qErr = ""; draw();
      try { const r = await api("/api/research", "POST", { mode: "ask", setId: set.id, q }); st.qa = [...(st.qa || []), { q, a: r.answer, sources: r.sources || [] }]; save() }
      catch (e) { qErr = e.message }
      qBusy = false; draw();
    });
    $("#dq") && $("#dq").addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.isComposing) $("#dAsk").click() });
    $("#dStart") && ($("#dStart").onclick = () => { st.chat = [{ who: "me", text: (st.speech || st.claim).trim(), v: st.voice?.speech ? 1 : 0 }]; save(); askAI() });
    $("#dSend") && ($("#dSend").onclick = () => { const t = (st.msg || "").trim(); if (t.length < 2) { aiErr = "할 말을 적거나 🎤로 말해 주세요."; return draw() } stopMic(); st.chat = [...st.chat, { who: "me", text: t, v: st.voice?.msg ? 1 : 0 }]; st.msg = ""; if (st.voice) st.voice.msg = 0; save(); askAI() });
    if (D && s === 5 && st.chat.length && st.chat.at(-1).who === "me" && !aiBusy && !aiErr && preview !== true) askAI();
    app.querySelectorAll("[data-sn]").forEach((e) => e.addEventListener("input", () => { const i = +e.dataset.sn; st.sent = { ...st.sent, [i]: e.value }; save();
      const w = set.vocab[i].word.replace(/다$/, "").replace(/\s/g, ""), m = $("#wc" + i); if (m) m.textContent = e.value.trim() ? (e.value.replace(/\s/g, "").includes(w) ? "✓ 낱말이 들어 있어요." : "⚠ 낱말이 들어갔는지 확인해 보세요.") : "" }));
    $("#smChk") && ($("#smChk").onclick = () => { st.sumChk.on = 1; save(); draw() });
    app.querySelectorAll("[data-sc]").forEach((c) => (c.onchange = () => { st.sumChk[c.dataset.sc] = c.checked; save() }));
    $("#imShow") && ($("#imShow").onclick = () => { st.impShown = true; save(); draw() });
    app.querySelectorAll("[data-st]").forEach((b) => (b.onclick = () => { const t = $("#le"); st.learn = (st.learn.trim() ? st.learn.trimEnd() + "\n" : "") + set.learned.starters[+b.dataset.st] + " "; save(); t.value = st.learn; t.focus() }));
    $("#reset") && ($("#reset").onclick = () => { st = { ...blank }; save(); draw(); scrollTo(0, 0) });
  };
  draw(); scrollTo(0, 0);
}

/* ---------- 시작·경로 ---------- */
async function route() {
  if (me) document.body.classList.remove("auth");
  if (!me) return loginView();
  const m = location.hash.match(/^#s-([0-9a-f-]{36})$/);
  if (m && me.role === "student") {
    const set = sets.find((x) => x.id === m[1]);
    if (set) return studentView(set, false);
    app.innerHTML = '<h1>학습 세트를 찾지 못했어요</h1><div class="btns"><button id="hm">목록으로</button></div>'; $("#hm").onclick = goHome; return;
  }
  return me.role === "teacher" ? teacherView() : studentHome();
}
function setPwView() {
  document.body.classList.add("auth"); topNav.innerHTML = "";
  app.innerHTML = `<div class="authwrap"><img class="eumw" src="/brand/eum-logo.png" alt="이음과지음학원"><section class="authcard">
  <h1 class="logo"><img src="/brand/munhae-wordmark.svg" alt="문해력닥터"></h1>
  <p class="sub">${AUTH_TYPE === "invite" ? "환영해요! 앞으로 쓸 비밀번호를 정해 주세요." : "새 비밀번호를 정해 주세요."}</p>
  <form id="pf"><label for="np">새 비밀번호 (8자 이상)</label><input id="np" type="password" autocomplete="new-password" minlength="8">
  <label for="np2">한 번 더</label><input id="np2" type="password" autocomplete="new-password"><p class="err" id="pe" hidden></p>
  <div class="btns"><button id="lb">비밀번호 정하기</button></div></form></section>${themeSw()}</div>`;
  $("#pf").onsubmit = async (e) => {
    e.preventDefault(); const a = $("#np").value, b = $("#np2").value, pe = $("#pe");
    const bad = a.length < 8 ? "8자 이상으로 정해 주세요." : a !== b ? "두 칸이 달라요." : ""; if (bad) { pe.textContent = bad; pe.hidden = false; return }
    $("#lb").disabled = true; const { error } = await sb.auth.updateUser({ password: a });
    if (error) { pe.textContent = "정하지 못했어요: " + error.message; pe.hidden = false; $("#lb").disabled = false; return }
    AUTH_TYPE = ""; history.replaceState(null, "", location.pathname); document.body.classList.remove("auth"); boot();
  };
}
sb.auth.onAuthStateChange((ev) => { if (ev === "PASSWORD_RECOVERY") { AUTH_TYPE = "recovery"; setPwView() } });
async function boot() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) { me = null; return loginView() }
  if (AUTH_TYPE) return setPwView();
  { const { error } = await sb.auth.getUser(); // 다른 곳에서 로그아웃돼 세션이 끝났으면 다시 로그인
    if (error && (error.status === 401 || error.status === 403 || /session|jwt/i.test(error.code || error.message || ""))) { await sb.auth.signOut({ scope: "local" }); me = null; return loginView("로그인이 끝났어요. 다시 로그인해 주세요.") } }
  const { data: prof } = await sb.from("profiles").select("id,role,name,login_id").eq("id", session.user.id).maybeSingle();
  if (!prof) { await sb.auth.signOut({ scope: "local" }); return loginView("이 계정은 아직 등록되지 않았어요. 선생님께 말해 주세요.") }
  me = prof;
  try { await loadSets(); if (me.role === "teacher") await loadStudents() }
  catch (e) { app.innerHTML = `<p class="err">자료를 불러오지 못했어요. 새로고침해 주세요. (${esc(e.message)})</p>`; return }
  route();
}
addEventListener("hashchange", () => me && route());
boot();

/* 새 버전 알림: 배포가 바뀌면 화면 위에 새로고침 안내를 띄운다(쓰던 내용은 기기에 저장돼 있음) */
{
  const mine = [...document.scripts].map((s) => s.src.match(/\/assets\/index-[^/]+\.js/)?.[0]).find(Boolean);
  const check = async () => {
    if (!mine || document.hidden || document.getElementById("newver")) return;
    try {
      const h = await fetch("/?v=" + Date.now(), { cache: "no-store" }).then((r) => r.text());
      const live = h.match(/\/assets\/index-[^"]+\.js/)?.[0];
      if (live && live !== mine) {
        const b = document.createElement("button"); b.id = "newver"; b.className = "newver";
        b.textContent = "✨ 새 버전이 있어요. 눌러서 새로고침"; b.onclick = () => location.reload();
        document.body.appendChild(b);
      }
    } catch {}
  };
  setInterval(check, 5 * 60 * 1000); addEventListener("visibilitychange", () => !document.hidden && check());
}
