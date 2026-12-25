"""AI Team dashboard: read-only local view of Claude Code, Hermes and Antigravity activity.

Reads the logs each tool already writes. Never writes to them, listens on 127.0.0.1 only.
Usage: python server.py [--port 8765] [--no-open]
"""
import argparse
import json
import re
import sqlite3
import threading
import time
import traceback
import webbrowser
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

HOME = Path.home()
CLAUDE = HOME / ".claude" / "projects"
HERMES_DB = HOME / "AppData" / "Local" / "hermes" / "state.db"
GEMINI = HOME / ".gemini"
HERE = Path(__file__).resolve().parent

DAY = 24 * 3600
MAX_DAYS = 90         # furthest back the history view can look
MAX_JOBS = 500        # most jobs one history answer carries
STALE = 620           # no log activity for this long = no longer running (tool calls may take 600 s)
TEAM_CALL = re.compile(r"(?<![\w./-])(ai-team|hermes-ask|hermes|agy)\s+[-\"'$\w]")
TEAM_PROMPT = re.compile(r"/ai-team(\s|$)")
BOILERPLATE = re.compile(
    r"^\s*(/plan )?(Terminal commands are blocked in this session:[^\n]*\n)?"
    r"(Read-only task: do not edit[^\n]*\n)?\s*")
# The review summary the ai-team skill asks the lead to end an answer with.
FINDINGS = re.compile(r"^```ai-team-findings[ \t]*\r?\n(.*?)^```[ \t]*\r?$", re.M | re.S)
MEMBERS = ("hermes", "agy", "hermes+agy")
VERDICTS = ("fixed", "rejected", "open")
# The only files served from disk. A request path is looked up here and never joined to a folder.
JS = "text/javascript; charset=utf-8"     # set by hand: mimetypes on Windows reads the registry
STATIC = {"/": ("index.html", "text/html; charset=utf-8"),
          "/static/app.css": ("static/app.css", "text/css; charset=utf-8"),
          **{f"/static/{name}.js": (f"static/{name}.js", JS)
             for name in ("app", "views", "timeline", "format", "markdown", "vendor/htm-preact")}}


def iso(s):
    try:
        return datetime.fromisoformat(s.replace("Z", "+00:00")).timestamp()
    except (AttributeError, ValueError):
        return 0.0


def base(path):
    return re.split(r"[\\/]", str(path).strip('"').rstrip("\\/"))[-1]


def parse_findings(text):
    """Rows of the last findings block in an answer, or None when it has no block."""
    blocks = FINDINGS.findall(text)
    if not blocks:
        return None
    rows, bad = [], 0
    for line in blocks[-1].splitlines():
        if not line.strip():
            continue
        try:
            d = json.loads(line)
            row = {k: d.get(k, "") for k in ("member", "location", "problem", "verdict", "reason")}
            if (not all(isinstance(v, str) for v in row.values()) or row["member"] not in MEMBERS
                    or row["verdict"] not in VERDICTS or not row["problem"]
                    or (row["verdict"] == "rejected" and not row["reason"])):
                raise ValueError(line)
            rows.append(row)
        except (ValueError, AttributeError):
            bad += 1
    return {"rows": rows, "bad": bad}


def tokens(rows, keys, note=""):
    """Sums usage dicts. keys = names for (new input, extra input, cache read, output). None = no data."""
    if not rows:
        return None
    new, extra, cache, out = (sum(int(u.get(k) or 0) for u in rows) if k else 0 for k in keys)
    return {"input": new + extra, "cache": cache, "output": out, "note": note}


