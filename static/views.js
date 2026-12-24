import { html, useLayoutEffect, useRef, useState } from "./vendor/htm-preact.js";
import { BLOCK, ICON, LANES, MARK, MEMBER, NAME, ROLE, VERDICT, clock, count, dayLabel, endOf, models, span, statusOf, talkOf, tokenText, when } from "./format.js";
import { copyText, markdown } from "./markdown.js";

export function Chip({ run, runs, now }) {
  const { kind, text } = statusOf(run, runs, now);
  return html`<span class=${"chip s-" + kind}>${ICON[kind]} ${text}</span>`;
}

export const Badge = ({ agent }) => html`<i class=${"badge " + agent} title=${NAME[agent]} aria-hidden="true">${MARK[agent]}</i>`;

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
          <span class="who">${who.map(a => html`<${Badge} key=${a} agent=${a} />`)}</span></span>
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
    <h3>Finding จาก review</h3>
    <p class="tokens">${findings.rows.length ? by.join(", ") : "ไม่พบปัญหา"}</p>
    ${findings.rows.length > 0 && html`<div class="tally">${Object.entries(VERDICT).map(([key, name]) => {
      const n = findings.rows.filter(x => x.verdict === key).length;
      return n > 0 && html`<span key=${key} class=${"v-" + key} style=${{ flexGrow: n }}>${name} ${n}</span>`;
    })}</div>`}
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

const expanded = new Set();     // ids of the long texts the user opened

function Folded({ id, text, plain }) {
  const body = useRef(null);
  const [open, setOpen] = useState(expanded.has(id));
  const [short, setShort] = useState(false);
  useLayoutEffect(() => {      // short answers need no button
    const n = body.current;
    if (!open) setShort(n.scrollHeight <= n.clientHeight + 2);
  }, [text, open]);
  const set = value => { value ? expanded.add(id) : expanded.delete(id); setOpen(value); };
  return html`<div>
    <div ref=${body} class=${"clamp" + (open ? "" : short ? " short" : " closed")}
      onfocusin=${() => !short && set(true)}>${plain ? html`<div class="plain">${text}</div>` : html`<${Markdown} src=${text} />`}</div>
    ${(open || !short) && html`<button type="button" class="more" aria-expanded=${open} onClick=${() => set(!open)}>${open ? "ย่อ" : "อ่านต่อ"}</button>`}
  </div>`;
}

function Steps({ run }) {
  return run.steps.length > 0 && html`<details><summary>ขั้นตอน ${run.steps.length}</summary>
    <ol>${run.steps.map((s, i) => html`<li key=${i}>${s.label + (s.error ? " (ไม่สำเร็จ)" : s.done ? "" : run.status === "running" ? " (กำลังทำ)" : "")}</li>`)}</ol></details>`;
}

function RunCard({ run, runs, isLead, now }) {
  const clean = run.findings && !run.findings.bad;      // a cleanly read findings block is shown as a table instead
  const answered = run.answer && run.status !== "running";
  return html`<section class=${"card " + run.agent} id=${"run-" + run.id}>
    <header><${Badge} agent=${run.agent} /><h2>${NAME[run.agent]}</h2><span class="role">${[talkOf(run) ? `ตอบ ${NAME[talkOf(run).peer]}` : ROLE[run.agent], models(run)].filter(Boolean).join(", ")}</span>
      <span class="state"><${Chip} run=${run} runs=${runs} now=${now} /><span>${span(endOf(run, now) - run.start)}</span></span></header>
    ${run.tokens && html`<p class="tokens" title="อ่านจาก log ของแต่ละ tool ตัวเลขเทียบข้าม tool ตรงๆ ไม่ได้">${tokenText(run.tokens)}</p>`}
    ${run.status === "running" && html`<p class="doing">${run.doing}</p>`}
    ${run.error && html`<p class="error">${run.error}</p>`}
    ${answered && (isLead ? html`<${Markdown} src=${clean ? run.answer.replace(BLOCK, "") : run.answer} />` : html`<${Folded} id=${run.id} text=${run.answer} />`)}
    ${answered && run.findings && html`<${Findings} findings=${run.findings} />`}
    ${answered && html`<button type="button" class="btn copy" onClick=${e => copyText(e.currentTarget, run.answer)}>คัดลอกคำตอบ</button>`}
    ${!answered && run.status === "stopped" && html`<p>ไม่มีคำตอบ งานถูกหยุดหรือปิดไปก่อน</p>`}
    <${Steps} run=${run} />
    ${run.parent && html`<details><summary>โจทย์ที่ได้รับ</summary><pre class="received">${run.prompt}</pre></details>`}
  </section>`;
}

