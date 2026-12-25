import { html, useLayoutEffect, useRef, useState } from "./vendor/htm-preact.js";
import { BLOCK, CROSS, FACES, ICON, MARK, MEMBER, NAME, ROLE, VERDICT, clock, count, crossOf, crossRows, dayLabel, endOf, faceOf, models, promptOf, span, statusOf, talkOf, tokenText, when } from "./format.js";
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
  for (const c of runs) if (c.parent) helpers.set(c.parent, (helpers.get(c.parent) || new Set()).add(faceOf(c)));
  return html`<ol class="jobs">${jobs.map(r => {
    const who = [...new Set([faceOf(r), ...(helpers.get(r.id) || [])])];
    const label = dayLabel(r.start), first = label !== day;
    day = label;
    return html`<li key=${r.id}>
      ${first && html`<div class="day">${label}</div>`}
      <button type="button" class=${"job " + r.status} title=${models(r)} data-id=${r.id}
        aria-current=${r.id === current ? "true" : undefined} onClick=${() => onPick(r.id)}>
        <span class="name">${promptOf(r)}</span>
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

const SAID = { CONFIRM: ["ยืนยัน", "s-done"], REJECT: ["แย้ง", "s-failed"], UNSURE: ["ไม่แน่ใจ", "s-quiet"], KEEP: ["ยืนข้อเดิม", "s-quiet"], DROP: ["ถอน", "s-stopped"] };
const task = run => {
  const talk = talkOf(run), cross = crossOf(run);
  return talk ? `ตอบ ${NAME[talk.peer]}` : cross ? `${cross.check ? "ตรวจ finding ของ" : "ตอบข้อแย้งของ"} ${NAME[cross.peer]}` : ROLE[faceOf(run)];
};

/* What became of each finding the lead sent for a second look. */
function CrossTable({ runs }) {
  const rows = crossRows(runs), busy = runs.some(r => r.status === "running");
  const mark = verdict => SAID[verdict] ? html`<span class=${"verdict " + SAID[verdict][1]}>${SAID[verdict][0]}</span>` : busy ? "รอคำตอบ" : "ไม่มีคำตอบ";
  return html`<div class="findings cross"><div class="scroll" tabindex="0"><table>
    <thead><tr>${["ข้อสงสัย", "คนเจอ", "คนตรวจ", "คนเจอตอบกลับ", "ผล"].map(h => html`<th key=${h}>${h}</th>`)}</tr></thead>
    <tbody>${rows.map(x => html`<tr key=${x.n}>
      <td data-th="ข้อสงสัย">${x.n}. ${x.text || "(log ตัดข้อความนี้ไป)"}</td>
      <td data-th="คนเจอ"><span class="person"><${Badge} agent=${x.finder} />${NAME[x.finder]}</span></td>
      <td data-th="คนตรวจ"><span class="person"><${Badge} agent=${x.checker} />${mark(x.check)}</span></td>
      <td data-th="คนเจอตอบกลับ">${x.check === "REJECT" ? mark(x.reply) : ""}</td>
      <td data-th="ผล">${busy && x.result === "open" ? "" : html`<span class=${"verdict r-" + x.result}>${CROSS[x.result]}</span>`}</td></tr>`)}</tbody>
  </table></div></div>`;
}

function RunCard({ run, runs, isLead, now }) {
  const clean = run.findings && !run.findings.bad;      // a cleanly read findings block is shown as a table instead
  const answered = run.answer && run.status !== "running", face = faceOf(run);
  return html`<section class=${"card " + face} id=${"run-" + run.id}>
    <header><${Badge} agent=${face} /><h2>${NAME[face]}</h2><span class="role">${[task(run), models(run)].filter(Boolean).join(", ")}</span>
      <span class="state"><${Chip} run=${run} runs=${runs} now=${now} /><span>${span(endOf(run, now) - run.start)}</span></span></header>
    ${run.tokens && html`<p class="tokens" title="อ่านจาก log ของแต่ละ tool ตัวเลขเทียบข้าม tool ตรงๆ ไม่ได้">${tokenText(run.tokens)}</p>`}
    ${run.status === "running" && html`<p class="doing">${run.doing}</p>`}
    ${run.error && html`<p class="error">${run.error}</p>`}
    ${answered && (isLead ? html`<${Markdown} src=${clean ? run.answer.replace(BLOCK, "") : run.answer} />` : html`<${Folded} id=${run.id} text=${run.answer} />`)}
    ${answered && run.findings && html`<${Findings} findings=${run.findings} />`}
    ${answered && html`<button type="button" class="btn copy" onClick=${e => copyText(e.currentTarget, run.answer)}>คัดลอกคำตอบ</button>`}
    ${!answered && run.status === "stopped" && html`<p>ไม่มีคำตอบ งานถูกหยุดหรือปิดไปก่อน</p>`}
    <${Steps} run=${run} />
    ${run.parent && html`<details><summary>โจทย์ที่ได้รับ</summary><pre class="received">${promptOf(run)}</pre></details>`}
  </section>`;
}