def label(name, args):
    """Short description of a tool call. Never includes the command text itself."""
    args = args if isinstance(args, dict) else {}
    low = name.lower()
    f = next((args[k] for k in ("file_path", "path", "Path", "AbsolutePath", "TargetFile",
                                "notebook_path", "DirectoryPath") if args.get(k)), "")
    if low in ("read", "read_file", "view_file"):
        return f"อ่าน {base(f)}"
    if low in ("edit", "write", "notebookedit", "write_file", "write_to_file", "patch"):
        return f"แก้ {base(f)}"
    if low in ("grep", "glob", "grep_search", "search_files", "list_dir"):
        return "ค้นหาไฟล์"
    if low in ("websearch", "search_web", "web_search"):
        return "ค้นเว็บ"
    if low in ("agent", "task"):
        return f"ส่งงานให้ {args.get('subagent_type') or 'ผู้ช่วย'}: {args.get('description', '')}"
    if low == "skill":
        return f"ใช้ skill {args.get('skill', '')}"
    if low in ("bash", "powershell", "run_command", "terminal"):
        note = args.get("description") or args.get("toolSummary") or ""
        return str(note).strip('"') or "รันคำสั่ง"
    return name.split("__")[-1]


class Builder:
    """Turns a stream of log events into runs (one run = one request and its answer)."""

    def __init__(self, agent, source, project="", single=False):
        self.agent, self.source, self.project, self.single = agent, source, project, single
        self.runs, self.model = [], ""

    @property
    def cur(self):
        return self.runs[-1] if self.runs else None

    def prompt(self, t, text):
        if self.runs and self.single:
            return self.resume(t)
        self.runs.append({
            "id": f"{self.source}:{len(self.runs)}", "agent": self.agent, "models": [self.model] if self.model else [],
            "project": self.project, "prompt": text, "start": t, "end": t, "status": "open",
            "steps": [], "answer": "", "error": "", "parent": None, "group": None,
            "tokens": None, "findings": None})

    def resume(self, t):
        if self.cur:
            self.cur["status"], self.cur["end"] = "open", t

    def touch(self, t):
        if self.cur and t:
            self.cur["end"] = max(self.cur["end"], t)

    def step(self, t, name, args, sid=None):
        if not self.cur:
            return
        self.touch(t)
        self.cur.update(status="open", error="")    # new work after an answer means it was resumed
        command = str(args.get("command", "")) if isinstance(args, dict) else ""
        self.cur["steps"].append({
            "t": t, "label": label(name, args)[:160], "done": None, "error": False, "sid": sid,
            "team": name in ("Bash", "PowerShell") and bool(TEAM_CALL.search(command))})

    def result(self, t, sid=None, error=False):
        if not self.cur:
            return
        self.touch(t)
        for s in self.cur["steps"]:
            if s["done"] is None and (sid is None or s["sid"] == sid):
                s["done"], s["error"] = t, error

    def answer(self, t, text):
        if self.cur:
            self.touch(t)
            self.cur.update(answer=text, status="done", error="")
            found = parse_findings(text) if self.agent == "claude" else None
            if found:       # a later answer without a block does not erase it
                self.cur["findings"] = found

    def fail(self, t, text):
        if self.cur:
            self.touch(t)
            self.cur.update(status="failed", error=text[:2000])

    def set_model(self, model):
        if model and not model.startswith("<"):
            self.model = model
            if self.cur and model not in self.cur["models"]:
                self.cur["models"].append(model)    # a skill can switch model in the middle of a request


def lines(path):
    with open(path, encoding="utf-8", errors="replace") as fh:
        for raw in fh:
            try:
                yield json.loads(raw)
            except ValueError:      # a line still being written
                continue


def clean_prompt(text):
    name = re.search(r"<command-name>(.*?)</command-name>", text, re.S)
    if name:
        args = re.search(r"<command-args>(.*?)</command-args>", text, re.S)
        cmd = name.group(1).strip()
        return f"{cmd if cmd.startswith('/') else '/' + cmd} {args.group(1).strip() if args else ''}".strip()
    return re.sub(r"<system-reminder>.*?</system-reminder>", "", text, flags=re.S).strip()


