import { html, useLayoutEffect, useRef, useState } from "./vendor/htm-preact.js";
import { LANES, NAME, ROLE, clock, endOf, models, rootOf, span, statusOf } from "./format.js";
import { Chip } from "./views.js";

const STEPS = [60, 120, 300, 600, 900, 1800, 3600, 7200, 14400, 21600];     // axis tick spacing, seconds
const RANGES = [["job", "งานนี้"], ["30", "30 นาที"], ["180", "3 ชม."], ["1440", "24 ชม."]];

function graphWindow(runs, current, range, now) {
  const sel = runs.find(r => r.id === current);
  const root = sel && (range === "job" || endOf(sel, now) < now - 86400) && sel;     // old jobs only fit their own window
  if (!root) return [now - (+range || 30) * 60, now];
  const end = Math.max(...runs.filter(r => rootOf(r) === current).map(r => endOf(r, now)));
  const len = Math.max(end - root.start, 120), pad = len * .05;
  return [root.start - pad, root.start + len + pad];
}

function Graph({ runs, all, current, range, now, onPick }) {
  const box = useRef(null), frozen = useRef(null);
  const [W, setWidth] = useState(0);
  useLayoutEffect(() => {
    setWidth(box.current.clientWidth);      // first draw does not wait for the observer
    const watcher = new ResizeObserver(() => setWidth(box.current.clientWidth));
    watcher.observe(box.current);
    return () => watcher.disconnect();
  }, []);
  const narrow = W < 700, left = narrow ? 0 : 260;
  const [t0, t1] = graphWindow(runs, current, range, now);
  const x = t => left + (t - t0) / (t1 - t0) * (W - left);
  const pos = {}, bars = [], labels = [];
  let y = 6;
  for (const [key, name] of W ? LANES : []) {
    const mine = runs.filter(r => r.agent === key), rows = [];
    const top = y, barTop = y + (narrow ? 46 : 4);
    for (const r of mine.filter(r => endOf(r, now) > t0 && r.start < t1)) {
      const a = Math.min(W - 5, Math.max(left, x(r.start))), w = Math.max(5, Math.min(W, x(endOf(r, now))) - a);
      let k = rows.findIndex(e => e + 2 < a);
      if (k < 0) k = rows.length;
      rows[k] = a + w;
      pos[r.id] = { x: a, y: barTop + k * 18 };
      const title = `${NAME[key]} (${ROLE[key]}): ${r.title.slice(0, 120)} (${models(r)} ${statusOf(r, all, now).text}, ${span(endOf(r, now) - r.start)})`;
      // A changing tooltip text closes the tooltip, so the hovered bar keeps the text it had.
      const shown = frozen.current && frozen.current.id === r.id ? frozen.current.title : title;
      bars.push(html`<rect key=${r.id} x=${a} y=${barTop + k * 18} width=${w} height="14" rx="4" data-id=${rootOf(r)}
        class=${`${key} ${r.status}${rootOf(r) === current ? "" : " dim"}`}
        onPointerEnter=${() => { frozen.current = { id: r.id, title }; }}
        onPointerLeave=${() => { frozen.current = null; }}><title>${shown}</title></rect>`);
    }
    y = Math.max(barTop + rows.length * 18, top + 44) + 6;
    const busy = mine.filter(r => r.status === "running"), shownRun = busy[busy.length - 1] || mine[mine.length - 1];
    labels.push(html`<div key=${key} class=${"lane " + key} style=${{ top: top + "px", width: (narrow ? W : left - 20) + "px" }}>
      <div class="head"><i class="dot"></i><b>${name}</b>${shownRun && html`<${Chip} run=${shownRun} runs=${all} now=${now} />`}</div>
      <span class=${"sub" + (busy.length ? " busy" : "")}>${busy.length
        ? `${shownRun.doing}, ${span(now - shownRun.start)}${busy.length > 1 ? ` (อีก ${busy.length - 1} งาน)` : ""}`
        : shownRun ? `ล่าสุด ${clock(shownRun.end)}` : "ยังไม่มีงาน"}</span>
    </div>`);
  }
  const want = (t1 - t0) / (narrow ? 3 : 6), step = STEPS.find(v => v >= want) || STEPS[STEPS.length - 1];
  const ticks = [];
  for (let t = Math.ceil(t0 / step) * step; W && t < t1; t += step) ticks.push(t);
  const handoffs = runs.filter(r => r.parent === current && pos[r.parent] && pos[r.id]);   // hand-offs of the selected job
  return html`<div class="graph" ref=${box}>
    <svg height=${y + 18} onPointerDown=${e => e.target.dataset.id && onPick(e.target.dataset.id)}>
      ${ticks.map(t => html`<line key=${"l" + t} class="tick" x1=${x(t)} x2=${x(t)} y1="0" y2=${y} />`)}
      ${ticks.filter(t => x(t) < W - 36).map(t => html`<text key=${"t" + t} x=${x(t) + 4} y=${y + 12}>${clock(t)}</text>`)}
      ${handoffs.map(r => html`<path key=${"p" + r.id} d=${`M${pos[r.id].x + 1} ${pos[r.parent].y + 14}V${pos[r.id].y}`} />`)}
      ${bars}
    </svg>
    ${labels}
  </div>`;
}

export function Timeline({ open, onToggle, range, onRange, ...graph }) {
  return html`<section class="panel timeline" aria-label="Timeline">
    <div class="panelHead">
      <button type="button" class="toggle" aria-expanded=${open} onClick=${onToggle}>${open ? "▾" : "▸"} Timeline</button>
      ${open && html`<fieldset class="seg" aria-label="ช่วงเวลาในกราฟ">
        ${RANGES.map(([value, text]) => html`<label key=${value}>
          <input type="radio" name="range" value=${value} checked=${range === value} onChange=${() => onRange(value)} />${text}</label>`)}
      </fieldset>`}
    </div>
    ${open && html`<${Graph} range=${range} ...${graph} />`}
    ${open && html`<div class="legend">แท่งทึบ = กำลังทำ/เสร็จ · แท่งกลวง = พัง/หยุด · แท่งจาง = งานอื่น</div>`}
  </section>`;
}