function rounds(team) {
  const groups = new Map();
  for (const r of team) groups.set(r.group, [...(groups.get(r.group) || []), r]);
  let n = 0;
  return [...groups].map(([key, list]) => ({ key, list, title: list.every(r => r.agent === "helper") ? "ผู้ช่วยของ Claude" : `ปรึกษาทีม รอบ ${++n}` }));
}

export function reveal(id) {
  const card = document.getElementById("run-" + id);
  if (card) card.scrollIntoView({ block: "start" });
}

/* Drawn from the job list first; tokens and the full prompt arrive with the details. */
export function JobHead({ id, runs, all, now, ready, picked, onLatest, onReveal }) {
  const root = runs.find(r => r.id === id), team = runs.filter(r => r !== root);
  const used = runs.filter(r => r.tokens).map(r => r.tokens), sum = k => used.reduce((a, t) => a + t[k], 0);
  const partial = used.length < runs.length || used.some(t => t.note);
  const facts = [["Project", root.project], ["เริ่ม", when(root.start)],
    ["ใช้เวลา", span(Math.max(...runs.map(r => endOf(r, now))) - root.start)],
    ...(used.length ? [["Token เข้า", count(sum("input"))], ["จาก cache", count(sum("cache"))],
      ["Token ออก", count(sum("output")) + (partial ? " (ไม่ครบ)" : "")]] : [])].filter(f => f[1]);
  return html`<section class="jobHead" aria-label="งานที่เลือก">
      <div class="headRow"><${Chip} run=${root} runs=${all} now=${now} />
        ${picked && html`<button type="button" class="btn" onClick=${onLatest}>กลับไปงานล่าสุด (Esc)</button>`}</div>
      <h2 class="ask" tabindex="0">${root.prompt || root.title}</h2>
      <dl class="facts">${facts.map(([name, value]) => html`<div key=${name}><dt>${name}</dt><dd>${value}</dd></div>`)}</dl>
      ${team.length > 0 && html`<div class="members" aria-label="ไปที่คำตอบของสมาชิก">${team.map(r => {
        const { kind, text } = statusOf(r, all, now);
        return html`<button type="button" key=${r.id} class=${"member " + r.agent} disabled=${!ready} onClick=${() => onReveal(r.id)}>
          <${Badge} agent=${r.agent} />${NAME[r.agent]} <span class=${"s-" + kind} title=${text}>${ICON[kind]}</span></button>`;
      })}</div>`}
  </section>`;
}

export function Detail({ id, runs, all, now }) {
  const root = runs.find(r => r.id === id), team = runs.filter(r => r !== root), running = root.status === "running";
  const unsummed = !running && !root.findings && team.some(r => r.agent === "hermes" || r.agent === "agy");
  return html`<article>
    <h3 class="section">${running ? "Claude กำลังทำ" : "ผลลัพธ์จาก Claude"}</h3>
    <${RunCard} key=${root.id} run=${root} runs=${all} isLead=${true} now=${now} />
    ${unsummed && html`<p class="tokens">งานนี้ไม่มีสรุป finding</p>`}
    ${rounds(team).map(g => html`<div key=${g.key}><h3 class="section">${g.title}</h3>
      <div class="round">${g.list.map(r => html`<${RunCard} key=${r.id} run=${r} runs=${all} isLead=${false} now=${now} />`)}</div></div>`)}
  </article>`;
}

/* Every request and answer of a job as messages, oldest first. The lead writes on the right. */
export function messages(root, runs) {
  const list = runs.flatMap(r => {
    const from = r === root ? "you" : root.agent, talk = r !== root && talkOf(r);
    if (talk) return [{ id: r.id + "<", t: r.end, from: r.agent, to: talk.peer, text: r.status === "running" ? "" : r.answer, run: r, talk }];
    return [{ id: r.id + ">", t: r.start, from, to: r.agent, text: r.prompt, run: r, ask: true },
      { id: r.id + "<", t: r.end, from: r.agent, to: from, text: r.status === "running" ? "" : r.answer, run: r }];
  });
  const rank = m => m.run !== root ? 1 : m.ask ? 0 : 2;     // the job opens with its request and closes with its answer
  list.sort((a, b) => rank(a) - rank(b) || a.t - b.t);
  return list.flatMap((m, i) => {      // say how each talk ended, after its last turn
    if (!m.talk || m.run.status === "running" || list.some((x, k) => k > i && x.talk && x.run.group === m.run.group)) return [m];
    const before = list.slice(0, i).reverse().find(x => x.talk && x.run.group === m.run.group);
    const agreed = m.run.status === "done" && m.talk.agree && Boolean(before && before.talk.agree);
    if (!agreed && root.status === "running" && m.run.status === "done" && root.steps.some(s => s.sid === m.run.group && !s.done)) return [m];
    return [m, { id: m.id + "end", end: true, agreed, run: m.run }];
  });
}

