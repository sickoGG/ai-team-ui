export const LANES = [["claude", "Claude"], ["helper", "ผู้ช่วยของ Claude"], ["hermes", "Hermes"], ["agy", "Antigravity"]];
const SPECIALISTS = [["scout", "Scout"], ["bugs", "Bugs"], ["tests", "Tests"], ["design", "Design"]];
export const FACES = [...LANES, ...SPECIALISTS];
export const NAME = { ...Object.fromEntries(FACES), you: "คุณ" };
export const MARK = { claude: "C", helper: "ผ", hermes: "H", agy: "A", you: "ค", scout: "S", bugs: "B", tests: "T", design: "D" };
export const ROLE = { claude: "คุมงาน เขียน code", helper: "วาง plan", hermes: "หา bug", agy: "design + security",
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
function model(m) {
  const c = /^claude-([a-z]+)-([\d-]+?)(-\d{8})?$/.exec(m || "");
  return c ? c[1][0].toUpperCase() + c[1].slice(1) + " " + c[2].replace(/-/g, ".") : m || "";
}
export const models = r => r.models.map(model).join(" → ");

/* A turn of `ai-team --talk`: the script puts who speaks to whom in the first line of the prompt. */
export function talkOf(r) {
  const m = /^\[ai-team-talk from=(hermes|agy) to=(hermes|agy) turn=(\d+)\]/.exec(r.prompt || r.title || "");
  if (!m) return null;
  const said = [...(r.answer || "").matchAll(/VERDICT:[* ]*(AGREE|DISAGREE)/gi)].pop();
  return { peer: m[1], turn: +m[3], agree: said ? said[1].toUpperCase() === "AGREE" : null };
}

/* Who a run is on screen: a specialist of `ai-team --roles` (named in the first line of its prompt), else its agent. */
export function faceOf(r) {
  const m = /^\[ai-team-role ([a-z]+)\]/.exec(r.prompt || r.title || "");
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
  return runs.filter(r => !r.parent && (!onlyTeam || team.has(r.id) || r.agent !== "claude"));
}
export const inSession = (r, chosen, current) => chosen === "*" || Boolean(r.session && r.session === (chosen || current));
