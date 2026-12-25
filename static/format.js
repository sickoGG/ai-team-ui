export const LANES = [["claude", "Claude"], ["helper", "Planner"], ["hermes", "Hermes"], ["agy", "Antigravity"]];
const SPECIALISTS = [["scout", "Scout"], ["bugs", "Bugs"], ["tests", "Tests"], ["design", "Design"]];
export const FACES = [...LANES, ...SPECIALISTS];
export const NAME = { ...Object.fromEntries(FACES), you: "คุณ" };
export const MARK = { claude: "C", helper: "P", hermes: "H", agy: "A", you: "ค", scout: "S", bugs: "B", tests: "T", design: "D" };
export const ROLE = { claude: "คุมงาน เขียน code", helper: "วาง plan", hermes: "ที่ปรึกษา", agy: "ที่ปรึกษา",
  scout: "สำรวจ code", bugs: "หา bug", tests: "หา test ที่ขาด", design: "design + security" };  // same roles as the ai-team skill
export const STATE = { running: "กำลังทำ", done: "เสร็จ", failed: "พัง", stopped: "หยุดก่อนเสร็จ" };
export const ICON = { running: "●", quiet: "…", done: "✓", failed: "✗", stopped: "■" };
export const VERDICT = { fixed: "แก้แล้ว", rejected: "ตัดทิ้ง", open: "ยังเปิด" };
export const MEMBER = { hermes: "Hermes", agy: "Antigravity", "hermes+agy": "Hermes + Antigravity" };
export const BLOCK = /^```ai-team-findings[ \t]*\r?\n[\s\S]*?^```[ \t]*\r?$/gm;
const QUIET = 180;      // seconds without log activity before a running job is called quiet

export const clock = t => new Date(t * 1000).toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit" });
const date = t => new Date(t * 1000).toLocaleDateString("th-TH", { day: "numeric", month: "short" });
const isToday = t => new Date(t * 1000).toDateString() === new Date().toDateString();
export const when = t => isToday(t) ? clock(t) : `${date(t)} ${clock(t)}`;
export function dayLabel(t) {
  if (isToday(t)) return "วันนี้";
  const y = new Date();
  y.setDate(y.getDate() - 1);
  return new Date(t * 1000).toDateString() === y.toDateString() ? "เมื่อวาน" : date(t);
}
export const count = n => n >= 1e6 ? (n / 1e6).toFixed(2) + "M" : n >= 1000 ? (n / 1000).toFixed(1) + "k" : String(n);
export const tokenText = t => `token: เข้า ${count(t.input)} · cache ${count(t.cache)} · ออก ${count(t.output)}${t.note ? ` (${t.note})` : ""}`;
export function span(s) {
  s = Math.max(0, Math.round(s));
  if (s < 60) return s + " วินาที";
  if (s < 3600) return Math.floor(s / 60) + " นาที " + (s % 60 ? s % 60 + " วิ" : "");
  return Math.floor(s / 3600) + " ชม. " + Math.floor(s % 3600 / 60) + " นาที";
}
const EFFORT = { none: "ไม่คิดก่อนตอบ", minimal: "คิดน้อย", low: "คิดน้อย", medium: "คิดปานกลาง", high: "คิดละเอียด", xhigh: "คิดละเอียดมาก", max: "คิดละเอียดสุด" };
const words = s => s.split("-").filter(Boolean).map(w => w[0].toUpperCase() + w.slice(1)).join(" ");
/* A logged model id as people say it: "gemini-4-hydrogen-medium" -> "Gemini 4 Hydrogen (คิดปานกลาง)". */
export function modelName(id, effort) {
  let name = (id || "").replace(/^google\./, "").replace(/:free$/, ""), m;
  if ((m = /^claude-([a-z]+)-([\d-]+?)(-\d{8})?$/.exec(name))) name = `${words(m[1])} ${m[2].replace(/-/g, ".")}`;
  else if ((m = /^gpt-([\d.]+)-?(.*)$/i.exec(name))) name = `GPT-${m[1]} ${m[2].replace(/-/g, " ")}`.trim();
  else if ((m = /^gemini-([\d.]+)-?(.*?)(?:-(low|medium|high))?$/i.exec(name))) {
    name = `Gemini ${m[1]} ${words(m[2])}`.trim();
    effort = effort || m[3];
  } else if (/^deepseek-/i.test(name)) name = name.replace(/-/g, " ");
  return name + (EFFORT[effort] ? ` (${EFFORT[effort]})` : "");
}
const effortOf = r => (/^\[ai-team-[^\]\n]* effort=([a-z]+)\]/.exec(r.prompt || r.title || "") || [])[1];
export const models = r => r.models.map(m => modelName(m, effortOf(r))).join(" → ");