function Message({ m, lead, runs, now }) {
  if (m.end) return html`<li class=${"outcome " + (m.agreed ? "s-done" : "s-quiet")}>${m.agreed ? "✓ Hermes กับ Antigravity เห็นตรงกัน"
    : m.run.status === "done" ? "ยังเห็นไม่ตรงกัน ส่งต่อให้ Claude ตัดสิน" : `${NAME[m.run.agent]} ตอบไม่ได้ ส่งต่อให้ Claude`}</li>`;
  const { run } = m, { kind, text } = statusOf(run, runs, now);
  const body = !m.ask && run.findings && !run.findings.bad ? m.text.replace(BLOCK, "") : m.text;     // the overview shows that block as a table
  return html`<li class=${`msg ${m.from}${m.from === lead ? " lead" : ""}`} id=${m.ask || m.talk ? "run-" + run.id : undefined}>
    <${Badge} agent=${m.from} />
    <div class="bubble">
      <p class="route"><b>${NAME[m.from]}</b> ถึง ${NAME[m.to]}<span>${m.ask || run.status !== "running" ? clock(m.t) : ""}${m.ask ? "" : ` ใช้เวลา ${span(endOf(run, now) - run.start)}`}</span>
        ${m.talk && m.talk.agree != null && html`<span class=${m.talk.agree ? "s-done" : "s-quiet"}>${m.talk.agree ? "✓ เห็นด้วย" : "ยังไม่เห็นด้วย"}</span>`}</p>
      ${m.text && html`<${Folded} id=${"chat:" + m.id} text=${body} plain=${m.ask} />`}
      ${!m.ask && run.status === "running" && html`<p class=${"s-" + kind}>${kind === "quiet" ? text : run.doing}</p>`}
      ${!m.ask && run.error && html`<p class="error">${run.error}</p>`}
      ${!m.ask && !m.text && !run.error && run.status !== "running" && html`<p>ไม่มีคำตอบ งานถูกหยุดหรือปิดไปก่อน</p>`}
      ${!m.ask && html`<${Steps} run=${run} />`}
      ${m.text && html`<button type="button" class="btn copy" onClick=${e => copyText(e.currentTarget, m.text)}>คัดลอกข้อความ</button>`}
    </div>
  </li>`;
}

export function Chat({ id, runs, all, now, who, onWho }) {
  const root = runs.find(r => r.id === id), team = runs.filter(r => r !== root);
  const members = LANES.filter(([key]) => team.some(r => r.agent === key));
  const only = members.some(([key]) => key === who) ? who : "all";
  const list = messages(root, runs).filter(m => only === "all" || (m.run !== root && (m.end || m.from === only || m.to === only)));
  return html`<section class="chat" aria-label="บทสนทนา">
    ${members.length > 1 && html`<div class="seg" role="group" aria-label="เลือกคู่สนทนา">
      ${[["all", "ทุกคน"], ...members].map(([key, name]) => html`<button type="button" key=${key} aria-pressed=${only === key}
        onClick=${() => onWho(key)}>${name}</button>`)}</div>`}
    ${!team.length && html`<p class="note">งานนี้ ${NAME[root.agent]} ทำเอง ไม่ได้คุยกับสมาชิกคนอื่น</p>`}
    <ol>${list.map(m => html`<${Message} key=${m.id} m=${m} lead=${root.agent} runs=${all} now=${now} />`)}</ol>
  </section>`;
}

export function Empty({ title, action, onAction }) {
  return html`<div class="panel empty"><h2>${title}</h2>
    <p>พิมพ์ <code>/ai-team</code> ตามด้วยโจทย์ใน Claude Code แล้วงานจะขึ้นที่นี่เอง</p>
    ${action && html`<button type="button" class="btn" onClick=${onAction}>${action}</button>`}</div>`;
}
