import { html, useLayoutEffect, useRef, useState } from "./vendor/htm-preact.js";
import { BLOCK, ICON, MEMBER, NAME, ROLE, VERDICT, dayLabel, endOf, models, span, statusOf, tokenText, when } from "./format.js";
import { copyText, markdown } from "./markdown.js";

export function Chip({ run, runs, now }) {
  const { kind, text } = statusOf(run, runs, now);
  return html`<span class=${"chip s-" + kind}>${ICON[kind]} ${text}</span>`;
}

/* The container has no Preact children, so the Markdown renderer owns everything inside it. */
function Markdown({ src }) {
  const box = useRef(null);
  useLayoutEffect(() => { box.current.replaceChildren(markdown(src)); }, [src]);
  return html`<div ref=${box}></div>`;
}

export function JobList({ jobs, all, runs, current, now, onPick }) {
  let day = "";
  const helpers = new Map();      // lead id -> agents it handed work to; built once, the list can hold 500 jobs
  for (const c of runs) if (c.parent) helpers.set(c.parent, (helpers.get(c.parent) || new Set()).add(c.agent));
  return html`<ol class="jobs">${jobs.map(r => {
    const who = [...new Set([r.agent, ...(helpers.get(r.id) || [])])];
    const label = dayLabel(r.start), first = label !== day;
    day = label;
    return html`<li key=${r.id}>
      ${first && html`<div class="day">${label}</div>`}
      <button type="button" class=${"job " + r.status} title=${models(r)} data-id=${r.id}
        aria-current=${r.id === current ? "true" : undefined} onClick=${() => onPick(r.id)}>
        <span class="name">${r.title}</span>
        <span class="meta"><${Chip} run=${r} runs=${all} now=${now} /><span>${when(r.start)}</span>
          <span>${span(endOf(r, now) - r.start)}</span>
          <span class="who">${who.map(a => html`<i key=${a} class=${"dot " + a} title=${NAME[a]}></i>`)}</span></span>
      </button>
    </li>`;
  })}</ol>`;
}

function Findings({ findings }) {
  const by = Object.entries(MEMBER).map(([key, name]) => {
    const mine = findings.rows.filter(x => x.member === key);
    return mine.length ? `${name} ${mine.length} (แก้ ${mine.filter(x => x.verdict === "fixed").length})` : null;
  }).filter(Boolean);
  return html`<div class="findings">
    <h3 class="section">Finding จาก review: ${findings.rows.length ? by.join(", ") : "ไม่พบ"}</h3>
    ${findings.rows.length > 0 && html`<div class="scroll" tabindex="0"><table>
      <thead><tr>${["ใครพบ", "ตำแหน่ง", "ปัญหา", "ผล", "เหตุผล"].map(h => html`<th key=${h}>${h}</th>`)}</tr></thead>
      <tbody>${findings.rows.map((x, i) => html`<tr key=${i}>
        <td data-th="ใครพบ">${MEMBER[x.member]}</td><td data-th="ตำแหน่ง" class="mono">${x.location}</td>
        <td data-th="ปัญหา">${x.problem}</td><td data-th="ผล"><span class=${"verdict v-" + x.verdict}>${VERDICT[x.verdict]}</span></td>
        <td data-th="เหตุผล">${x.reason}</td></tr>`)}</tbody>
    </table></div>`}
    ${findings.bad > 0 && html`<p class="error">อ่านไม่ได้ ${findings.bad} บรรทัด ดู block ดิบในคำตอบ</p>`}
  </div>`;
}

const expanded = new Set();     // run ids whose long answer the user opened

function FoldedAnswer({ run }) {
  const body = useRef(null);
  const [open, setOpen] = useState(expanded.has(run.id));
  const [short, setShort] = useState(false);
  useLayoutEffect(() => {      // short answers need no button
    const n = body.current;
    if (!open) setShort(n.scrollHeight <= n.clientHeight + 2);
  }, [run.answer, open]);
  const set = value => { value ? expanded.add(run.id) : expanded.delete(run.id); setOpen(value); };
  return html`<div>
    <div ref=${body} class=${"clamp" + (open ? "" : short ? " short" : " closed")}
      onfocusin=${() => !short && set(true)}><${Markdown} src=${run.answer} /></div>
    ${(open || !short) && html`<button type="button" class="more" aria-expanded=${open} onClick=${() => set(!open)}>${open ? "ย่อ" : "อ่านต่อ"}</button>`}
  </div>`;
}