def read_claude(path):
    sub = path.parent.name == "subagents"
    b = Builder("helper" if sub else "claude", path.stem, single=sub)
    usage = {}      # run id -> message id -> usage
    for d in lines(path):
        kind, t = d.get("type"), iso(d.get("timestamp"))
        msg = d.get("message") or {}
        content = msg.get("content")
        if d.get("cwd") and not b.project:
            b.project = base(d["cwd"])
        if kind == "user":
            blocks = content if isinstance(content, list) else [{"type": "text", "text": content or ""}]
            results = [x for x in blocks if x.get("type") == "tool_result"]
            for r in results:
                b.result(t, r.get("tool_use_id"), bool(r.get("is_error")))
            first = sub and not b.cur      # a forked skill starts with a "meta" message
            if results or d.get("isCompactSummary") or (d.get("isMeta") and not first):
                continue
            text = "\n".join(x.get("text", "") for x in blocks if x.get("type") == "text")
            if text.startswith("[Request interrupted"):
                if b.cur:
                    b.cur["status"] = "stopped"
                continue
            # Built-in commands (/model, /clear) start with <command-name>, skills with <command-message>.
            if text.startswith(("<local-command", "<bash-", "<command-name>")):
                continue
            origin = (d.get("origin") or {}).get("kind", "human")
            if b.cur and (text.startswith("<task-notification") or origin != "human"):
                b.resume(t)
            else:
                b.model = ""        # may have changed since the last request; the answer tells
                b.prompt(t, clean_prompt(text) or "(แนบไฟล์)")
        elif kind == "assistant":
            b.set_model(msg.get("model"))
            if b.cur and isinstance(msg.get("usage"), dict):
                usage.setdefault(b.cur["id"], {})[msg.get("id") or d.get("uuid")] = msg["usage"]
            for x in content if isinstance(content, list) else []:
                if x.get("name") == "SubagentHandback":     # how a subagent delivers its report
                    b.answer(t, (x.get("input") or {}).get("message", ""))
                elif x.get("type") == "tool_use":
                    b.step(t, x.get("name", ""), x.get("input"), x.get("id"))
                elif x.get("type") == "text" and d.get("isApiErrorMessage"):
                    b.fail(t, x.get("text", ""))
                elif x.get("type") == "text" and msg.get("stop_reason") == "end_turn":
                    b.answer(t, x.get("text", ""))
                else:
                    b.touch(t)
    for r in b.runs:
        r["tokens"] = tokens(list(usage.get(r["id"], {}).values()),
                             ("input_tokens", "cache_creation_input_tokens", "cache_read_input_tokens", "output_tokens"))
    if sub:
        for r in b.runs:
            r["session"] = path.parent.parent.name
    else:
        for r in b.runs:
            r["session"] = path.stem
    return b.runs


def agy_request(text):
    """The user's part of a logged message. The log cuts the middle out of a long one, closing tag included."""
    m = re.search(r"<USER_REQUEST>(.*?)</USER_REQUEST>", text, re.S)
    if m:
        return m.group(1).strip()
    m = re.search(r"<USER_REQUEST>(.*?)\n<truncated \d+ bytes>", text, re.S)
    return m.group(1).strip() + "\n(log ของ Antigravity ตัดข้อความที่เหลือ)" if m else text.strip()


def read_agy(path):
    b = Builder("agy", path.parents[2].name)
    usage = {}      # run id -> (usage rows, answers without usage)
    for d in lines(path):
        kind, t, text = d.get("type"), iso(d.get("created_at")), d.get("content") or ""
        if kind != "USER_INPUT":
            b.set_model(d.get("model"))
        if kind == "USER_INPUT":
            b.model = d.get("model") or b.model
            b.prompt(t, BOILERPLATE.sub("", agy_request(text), count=1))
        elif kind == "PLANNER_RESPONSE":
            if b.cur:
                rows = usage.setdefault(b.cur["id"], ([], []))
                rows["input_tokens" not in d].append(d)
            calls = d.get("tool_calls") or []
            # Calls carry no id. The result of the i-th one is logged at this step_index + i.
            b.result(t)     # whatever the previous response left open is over
            index = d.get("step_index")
            for i, c in enumerate(calls, 1):
                b.step(t, c.get("name", ""), c.get("args"), None if index is None else index + i)
            if text and not calls:
                b.answer(t, text)
        elif d.get("status") == "ERROR":
            b.result(t, d.get("step_index"), error=True)
            reason = [x for x in text.splitlines() if x.strip() and not x.startswith(("Created At:", "Completed At:"))]
            b.fail(t, reason[0] if reason else "Antigravity แจ้ง error โดยไม่บอกสาเหตุ")
        elif d.get("source") == "MODEL" and d.get("status") == "DONE":
            b.result(t, d.get("step_index"))
            if b.cur and b.cur["status"] == "failed":   # recovered after an error
                b.cur.update(status="open", error="")
    for r in b.runs:
        have, missing = usage.get(r["id"], ([], []))
        r["tokens"] = tokens(have, ("input_tokens", None, "cache_read_tokens", "output_tokens"),
                             "บางส่วน" if missing else "")
    # Antigravity stamps an answer when it starts writing; the file time tells when it finished.
    written = path.stat().st_mtime
    if b.cur and 0 < written - b.cur["end"] < 120:
        b.cur["end"] = written
    return b.runs