const ABOUT = {
  "Planner": "ตัววาง plan ที่ Claude ส่งงานให้ก่อนเขียน code",
  "ถามไขว้": "ให้อีกตัวตรวจข้อสงสัย: ยืนยัน แย้ง หรือไม่แน่ใจ ถ้าแย้ง คนเจอตอบกลับได้ 1 ครั้ง ข้อที่ยังไม่ลงตัว Claude ตัดสิน",
  "ผู้เชี่ยวชาญ": "แต่ละตัวได้หน้าที่คนละอย่าง และไม่เห็นคำตอบของกัน",
  "ปรึกษาทีม": "Hermes และ Antigravity ได้โจทย์เดียวกัน",
};
const TOKENS = {
  "Token เข้า": "token ที่ model อ่านใหม่ ไม่รวมส่วนที่อ่านจาก cache",
  "จาก cache": "ส่วนที่เคยส่งแล้ว model อ่านซ้ำจาก cache ซึ่งถูกกว่าปกติ",
  "Token ออก": "token ที่ model เขียนตอบ ขึ้น (ไม่ครบ) เมื่อบางตัวไม่ได้บันทึกไว้",
};

/* An "i" that explains the thing beside it while it is pointed at or focused. */
export function Info({ text }) {
  const bubble = useRef(null);
  const place = () => {       // slide the bubble back inside the sidebar or the window
    const el = bubble.current, side = el.closest(".side");
    el.style.left = "0px";
    const box = el.getBoundingClientRect(), edge = side ? side.getBoundingClientRect() : { left: 0, right: document.documentElement.clientWidth };
    el.style.left = `${Math.min(0, edge.right - 8 - box.right) + Math.max(0, edge.left + 8 - box.left)}px`;
  };
  return html`<span class="info" onPointerEnter=${place}>
    <button type="button" aria-label=${"คำอธิบาย: " + text} onFocus=${place}
      onKeyDown=${e => { if (e.key === "Escape") { e.stopPropagation(); e.target.blur(); } }}>i</button>
    <span class="tip" ref=${bubble} aria-hidden="true">${text}</span>
  </span>`;
}

function rounds(team) {
  const groups = new Map();
  for (const r of team) groups.set(r.group, [...(groups.get(r.group) || []), r]);
  let n = 0;
  return [...groups].map(([key, list]) => ({ key, list, title: list.every(r => r.agent === "helper") ? "Planner"
    : `${list.some(crossOf) ? "ถามไขว้" : list.every(r => faceOf(r) !== r.agent) ? "ผู้เชี่ยวชาญ" : "ปรึกษาทีม"} รอบ ${++n}` }));
}

export function reveal(id) {
  const card = document.getElementById("run-" + id);
  if (card) card.scrollIntoView({ block: "start" });
}