function RunCard({ run, runs, isLead, now }) {
  const clean = run.findings && !run.findings.bad;      // a cleanly read findings block is shown as a table instead
  const answered = run.answer && run.status !== "running";
  return html`<section class=${"card " + run.agent} id=${"run-" + run.id}>
    <header><i class="dot"></i><h2>${NAME[run.agent]}</h2><span class="role">${[ROLE[run.agent], models(run)].filter(Boolean).join(" · ")}</span>
      <span class="state"><${Chip} run=${run} runs=${runs} now=${now} /><span>${span(endOf(run, now) - run.start)}</span></span></header>
    ${run.tokens && html`<p class="tokens" title="อ่านจาก log ของแต่ละ tool ตัวเลขเทียบข้าม tool ตรงๆ ไม่ได้">${tokenText(run.tokens)}</p>`}
    ${run.status === "running" && html`<p class="doing">${run.doing}</p>`}
    ${run.error && html`<p class="error">${run.error}</p>`}
    ${answered && (isLead ? html`<${Markdown} src=${clean ? run.answer.replace(BLOCK, "") : run.answer} />` : html`<${FoldedAnswer} run=${run} />`)}
    ${answered && run.findings && html`<${Findings} findings=${run.findings} />`}
    ${answered && html`<button type="button" class="btn copy" onClick=${e => copyText(e.currentTarget, run.answer)}>คัดลอกคำตอบ</button>`}
    ${!answered && run.status === "stopped" && html`<p>ไม่มีคำตอบ งานถูกหยุดหรือปิดไปก่อน</p>`}
    ${run.steps.length > 0 && html`<details><summary>ขั้นตอน ${run.steps.length}</summary>
      <ol>${run.steps.map((s, i) => html`<li key=${i}>${s.label + (s.error ? " (ไม่สำเร็จ)" : s.done ? "" : run.status === "running" ? " (กำลังทำ)" : "")}</li>`)}</ol></details>`}
    ${run.parent && html`<details><summary>โจทย์ที่ได้รับ</summary><pre class="received">${run.prompt}</pre></details>`}
  </section>`;
}

function rounds(team) {
  const groups = new Map();
  for (const r of team) groups.set(r.group, [...(groups.get(r.group) || []), r]);
  let n = 0;
  return [...groups].map(([key, list]) => ({ key, list, title: list.every(r => r.agent === "helper") ? "ผู้ช่วยของ Claude" : `ปรึกษาทีม รอบ ${++n}` }));
}

function reveal(id) {
  const card = document.getElementById("run-" + id);
  if (card) card.scrollIntoView({ block: "start" });
}

export function Detail({ id, runs, all, now, picked, onLatest }) {
  const root = runs.find(r => r.id === id), team = runs.filter(r => r !== root), running = root.status === "running";
  const used = runs.filter(r => r.tokens).map(r => r.tokens), sum = k => used.reduce((a, t) => a + t[k], 0);
  const total = used.length > 0 && tokenText({ input: sum("input"), cache: sum("cache"), output: sum("output"),
    note: used.length < runs.length || used.some(t => t.note) ? "ไม่ครบ" : "" });
  const unsummed = !running && !root.findings && team.some(r => r.agent === "hermes" || r.agent === "agy");
  return html`<article>
    <div class="panel job-summary">
      <div class="ask" tabindex="0">${root.prompt}</div>
      <p class="where"><${Chip} run=${root} runs=${all} now=${now} />
        <span>รวม ${span(Math.max(...runs.map(r => endOf(r, now))) - root.start)}</span>
        <span>${[root.project, "เริ่ม " + when(root.start)].filter(Boolean).join(", ")}</span>
        ${total && html`<span>${total}</span>`}</p>
      ${team.length > 0 && html`<div class="members" aria-label="ไปที่คำตอบของสมาชิก">${team.map(r => {
        const { kind, text } = statusOf(r, all, now);
        return html`<button type="button" key=${r.id} class=${"member " + r.agent} onClick=${() => reveal(r.id)}>
          <i class="dot"></i>${NAME[r.agent]} <span class=${"s-" + kind} title=${text}>${ICON[kind]}</span></button>`;
      })}</div>`}
      ${picked && html`<button type="button" class="btn latest" onClick=${onLatest}>กลับไปงานล่าสุด (Esc)</button>`}
    </div>
    <h3 class="section">${running ? "Claude กำลังทำ" : "ผลลัพธ์จาก Claude"}</h3>
    <${RunCard} key=${root.id} run=${root} runs=${all} isLead=${true} now=${now} />
    ${unsummed && html`<p class="tokens">งานนี้ไม่มีสรุป finding</p>`}
    ${rounds(team).map(g => html`<div key=${g.key}><h3 class="section">${g.title}</h3>
      <div class="round">${g.list.map(r => html`<${RunCard} key=${r.id} run=${r} runs=${all} isLead=${false} now=${now} />`)}</div></div>`)}
  </article>`;
}

export function Empty({ title, action, onAction }) {
  return html`<div class="panel empty"><h2>${title}</h2>
    <p>พิมพ์ <code>/ai-team</code> ตามด้วยโจทย์ใน Claude Code แล้วงานจะขึ้นที่นี่เอง</p>
    ${action && html`<button type="button" class="btn" onClick=${onAction}>${action}</button>`}</div>`;
}