def read_hermes(since, problems):
    if not HERMES_DB.exists():
        return []
    db = sqlite3.connect(HERMES_DB.as_uri() + "?mode=ro", uri=True, timeout=2)
    db.row_factory = sqlite3.Row
    runs = []
    try:
        # By message time, so a session opened long ago still shows its recent requests.
        for s in db.execute("select * from sessions s where exists (select 1 from messages m where "
                            "m.session_id = s.id and m.timestamp > ?) order by started_at", (since,)).fetchall():
            try:
                runs += hermes_session(db, s)
            except (KeyError, TypeError, AttributeError, ValueError) as e:    # one bad session only
                problems.append(f"Hermes {s['id']}: {type(e).__name__}")
    finally:
        db.close()
    return runs


def hermes_failed(content):
    """A Hermes tool result is JSON, sometimes with a note after it. Plain text counts as fine."""
    try:
        result = json.JSONDecoder().raw_decode(content.lstrip())[0]
    except ValueError:
        return False
    return isinstance(result, dict) and bool(
        result.get("error") or result.get("success") is False or result.get("exit_code")
        or result.get("status") in ("error", "blocked"))


def hermes_session(db, s):
    b = Builder("hermes", s["id"], base(s["cwd"] or ""))
    b.model = (s["model"] or "").split("/")[-1]
    for m in db.execute("select role, content, tool_calls, tool_call_id, timestamp, finish_reason "
                        "from messages where session_id = ? order by id", (s["id"],)):
        t, text = float(m["timestamp"]), m["content"] or ""    # float() rejects NULL here, not later
        if m["role"] == "user":
            b.prompt(t, BOILERPLATE.sub("", text, count=1))
        elif m["role"] == "tool":
            b.result(t, m["tool_call_id"], hermes_failed(text))
        elif m["role"] == "assistant":
            calls = json.loads(m["tool_calls"]) if m["tool_calls"] else []
            for c in calls:
                fn = c.get("function") or {}
                try:
                    args = json.loads(fn.get("arguments") or "{}")
                except ValueError:
                    args = {}
                b.step(t, fn.get("name", ""), args, c.get("id"))
            if text and not calls:
                b.answer(t, text)
    if b.cur and b.cur["status"] == "open" and s["ended_at"]:
        b.fail(float(s["ended_at"]), "Hermes ปิดไปก่อนตอบ")
    row = dict(s)
    # Hermes counts per session, so it can only be shown when the session holds a single request.
    if len(b.runs) == 1 and any(row.get(k) for k in ("input_tokens", "output_tokens")):
        b.cur["tokens"] = tokens([row], ("input_tokens", "cache_write_tokens", "cache_read_tokens", "output_tokens"))
    return b.runs


def read_agy_log(path):
    """Runs that Antigravity ended with no response (e.g. quota). Only its CLI log records these."""
    found, conv = [], None
    with open(path, encoding="utf-8", errors="replace") as fh:
        for line in fh:
            if m := re.search(r"Created conversation ([0-9a-f-]{36})", line):
                conv = m.group(1)
            elif conv and (m := re.search(r"run ended with error and no response: (.*)", line)):
                found.append({"conv": conv, "error": m.group(1).strip()[:500]})   # the log has account data: keep only this
    return found