/* A turn of `ai-team --talk`: the script puts who speaks to whom in the first line of the prompt. */
export function talkOf(r) {
  const m = /^\[ai-team-talk from=(hermes|agy) to=(hermes|agy) turn=(\d+)\]/.exec(r.prompt || r.title || "");
  if (!m) return null;
  const said = [...(r.answer || "").matchAll(/VERDICT:[* ]*(AGREE|DISAGREE)/gi)].pop();
  return { peer: m[1], turn: +m[3], agree: said ? said[1].toUpperCase() === "AGREE" : null };
}

/* A step of `ai-team --cross`: "check" judges the findings of `peer`, "reply" answers the objections of `peer`. */
export function crossOf(r) {
  const m = /^\[ai-team-cross from=([a-z]+) to=([a-z]+) step=(check|reply)(?: effort=[a-z]+)?\]/.exec(r.prompt || r.title || "");
  if (!m || !NAME[m[1]] || !NAME[m[2]]) return null;
  const said = new Map();       // finding number -> [verdict, the whole line]; the first answer counts, as in the script
  for (const x of (r.answer || "").matchAll(/^[^0-9A-Za-z\n]*(\d+)[^0-9A-Za-z\n]+(CONFIRM|REJECT|UNSURE|KEEP|DROP)(?![A-Za-z]).*$/gim))
    if (!said.has(+x[1])) said.set(+x[1], [x[2].toUpperCase(), x[0]]);
  return { peer: m[1], me: m[2], check: m[3] === "check", said };
}

export const CROSS = { confirmed: "ยืนยัน", dropped: "คนเจอถอน", open: "Claude ตัดสิน" };
/* One row per finding of a cross-check round, in the order the lead sent them. */
export function crossRows(runs) {
  const rows = new Map();
  for (const r of runs) {
    const c = crossOf(r);
    if (!c || !c.check) continue;
    const list = (r.prompt || "").split("\n# Findings\n")[1] || "";       // may be cut off in the log of Antigravity
    const row = n => rows.get(n) || rows.set(n, { n, text: "", finder: c.peer, checker: c.me, check: "", reply: "" }).get(n);
    for (const x of list.matchAll(/^(\d+)\. (.+)$/gm)) row(+x[1]).text = x[2];
    for (const [n, [verdict]] of c.said) row(n).check = verdict;
  }
  for (const r of runs) {
    const c = crossOf(r);
    if (c && !c.check) for (const [n, [verdict]] of c.said) if (rows.has(n)) rows.get(n).reply = verdict;
  }
  return [...rows.values()].sort((a, b) => a.n - b.n)
    .map(x => ({ ...x, result: x.check === "CONFIRM" ? "confirmed" : x.check === "REJECT" && x.reply === "DROP" ? "dropped" : "open" }));
}

/* Who a run is on screen: a specialist (named in the first line of its prompt), else its agent. */
export function faceOf(r) {
  const cross = crossOf(r);
  if (cross) return cross.me;
  const m = /^\[ai-team-role ([a-z]+)(?: effort=[a-z]+)?\]/.exec(r.prompt || r.title || "");
  return m && SPECIALISTS.some(([key]) => key === m[1]) ? m[1] : r.agent;
}

export const promptOf = r => (r.prompt || r.title).replace(/^\[ai-team-[^\]\n]*\]\n/, "");     // without the line meant for the dashboard
export const rootOf = r => r.parent || r.id;
export const endOf = (r, now) => r.status === "running" ? now : r.end;

export function statusOf(r, runs, now) {
  if (r.status === "running") {     // a lead waiting on a busy helper is not quiet
    const seen = Math.max(r.end, ...runs.filter(c => c.parent === r.id).map(c => c.end));
    if (now - seen > QUIET) return { kind: "quiet", text: `เงียบมา ${Math.floor((now - seen) / 60)} นาที` };
  }
  return { kind: r.status, text: STATE[r.status] };
}

export function teamJobs(runs, onlyTeam) {
  const team = new Set(runs.filter(r => r.parent).map(r => r.parent));
  return runs.filter(r => !r.parent && (!onlyTeam || r.team || team.has(r.id) || r.agent !== "claude"));
}
export const inSession = (r, chosen, current) => chosen === "*" || Boolean(r.session && r.session === (chosen || current));