/* Tokens per agent, live: each tool logs its count after every step. A card leads to that agent's latest answer. */
function Usage({ runs, all, now, ready, onReveal }) {
  return html`<div class="usage" role="group" aria-label="Token ของแต่ละตัว">${FACES.map(([key, name]) => {
    const mine = runs.filter(r => faceOf(r) === key);
    if (!mine.length) return null;
    const run = mine.filter(r => r.status === "running").pop() || mine[mine.length - 1], { kind, text } = statusOf(run, all, now);
    const used = mine.filter(r => r.tokens).map(r => r.tokens), sum = k => used.reduce((a, t) => a + t[k], 0);
    const partial = used.length < mine.length || used.some(t => t.note);
    const cell = (label, k) => { const n = sum(k); return html`<span><small>${label}</small><b key=${n}>${count(n)}</b></span>`; };
    return html`<button type="button" key=${key} class=${`meter ${key} ${run.status}`} disabled=${!ready} onClick=${() => onReveal(run.id)}>
      <span class="who"><${Badge} agent=${key} />${name}${mine.length > 1 && html`<small>${mine.length} รอบ</small>`}<span class=${"s-" + kind} title=${text}>${ICON[kind]}</span></span>
      <span class="model">${models(run) || ROLE[key]}</span>
      ${used.length ? html`<span class="counts">${cell("เข้า", "input")}${cell("cache", "cache")}${cell("ออก", "output")}</span>`
        : html`<span class="none">${run.status === "running" ? "รอ token ชุดแรก" : "ไม่มีข้อมูล token"}</span>`}
      ${used.length > 0 && partial && html`<span class="none">นับได้บางส่วน</span>`}
    </button>`;
  })}</div>`;
}

/* Drawn from the job list first; tokens and the full prompt arrive with the details. */
export function JobHead({ id, runs, all, now, ready, picked, onLatest, onReveal }) {
  const root = runs.find(r => r.id === id);
  const used = runs.filter(r => r.tokens).map(r => r.tokens), sum = k => used.reduce((a, t) => a + t[k], 0);
  const partial = used.length < runs.length || used.some(t => t.note);
  const facts = [["Project", root.project], ["เริ่ม", when(root.start)],
    ["ใช้เวลา", span(Math.max(...runs.map(r => endOf(r, now))) - root.start)],
    ...(used.length ? [["Token เข้า", count(sum("input"))], ["จาก cache", count(sum("cache"))],
      ["Token ออก", count(sum("output")) + (partial ? " (ไม่ครบ)" : "")]] : [])].filter(f => f[1]);
  return html`<section class="jobHead" aria-label="งานที่เลือก">
      <div class="headRow"><${Chip} run=${root} runs=${all} now=${now} />
        ${picked && html`<button type="button" class="btn" onClick=${onLatest}>กลับไปงานล่าสุด (Esc)</button>`}</div>
      <h2 class="ask" tabindex="0">${promptOf(root)}</h2>
      <dl class="facts">${facts.map(([name, value]) => html`<div key=${name}><dt>${name}${TOKENS[name] && html`<${Info} text=${TOKENS[name]} />`}</dt><dd>${value}</dd></div>`)}</dl>
      <${Usage} runs=${runs} all=${all} now=${now} ready=${ready} onReveal=${onReveal} />
  </section>`;
}

export function Detail({ id, runs, all, now }) {
  const root = runs.find(r => r.id === id), team = runs.filter(r => r !== root), running = root.status === "running";
  const unsummed = !running && !root.findings && team.some(r => r.agent === "hermes" || r.agent === "agy");
  return html`<article>
    <h3 class="section">${running ? "Claude กำลังทำ" : "ผลลัพธ์จาก Claude"}</h3>
    <${RunCard} key=${root.id} run=${root} runs=${all} isLead=${true} now=${now} />
    ${unsummed && html`<p class="tokens">งานนี้ไม่มีสรุป finding</p>`}
    ${rounds(team).map(g => html`<div key=${g.key}><h3 class="section">${g.title}<${Info} text=${ABOUT[g.title.replace(/ รอบ \d+$/, "")]} /></h3>
      ${g.list.some(crossOf) && html`<${CrossTable} runs=${g.list} />`}
      <div class="round">${g.list.map(r => html`<${RunCard} key=${r.id} run=${r} runs=${all} isLead=${false} now=${now} />`)}</div></div>`)}
  </article>`;
}