CACHE, LOCK = {}, threading.Lock()


def cached(path, reader):
    st = path.stat()
    key = (st.st_mtime_ns, st.st_size)
    hit = CACHE.get(path)
    if not hit or hit[0] != key:
        hit = CACHE[path] = (key, reader(path))
    return [dict(r) for r in hit[1]]


def prune(now):
    """Forgets parsed files that are gone or too old for any view."""
    for path, ((mtime_ns, _), _) in list(CACHE.items()):
        if mtime_ns / 1e9 < now - MAX_DAYS * DAY or not path.exists():
            del CACHE[path]


def collect(days=1):
    """All runs of the last days, with team runs attached to the Claude request that started them."""
    now = time.time()
    since = now - days * DAY
    prune(now)
    runs, problems = [], []
    sources = [(p, read_claude) for pattern in ("*/*.jsonl", "*/*/subagents/*.jsonl") for p in CLAUDE.glob(pattern)]
    sources += [(p, read_agy) for p in GEMINI.glob("antigravity*/brain/*/.system_generated/logs/transcript.jsonl")]
    for path, reader in sources:
        try:
            if path.stat().st_mtime > since:
                runs += cached(path, reader)
        except (OSError, KeyError, TypeError, AttributeError, ValueError) as e:
            problems.append(f"{path.name}: {type(e).__name__}")
    try:
        runs += read_hermes(since, problems)
    except (sqlite3.Error, OSError, KeyError, TypeError, AttributeError, ValueError) as e:
        problems.append(f"Hermes: {e}")

    failures = {}
    for path in GEMINI.glob("antigravity-cli/log/cli-*.log"):
        try:
            written = path.stat().st_mtime
            if written > since:
                for f in cached(path, read_agy_log):
                    failures[f["conv"]] = (written, f["error"])
        except OSError as e:
            problems.append(f"{path.name}: {type(e).__name__}")

    last = {}
    for r in runs:
        src = r["id"].rsplit(":", 1)[0]
        if src not in last or r["start"] >= last[src]["start"]:
            last[src] = r
    for r in runs:
        if r["status"] == "open":
            src = r["id"].rsplit(":", 1)[0]
            newest = last[src] is r
            written, error = failures.get(src, (0, ""))
            if r["agent"] == "agy" and newest and written >= r["end"] - 5:     # not an older failure of a resumed chat
                r.update(status="failed", error=error, end=max(r["end"], written))
            else:
                r["status"] = "running" if newest and now - r["end"] < STALE else "stopped"
    for r in runs:      # asked for the team, whether or not a member ever wrote a log
        r["team"] = r["agent"] == "claude" and bool(
            (TEAM_PROMPT.match(r["prompt"]) and (r["models"] or r["status"] == "running"))    # not if cancelled at once
            or any(s["label"] == "ใช้ skill ai-team" for s in r["steps"]))
    team = {r["session"] for r in runs if r["team"]}
    runs = [r for r in runs if r["end"] > since or r["status"] == "running"]

    leads = [r for r in runs if r["agent"] == "claude"]
    calls = [(s["t"], s["done"] or (now if r["status"] == "running" else r["end"]), s["sid"], r)
             for r in leads for s in r["steps"] if s["team"]]
    for r in runs:
        if r["agent"] == "helper":
            owner = [x for x in leads if x["session"] == r["session"] and x["start"] <= r["start"] + 2]
            if owner:
                lead = max(owner, key=lambda x: x["start"])
                r["parent"], r["group"] = lead["id"], r["id"]
        elif r["agent"] in ("hermes", "agy"):
            owner = [c for c in calls if c[0] - 5 <= r["start"] <= c[1] + 1]
            if owner:
                c = max(owner, key=lambda c: c[0])
                r["parent"], r["group"] = c[3]["id"], c[2]
    sessions = {r["id"]: r["session"] for r in leads}
    for r in runs:
        r["session"] = sessions.get(r["parent"] or r["id"])
        r["in_team"] = r["session"] in team
        waiting = [s["label"] for s in r["steps"] if s["done"] is None]
        r["doing"] = (waiting[-1] if waiting else "กำลังคิด") if r["status"] == "running" else ""
    return now, sorted(runs, key=lambda r: r["start"]), problems


