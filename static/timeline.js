import { html, useLayoutEffect, useRef, useState } from "./vendor/htm-preact.js";
import { FACES, ICON, LANES, NAME, ROLE, clock, endOf, faceOf, models, promptOf, rootOf, span, statusOf } from "./format.js";
import { Badge, Info } from "./views.js";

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
  const narrow = W < 600, left = narrow ? 0 : 190;
  const [t0, t1] = graphWindow(runs, current, range, now);
  const x = t => left + (t - t0) / (t1 - t0) * (W - left);
  const pos = {}, tracks = [], bars = [], labels = [];
  let y = 0;
  // "This job" has one lane per member that took part; the wider ranges always have the four agents.
  const job = range === "job" && runs.some(r => r.id === current) ? new Set(runs.filter(r => rootOf(r) === current).map(faceOf)) : null;
  const lanes = job ? FACES.filter(([key]) => job.has(key)) : LANES;
  const laneOf = r => job && job.has(faceOf(r)) ? faceOf(r) : r.agent;
  for (const [key, name] of W ? lanes : []) {
    const mine = runs.filter(r => laneOf(r) === key), rows = [], placed = [];
    for (const r of mine.filter(r => endOf(r, now) > t0 && r.start < t1)) {
      const a = Math.min(W - 5, Math.max(left, x(r.start))), w = Math.max(5, Math.min(W, x(endOf(r, now))) - a);
      let k = rows.findIndex(e => e + 2 < a);
      if (k < 0) k = rows.length;
      rows[k] = a + w;
      placed.push({ r, a, w, k });
    }
    const H = rows.length > 2 ? 12 : 22, pitch = H + 4;      // crowded lanes get thinner bars
    const top = y, trackTop = top + (narrow ? 42 : 0), trackH = Math.max(narrow ? 34 : 46, rows.length * pitch + 12);
    const barTop = trackTop + (trackH - rows.length * pitch + 4) / 2;
    tracks.push(html`<rect key=${"t" + key} class="track" x=${left} y=${trackTop} width=${W - left} height=${trackH} rx="6" />`);
    for (const { r, a, w, k } of placed) {
      const by = barTop + k * pitch, mineNow = rootOf(r) === current, length = span(endOf(r, now) - r.start);
      pos[r.id] = { x: a, y: by, h: H };
      const title = `${NAME[key]} (${ROLE[key]}): ${promptOf(r).slice(0, 120)} (${models(r)} ${statusOf(r, all, now).text}, ${length})`;
      // A changing tooltip text closes the tooltip, so the hovered bar keeps the text it had.
      const shown = frozen.current && frozen.current.id === r.id ? frozen.current.title : title;
      bars.push(html`<rect key=${r.id} x=${a} y=${by} width=${w} height=${H} rx=${Math.min(5, w / 3)} data-id=${rootOf(r)} data-run=${r.id}
        class=${`bar ${key} ${r.status}${mineNow ? "" : " dim"}`}
        onPointerEnter=${() => { frozen.current = { id: r.id, title }; }}
        onPointerLeave=${() => { frozen.current = null; }}><title>${shown}</title></rect>`);
      if (mineNow && H > 20 && w > 100) bars.push(html`<text key=${"d" + r.id} class=${`length ${key} ${r.status}`} x=${a + 9} y=${by + 15}>${length}</text>`);
    }
    y = trackTop + trackH + 6;
    const own = job ? mine.filter(r => rootOf(r) === current) : mine;      // another job's status would mislead here
    const busy = own.filter(r => r.status === "running"), shownRun = busy[busy.length - 1] || own[own.length - 1];
    const state = shownRun && statusOf(shownRun, all, now);
    labels.push(html`<div key=${key} class=${"lane " + key} style=${{ top: top + "px", width: (narrow ? W : left - 14) + "px" }}>
      <${Badge} agent=${key} /><div><b>${name}</b>
      <span class=${"sub" + (state ? " s-" + state.kind : "")}>${busy.length
        ? `${state.kind === "quiet" ? state.text : shownRun.doing}, ${span(now - shownRun.start)}${busy.length > 1 ? ` (อีก ${busy.length - 1} งาน)` : ""}`
        : shownRun ? `${ICON[state.kind]} ${state.text} ${clock(shownRun.end)}` : "ยังไม่มีงาน"}</span></div>
    </div>`);
  }
  const want = (t1 - t0) / (narrow ? 3 : 6), step = STEPS.find(v => v >= want) || STEPS[STEPS.length - 1];
  const ticks = [];
  for (let t = Math.ceil(t0 / step) * step; W && t < t1; t += step) ticks.push(t);
  const handoffs = runs.filter(r => r.parent === current && pos[r.parent] && pos[r.id]);   // hand-offs of the selected job
  return html`<div class="graph" ref=${box}>
    <svg height=${y + 18} onPointerDown=${e => e.target.dataset.id && onPick(e.target.dataset.id, e.target.dataset.run)}>
      ${tracks}
      ${ticks.map(t => html`<line key=${"l" + t} class="tick" x1=${x(t)} x2=${x(t)} y1="0" y2=${y} />`)}
      ${ticks.filter(t => x(t) < W - 36).map(t => html`<text key=${"t" + t} x=${x(t) + 4} y=${y + 12}>${clock(t)}</text>`)}
      ${handoffs.map(r => html`<path key=${"p" + r.id} pathLength="1" d=${`M${pos[r.id].x + 1} ${pos[r.parent].y + pos[r.parent].h}V${pos[r.id].y + 6}`} />`)}
      ${bars}
    </svg>
    ${labels}
  </div>`;
}

export function Timeline({ open, onToggle, range, onRange, motion, onMotion, ...graph }) {
  return html`<section class=${motion ? "timeline motion" : "timeline"} aria-label="Timeline">
    <div class="panelHead">
      <button type="button" class="toggle" aria-expanded=${open} onClick=${onToggle}>${open ? "▾" : "▸"} Timeline</button>
      <${Info} text="แต่ละแถวคือสมาชิก 1 ตัว แต่ละแท่งคือการทำงาน 1 ครั้ง ความยาวคือเวลาที่ใช้ เส้นตั้งคือการส่งงานต่อ กดแท่งเพื่อเปิดงานนั้น" />
      ${open && html`<label class="switch"><input type="checkbox" checked=${motion} onChange=${e => onMotion(e.target.checked)} />ภาพเคลื่อนไหว</label>`}
      ${open && html`<${Info} text="เปิดหรือปิดภาพเคลื่อนไหวของ Timeline การ์ดตอนเลื่อนหน้า และปุ่มกลับขึ้นบนสุด" />`}
      ${open && html`<fieldset class="seg" aria-label="ช่วงเวลาในกราฟ">
        ${RANGES.map(([value, text]) => html`<label key=${value}>
          <input type="radio" name="range" value=${value} checked=${range === value} onChange=${() => onRange(value)} />${text}</label>`)}
      </fieldset>`}
    </div>
    ${open && html`<${Graph} range=${range} ...${graph} />`}
    ${open && html`<div class="legend"><span><i class="key"></i>กำลังทำหรือเสร็จ</span><span><i class="key hollow"></i>พังหรือหยุด</span><span><i class="key faint"></i>งานอื่น</span></div>`}
  </section>`;
}
