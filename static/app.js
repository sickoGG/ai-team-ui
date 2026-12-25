import { html, render, useEffect, useRef, useState } from "./vendor/htm-preact.js";
import { LANES, STATE, inSession, rootOf, teamJobs, when } from "./format.js";
import { Chat, Detail, Empty, Info, JobHead, JobList, reveal } from "./views.js";
import { Timeline } from "./timeline.js";

const THEMES = { auto: "ธีม: ตามระบบ", light: "ธีม: สว่าง", dark: "ธีม: มืด" };
const DAYS = [["1", "24 ชั่วโมง"], ["7", "7 วัน"], ["30", "30 วัน"], ["90", "90 วัน"]];
const FILTERS = [["all", "ทั้งหมด"], ["running", "กำลังทำ"], ["failed", "พัง"]];
const canNotify = "Notification" in window;

async function get(url, ms = 10000) {
  const r = await fetch(url, { signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error(`${r.status} ${(await r.text()).slice(0, 200)}`);
  return r.json();
}

function merge(live, hist) {      // the live answer always wins over the older history snapshot
  if (!live || !hist) return live;
  const runs = new Map([...hist.runs, ...live.runs].map(r => [r.id, r]));
  return { ...live, session: live.session || hist.session, runs: [...runs.values()].sort((a, b) => a.start - b.start) };
}

function useStored(key, fallback) {
  const [value, setValue] = useState(() => localStorage.getItem(key) || fallback);
  return [value, next => { localStorage.setItem(key, next); setValue(next); }];
}

function fromHash() {
  const p = new URLSearchParams(location.hash.slice(1));
  return { job: p.get("job"), view: p.get("view") === "chat" ? "chat" : "overview", days: DAYS.some(d => d[0] === p.get("days")) ? p.get("days") : "1" };
}
const start = fromHash();

function sessionGroups(runs) {
  const first = new Map();      // session id -> its first request
  for (const r of runs) if (r.agent === "claude" && r.session && !first.has(r.session)) first.set(r.session, r);
  const projects = new Map();
  for (const r of [...first.values()].reverse()) {
    const name = r.project || "(ไม่ทราบ project)";
    projects.set(name, [...(projects.get(name) || []), r]);
  }
  return [...projects];
}

function SessionSelect({ runs, value, onChange }) {
  const held = useRef([]), focused = useRef(false);
  if (!focused.current || !held.current.length) held.current = sessionGroups(runs);     // not rebuilt while in use
  const known = value === "*" || held.current.some(([, list]) => list.some(r => r.session === value));
  return html`<select aria-label="เลือก session" value=${known ? value : ""} onChange=${e => onChange(e.target.value)}
      onfocus=${() => { focused.current = true; }} onblur=${() => { focused.current = false; }}>
    <option value="">session ทีมล่าสุด</option><option value="*">ทุก session</option>
    ${held.current.map(([name, list]) => html`<optgroup key=${name} label=${name}>
      ${list.map(r => html`<option key=${r.session} value=${r.session}>${when(r.start)} ${r.title.slice(0, 60)}</option>`)}
    </optgroup>`)}
  </select>`;
}

/* Back to the top, with a ring that shows how far down the page is. */
function ToTop({ motion }) {
  const [at, setAt] = useState({ shown: false, done: 0 });
  const [going, setGoing] = useState(false);       // plays the take-off once per click
  const measure = () => {
    const room = document.documentElement.scrollHeight - innerHeight;
    const next = { shown: scrollY > 400, done: room > 0 ? Math.round(Math.min(1, scrollY / room) * 100) / 100 : 0 };
    setAt(old => old.shown === next.shown && old.done === next.done ? old : next);
  };
  useEffect(measure);       // the page also grows while nobody scrolls
  useEffect(() => {
    addEventListener("scroll", measure, { passive: true });
    addEventListener("resize", measure);
    return () => { removeEventListener("scroll", measure); removeEventListener("resize", measure); };
  }, []);
  return html`<button type="button" class=${`toTop${at.shown || going ? " shown" : ""}${motion ? " motion" : ""}${going ? " go" : ""}`}
    aria-label="กลับขึ้นบนสุด" title="กลับขึ้นบนสุด" onAnimationEnd=${() => setGoing(false)}
    onClick=${() => { setGoing(motion); scrollTo({ top: 0, behavior: motion ? "smooth" : "instant" }); }}>
    <svg viewBox="0 0 48 48" aria-hidden="true">
      <circle class="rail" cx="24" cy="24" r="21" />
      <circle class="done" cx="24" cy="24" r="21" pathLength="1" stroke-dashoffset=${1 - at.done} />
      <path d="M24 32V17M17.5 23.5 24 17l6.5 6.5" />
    </svg>
  </button>`;
}

function App() {
  const [live, setLive] = useState(null);
  const [now, setNow] = useState(Date.now() / 1000);
  const [beat, setBeat] = useState(0);              // counts successful polls
  const [updated, setUpdated] = useState("");
  const [failure, setFailure] = useState("");       // set = what is on screen is no longer live
  const [hist, setHist] = useState(null);           // one-off answer of /api/history
  const [query, setQuery] = useState("");
  const [typed, setTyped] = useState("");
  const [days, setDays] = useState(start.days);
  const [note, setNote] = useState("");
  const [loadingHistory, setLoadingHistory] = useState(start.days !== "1");
  const [session, setSession] = useState("");
  const [picked, setPicked] = useState(start.job);
  const [tab, setTab] = useState(start.view);       // overview | chat
  const [who, setWho] = useState("all");            // whose messages the chat shows
  const [status, setStatus] = useState("all");
  const [team, setTeam] = useStored("team", "1");
  const [range, setRange] = useStored("range", "job");
  const [timeline, setTimeline] = useStored("timeline", "1");
  const [theme, setTheme] = useStored("theme", "auto");
  const [motion, setMotion] = useStored("motion", matchMedia("(prefers-reduced-motion: reduce)").matches ? "0" : "1");
  const [notify, setNotify] = useState(canNotify && Notification.permission === "granted" && localStorage.getItem("notify") === "1");
  const [notifyNote, setNotifyNote] = useState("");
  const [detail, setDetail] = useState(null);       // { id, key, runs }
  const [detailError, setDetailError] = useState("");

  const skew = useRef(0), asked = useRef(0), restore = useRef(start.job), wanted = useRef(null), loading = useRef(null);
  const seen = useRef(new Map());                   // run id -> status at the previous poll
  const settings = useRef({}), search = useRef(null), main = useRef(null);
  settings.current = { session, team: team === "1", notify, hist };

  const full = merge(live, hist);
  let data = null;
  if (full) {
    let runs;
    if (query && hist) {      // search results, refreshed from the live data where it has the same run
      const fresh = new Map(full.runs.map(r => [r.id, r]));
      runs = hist.runs.map(r => fresh.get(r.id) || r);
    } else runs = full.runs.filter(r => inSession(r, session, full.session));
    data = { ...full, runs };
  }
  const runs = data ? data.runs : [];
  // Search results are shown as found, whatever the team filter says.
  const jobs = (query ? runs.filter(r => !r.parent) : teamJobs(runs, team === "1")).reverse();
  // The picked job stays listed when its status moves out of the filter, so list and detail agree.
  const listed = status === "all" ? jobs : jobs.filter(r => r.status === status || r.id === picked);
  const chosen = picked && runs.some(r => r.id === picked) ? picked : null;
  const current = chosen || (listed.find(r => r.status === "running") || listed[0] || {}).id || null;
  wanted.current = current;

  function watch(next) {
    const s = settings.current, all = merge(next, s.hist);
    const mine = new Set(teamJobs(next.runs.filter(r => inSession(r, s.session, all.session)), s.team)
      .filter(r => r.agent === "claude").map(r => r.id));
    for (const r of next.runs) {
      if (seen.current.get(r.id) === "running" && r.status !== "running" && mine.has(r.id)) announce(r);
      seen.current.set(r.id, r.status);       // nothing is "running" before the first load, so it stays silent
    }
  }
  function announce(r) {
    if (document.hidden || !document.hasFocus()) {
      if (r.status !== "done") document.title = "✗ AI Team";
      else if (!document.title.startsWith("✗")) document.title = "✓ AI Team";
    }
    if (settings.current.notify && Notification.permission === "granted") {
      try { new Notification(`AI Team: งาน${STATE[r.status]}`, { body: r.title.slice(0, 120), tag: r.id + r.end }); }
      catch (e) { setNotifyNote("(browser นี้แจ้งเตือนไม่ได้)"); }
    }
  }

  useEffect(() => {      // poll /api/state: every 2 s, slower while hidden, never stopped
    let timer = 0, busy = false, stale = false;
    async function poll() {
      if (busy) return;
      busy = true;
      clearTimeout(timer);
      try {
        const next = await get("/api/state");
        skew.current = next.now - Date.now() / 1000;
        stale = false;
        watch(next);
        setLive(next);
        setNow(next.now);
        setBeat(n => n + 1);
        setFailure("");
        setUpdated(new Date().toLocaleTimeString("th-TH"));
      } catch (e) {
        stale = true;
        setFailure(e.message === "Failed to fetch" || e.name === "TimeoutError"
          ? "ต่อ server ไม่ได้ ข้อมูลอาจเก่า เปิดใหม่ด้วยคำสั่ง ai-team-ui" : "โหลดข้อมูลไม่ได้: " + e.message);
      }
      busy = false;
      timer = setTimeout(poll, document.hidden ? 10000 : 2000);
    }
    const tick = setInterval(() => { if (!stale) setNow(Date.now() / 1000 + skew.current); }, 1000);  // no counting on old data
    const seenByUser = () => { document.title = "AI Team"; };
    const visible = () => { if (!document.hidden) { seenByUser(); poll(); } };
    addEventListener("focus", seenByUser);
    document.addEventListener("visibilitychange", visible);
    poll();
    return () => { clearTimeout(timer); clearInterval(tick); removeEventListener("focus", seenByUser); document.removeEventListener("visibilitychange", visible); };
  }, []);

  async function loadHistory(wantDays, text, keepPick) {     // fetched on demand only; the poll stays on the last 24 hours
    const turn = ++asked.current, trimmed = text.trim(), q = trimmed.length > 1 ? trimmed : "";
    let found = null, message = "";
    if (wantDays !== "1" || q) {
      setLoadingHistory(true);
      setNote("กำลังโหลด");
      try {
        found = await get(`/api/history?days=${wantDays}&q=${encodeURIComponent(q)}`, 30000);
        message = `${q ? "พบ" : "มี"} ${found.total} งาน${found.truncated ? ` แสดง ${found.runs.filter(r => !r.parent).length} งานล่าสุด` : ""}`;
      } catch (e) {
        if (turn === asked.current) { setNote("โหลดประวัติไม่ได้: " + e.message); setLoadingHistory(false); }
        return;
      }
    }
    if (turn !== asked.current) return;       // a newer request replaced this one
    setLoadingHistory(false);
    setHist(found);
    setQuery(q);
    if (!keepPick) setPicked(null);
    setDetail(null);
    setNote(trimmed && !q ? "พิมพ์อย่างน้อย 2 ตัวอักษรเพื่อค้น" : message);
  }
  useEffect(() => { if (start.days !== "1") loadHistory(start.days, "", true); }, []);

  const ready = Boolean(full) && !loadingHistory;
  useEffect(() => {
    if (!ready) return;
    if (restore.current) {      // a job from the address bar may sit in another session
      const r = full.runs.find(x => x.id === restore.current);
      restore.current = null;
      if (r && !runs.includes(r)) setSession(r.session || "*");
      return;
    }
    if (picked && !chosen) setPicked(null);
  });
  useEffect(() => {
    const p = new URLSearchParams();
    if (picked) p.set("job", picked);
    if (days !== "1") p.set("days", days);
    if (tab === "chat") p.set("view", tab);
    const hash = p.toString();
    history.replaceState(null, "", hash ? "#" + hash : location.pathname);
  }, [picked, days, tab]);

  const key = current && JSON.stringify([current, days, runs.filter(r => rootOf(r) === current).map(r => [r.id, r.status, r.end, r.doing])]);
  useEffect(() => {      // fetch the job again only when it changed; a failed fetch is retried on the next poll
    if (!current || failure || loading.current === key || (detail && detail.key === key)) return;
    loading.current = key;
    get(`/api/job?days=${days}&id=${encodeURIComponent(current)}`, 30000).then(answer => {
      if (wanted.current !== current) return;      // the user moved on
      setDetailError("");
      if (answer.runs.some(r => r.id === current)) setDetail({ id: current, key, runs: answer.runs });
      else setPicked(null);
    }).catch(e => { if (wanted.current === current) setDetailError("โหลดรายละเอียดไม่ได้: " + e.message); })
      .finally(() => { if (loading.current === key) loading.current = null; });
  }, [key, beat, failure]);

  useEffect(() => {
    if (theme === "auto") delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = theme;
  }, [theme]);

  function pick(id) {
    setPicked(id);
    setDetailError("");
    if (main.current && (innerWidth <= 760 || main.current.getBoundingClientRect().top < 0)) main.current.scrollIntoView();
  }
  function show(run) {
    setWho("all");      // the chat may be hiding this member
    setTimeout(() => reveal(run));
  }
  function pickBar(id, run) {     // a team bar of the open job leads to that member's answer
    if (id === current && run !== id) reveal(run);
    else pick(id);
  }
  function step(by) {
    if (!listed.length) return;
    const at = listed.findIndex(r => r.id === current);
    const next = listed[Math.min(listed.length - 1, Math.max(0, at + by))];
    setPicked(next.id);
    const button = [...document.querySelectorAll(".job")].find(n => n.dataset.id === next.id);
    if (button) { button.focus({ preventScroll: true }); button.scrollIntoView({ block: "nearest" }); }
  }
  const keys = useRef(null);
  keys.current = e => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.target.closest("input, select, textarea")) return;
    const inList = e.target.closest(".jobs");
    if (e.key === "/") search.current.focus();
    else if (e.key === "j" || (inList && e.key === "ArrowDown")) step(1);
    else if (e.key === "k" || (inList && e.key === "ArrowUp")) step(-1);
    else if (e.key === "Escape" && picked) pick(null);
    else return;
    e.preventDefault();
  };
  useEffect(() => {
    const on = e => keys.current(e);
    document.addEventListener("keydown", on);
    return () => document.removeEventListener("keydown", on);
  }, []);

  async function changeNotify(e) {
    const box = e.target;
    const want = box.checked;
    const denied = want && await Notification.requestPermission() !== "granted";
    if (denied) box.checked = false;
    setNotify(want && !denied);
    setNotifyNote(denied ? "(browser ไม่อนุญาต)" : "");
    localStorage.setItem("notify", want && !denied ? "1" : "0");
  }
  function reset() {
    setStatus("all");
    setTeam("0");
    setSession("*");
    setTyped("");
    if (query) loadHistory(days, "", false);
  }

  const busy = LANES.filter(([k]) => runs.some(r => r.agent === k && r.status === "running")).map(l => l[1]);
  const problems = data && data.problems.length ? "อ่าน log ไม่ได้บางส่วน: " + data.problems.join(", ") : "";
  const shown = detail && detail.id === current ? detail : null;
  const extra = new Map(shown ? shown.runs.map(r => [r.id, r]) : []);
  const headRuns = runs.filter(r => rootOf(r) === current).map(r => ({ ...extra.get(r.id), ...r }));    // status and tokens from the latest poll
  const filtered = status !== "all" || Boolean(query) || team === "1" || session !== "*";
  const count = value => value === "all" ? jobs.length : jobs.filter(r => r.status === value).length;

  return html`<div class=${"app" + (failure ? " stale" : "") + (motion === "1" ? " scrollfx" : "")}>
    <header class="top">
      <h1>AI Team</h1>
      <div class=${"summary" + (busy.length ? " busy" : "")} role="status">${!data ? "กำลังโหลด" : busy.length ? "กำลังทำ: " + busy.join(", ") : "ทุกตัวว่าง"}</div>
      <span class="updated">${updated && "อัปเดต " + updated}</span>
      <button type="button" class="btn" onClick=${() => setTheme(theme === "auto" ? "light" : theme === "light" ? "dark" : "auto")}>${THEMES[theme] || THEMES.auto}</button>
    </header>
    ${(failure || detailError || problems) && html`<div class="alert" role="alert">${failure || detailError || problems}</div>`}
    <div class="main">
      <nav class="side" aria-label="รายการงาน">
        <div class="filters">
          <form class="row" onSubmit=${e => { e.preventDefault(); loadHistory(days, typed, false); }}>
            <input ref=${search} type="search" placeholder="ค้นในโจทย์และคำตอบ ( / )" aria-label="ค้นหา" value=${typed}
              onInput=${e => { setTyped(e.target.value); if (!e.target.value && query) loadHistory(days, "", false); }} />
            <button class="btn">ค้นหา</button>
          </form>
          <${SessionSelect} runs=${full ? full.runs : []} value=${session} onChange=${v => { setSession(v); setPicked(null); }} />
          <div class="row">
            <select aria-label="ย้อนหลัง" value=${days} onChange=${e => { setDays(e.target.value); loadHistory(e.target.value, typed, false); }}>
              ${DAYS.map(([v, text]) => html`<option key=${v} value=${v}>${text}</option>`)}
            </select>
            <button type="button" class="btn" onClick=${() => loadHistory(days, typed, false)}>โหลดใหม่</button>
          </div>
          ${note && html`<div class="note" role="status">${note}</div>`}
          <div class="seg wide" role="group" aria-label="กรองตามสถานะ">
            ${FILTERS.map(([v, text]) => html`<button type="button" key=${v} aria-pressed=${status === v}
              onClick=${() => { setStatus(v); setPicked(null); }}>${text} <small>${count(v)}</small></button>`)}
          </div>
          <div class="check"><label class="check"><input type="checkbox" checked=${team === "1"} onChange=${e => setTeam(e.target.checked ? "1" : "0")} />เฉพาะงานที่ใช้ทีม</label>
            <${Info} text="แสดงงานที่สั่ง /ai-team หรือมีสมาชิกทีมช่วย ติ๊กออกเพื่อดูทุกงาน" /></div>
          <label class="check"><input type="checkbox" checked=${notify} disabled=${!canNotify} onChange=${changeNotify} />แจ้งเตือนเมื่องานจบ <small>${notifyNote}</small></label>
        </div>
        <${JobList} jobs=${listed} runs=${runs} all=${full ? full.runs : []} current=${current} now=${now} onPick=${pick} />
        <p class="hint">j / k เลื่อนงาน · Esc กลับงานล่าสุด</p>
      </nav>
      <main class="detail" ref=${main}>
        ${headRuns.length > 0 && html`<${JobHead} id=${current} runs=${headRuns} all=${full.runs} now=${now} ready=${Boolean(shown)}
          picked=${Boolean(chosen)} onLatest=${() => pick(null)} onReveal=${show} />
          <div class="seg tabs" role="group" aria-label="มุมมอง">
            ${[["overview", "ภาพรวม"], ["chat", "บทสนทนา"]].map(([v, text]) => html`<button type="button" key=${v} aria-pressed=${tab === v}
              onClick=${() => setTab(v)}>${text}</button>`)}</div>`}
        ${data && (tab === "overview" || !headRuns.length) && html`<${Timeline} open=${timeline === "1"} onToggle=${() => setTimeline(timeline === "1" ? "0" : "1")}
      range=${range} onRange=${setRange} motion=${motion === "1"} onMotion=${on => setMotion(on ? "1" : "0")} runs=${runs} all=${full.runs} current=${current} now=${now} onPick=${pickBar} />`}
        ${shown && tab === "chat" ? html`<${Chat} key=${shown.id} id=${shown.id} runs=${shown.runs} all=${full.runs} now=${now} who=${who} onWho=${setWho} />`
          : shown ? html`<${Detail} key=${shown.id} id=${shown.id} runs=${shown.runs} all=${full.runs} now=${now} />`
          : !data || current ? html`<div class="panel loading" role="status">กำลังโหลด</div>`
          : html`<${Empty} title=${query ? "ไม่พบงานที่ค้นหา" : jobs.length ? "ไม่มีงานในตัวกรองนี้" : "ยังไม่มีงานให้แสดง"}
              action=${filtered ? "ล้างตัวกรอง แสดงทุกงาน" : ""} onAction=${reset} />`}
      </main>
    </div>
    <${ToTop} motion=${motion === "1"} />
  </div>`;
}

const mount = document.getElementById("app");
mount.replaceChildren();
render(html`<${App} />`, mount);