/* Every request and answer of a job as messages, oldest first. The lead writes on the right. */
export function messages(root, runs) {
  const list = runs.flatMap(r => {
    const from = r === root ? "you" : root.agent, face = faceOf(r), talk = r !== root && talkOf(r);
    if (talk) return [{ id: r.id + "<", t: r.end, from: r.agent, to: talk.peer, text: r.status === "running" ? "" : r.answer, run: r, talk }];
    const cross = r !== root && crossOf(r);
    if (cross) {      // the checker answers the finder, and the finder answers back; the lead only passes the findings on
      const said = { id: r.id + "<", t: r.end, from: face, to: cross.peer, text: r.status === "running" ? "" : r.answer, run: r, cross };
      return cross.check ? [{ id: r.id + ">", t: r.start, from, to: face, text: promptOf(r), run: r, ask: true, about: cross.peer }, said] : [said];
    }
    return [{ id: r.id + ">", t: r.start, from, to: face, text: promptOf(r), run: r, ask: true },
      { id: r.id + "<", t: r.end, from: face, to: from, text: r.status === "running" ? "" : r.answer, run: r }];
  });
  const rank = m => m.run !== root ? 1 : m.ask ? 0 : 2;     // the job opens with its request and closes with its answer
  list.sort((a, b) => rank(a) - rank(b) || a.t - b.t);
  return list.flatMap((m, i) => {
    if (m.cross && !list.some((x, k) => k > i && x.cross && x.run.group === m.run.group)) {
      const mates = runs.filter(r => r.group === m.run.group && crossOf(r));
      return mates.some(r => r.status === "running") ? [m] : [m, { id: m.id + "end", end: true, rows: crossRows(mates), run: m.run }];
    }
    // say how each talk ended, after its last turn
    if (!m.talk || m.run.status === "running" || list.some((x, k) => k > i && x.talk && x.run.group === m.run.group)) return [m];
    const before = list.slice(0, i).reverse().find(x => x.talk && x.run.group === m.run.group);
    const agreed = m.run.status === "done" && m.talk.agree && Boolean(before && before.talk.agree);
    if (!agreed && root.status === "running" && m.run.status === "done" && root.steps.some(s => s.sid === m.run.group && !s.done)) return [m];
    return [m, { id: m.id + "end", end: true, agreed, run: m.run }];
  });
}

function Message({ m, lead, runs, now }) {
  if (m.end && m.rows) {
    const n = result => m.rows.filter(x => x.result === result).length;
    return html`<li class=${"outcome " + (n("open") ? "s-quiet" : "s-done")}>${Object.entries(CROSS).filter(([key]) => n(key)).map(([key, name]) => `${name} ${n(key)} ข้อ`).join(", ")}</li>`;
  }
  if (m.end) return html`<li class=${"outcome " + (m.agreed ? "s-done" : "s-quiet")}>${m.agreed ? "✓ Hermes กับ Antigravity เห็นตรงกัน"
    : m.run.status === "done" ? "ยังเห็นไม่ตรงกัน ส่งต่อให้ Claude ตัดสิน" : `${NAME[m.run.agent]} ตอบไม่ได้ ส่งต่อให้ Claude`}</li>`;
  const { run } = m, { kind, text } = statusOf(run, runs, now);
  const body = !m.ask && run.findings && !run.findings.bad ? m.text.replace(BLOCK, "") : m.text;     // the overview shows that block as a table
  return html`<li class=${`msg ${m.from}${m.from === lead ? " lead" : ""}`} id=${m.ask || m.talk || (m.cross && !m.cross.check) ? "run-" + run.id : undefined}>
    <${Badge} agent=${m.from} />
    <div class="bubble">
      <p class="route"><b>${NAME[m.from]}</b> ถึง ${NAME[m.to]}${m.about && ` ให้ตรวจ finding ของ ${NAME[m.about]}`}<span>${m.ask || run.status !== "running" ? clock(m.t) : ""}${m.ask ? "" : ` ใช้เวลา ${span(endOf(run, now) - run.start)}`}</span>
        ${m.talk && m.talk.agree != null && html`<span class=${m.talk.agree ? "s-done" : "s-quiet"}>${m.talk.agree ? "✓ เห็นด้วย" : "ยังไม่เห็นด้วย"}</span>`}
        ${m.cross && Object.entries(SAID).map(([key, [name, tone]]) => {
          const n = [...m.cross.said.values()].filter(x => x[0] === key).length;
          return n > 0 && html`<span key=${key} class=${tone}>${name} ${n}</span>`;
        })}</p>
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
  const members = FACES.filter(([key]) => team.some(r => faceOf(r) === key));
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