def view(now, runs, problems):
    keys = ("id", "agent", "models", "project", "start", "end", "status", "parent", "doing", "session", "tokens", "team")
    # Current = the ai-team session the user typed in last, so it does not jump while several are working.
    current = max((r for r in runs if r["agent"] == "claude" and r["in_team"]),
                  key=lambda r: r["start"], default={}).get("session")
    return {"now": now, "problems": problems, "session": current,
            "runs": [{**{k: r[k] for k in keys}, "title": r["prompt"][:240]} for r in runs]}


def state():
    return view(*collect())


def history(days, query):
    """Same shape as state(), over a longer window, optionally only jobs whose text matches."""
    now, runs, problems = collect(days)
    query = query.strip().casefold()
    roots = [r for r in runs if not r["parent"]]
    if len(query) >= 2:     # a hit in a team answer brings the whole job
        hits = {r["parent"] or r["id"] for r in runs if query in f"{r['prompt']}\n{r['answer']}".casefold()}
        roots = [r for r in roots if r["id"] in hits]
    keep = {r["id"] for r in roots[-MAX_JOBS:]}      # runs are sorted oldest first
    data = view(now, [r for r in runs if (r["parent"] or r["id"]) in keep], problems)
    return {**data, "total": len(roots), "truncated": len(roots) > MAX_JOBS}


def job(job_id, days=1):
    _, runs, _ = collect(days)
    return {"runs": [{k: v for k, v in r.items() if k not in ("session", "in_team")}
                     for r in runs if r["id"] == job_id or r["parent"] == job_id]}


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        # Only answer to local host names, so a website cannot reach these logs via DNS rebinding.
        if self.headers.get("Host", "").rsplit(":", 1)[0] not in ("127.0.0.1", "localhost"):
            return self.reply(403, b"forbidden", "text/plain")
        url = urlparse(self.path)
        try:
            if url.path in STATIC:
                name, ctype = STATIC[url.path]
                return self.reply(200, (HERE / name).read_bytes(), ctype)
            if url.path in ("/api/state", "/api/job", "/api/history"):
                args = {k: v[0] for k, v in parse_qs(url.query).items()}
                days = int(args["days"]) if args.get("days", "").isdecimal() else 1
                days = min(max(days, 1), MAX_DAYS)
                with LOCK:
                    if url.path == "/api/state":
                        data = state()
                    elif url.path == "/api/history":
                        data = history(days, args.get("q", ""))
                    else:
                        data = job(args.get("id", ""), days)
                return self.reply(200, json.dumps(data, ensure_ascii=False).encode(), "application/json")
            self.reply(404, b"not found", "text/plain")
        except (ConnectionError, TimeoutError):
            pass
        except Exception as e:      # tell the page why, instead of dropping the connection
            traceback.print_exc()
            try:
                reason = f"{type(e).__name__}: {e}"[:200]
                self.reply(500, reason.encode(errors="replace"), "text/plain; charset=utf-8")
            except (ConnectionError, TimeoutError):
                pass

    def reply(self, code, body, ctype):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Security-Policy",
                         "default-src 'none'; style-src 'self'; script-src 'self'; "
                         "connect-src 'self'; img-src data:; frame-ancestors 'none'; base-uri 'none'")
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


class Server(ThreadingHTTPServer):
    allow_reuse_address = False     # on Windows, reuse would let two copies share the port
    daemon_threads = True


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=8765)
    ap.add_argument("--no-open", action="store_true")
    a = ap.parse_args()
    url = f"http://localhost:{a.port}"
    try:
        srv = Server(("127.0.0.1", a.port), Handler)
    except OSError:
        print(f"Port {a.port} is already in use. If the dashboard is already open, use {url}")
        if not a.no_open:
            webbrowser.open(url)
        return
    print(f"AI Team dashboard: {url}  (Ctrl+C to stop)", flush=True)
    if not a.no_open:
        webbrowser.open(url)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
