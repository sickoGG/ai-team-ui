import http.client
import json
import re
import sqlite3
import sys
import tempfile
import threading
import time
import unittest
from datetime import datetime, timezone
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import server  # noqa: E402

ROW = '{"member":"hermes","location":"a.py:1","problem":"p","verdict":"fixed","reason":""}'


def block(*lines):
    return "```ai-team-findings\n" + "".join(x + "\n" for x in lines) + "```"


class FindingsTest(unittest.TestCase):
    def test_no_block(self):
        self.assertIsNone(server.parse_findings("plain answer"))

    def test_empty_block(self):
        self.assertEqual(server.parse_findings(block()), {"rows": [], "bad": 0})

    def test_last_block_wins_with_crlf(self):
        text = (block() + "\ntext\n" + block(ROW)).replace("\n", "\r\n")
        self.assertEqual(len(server.parse_findings(text)["rows"]), 1)

    def test_bad_lines_are_counted(self):
        bad = ["not json", "[1]", ROW.replace("hermes", "bob"), ROW.replace("fixed", "maybe"),
               ROW.replace("fixed", "rejected")]
        self.assertEqual(server.parse_findings(block(ROW, *bad))["bad"], len(bad))


class AgyPromptTest(unittest.TestCase):
    def prompt(self, content):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "conv" / ".system_generated" / "logs" / "transcript.jsonl"
            path.parent.mkdir(parents=True)
            path.write_text(json.dumps({"type": "USER_INPUT", "created_at": "2026-01-01T00:00:00Z",
                                        "content": content}), encoding="utf-8")
            return server.read_agy(path)[0]["prompt"]

    def test_script_preamble_is_removed(self):
        text = ("<USER_REQUEST>\n/plan Terminal commands are blocked in this session: x\n"
                "Read-only task: do not edit y\n\n[ai-team-talk from=hermes to=agy turn=2]\nhi")
        want = "[ai-team-talk from=hermes to=agy turn=2]\nhi"
        self.assertEqual(self.prompt(text + "\n</USER_REQUEST>\nmore"), want)
        cut = self.prompt(text + "\n<truncated 99 bytes>\nsystem text</PLAN>")
        self.assertTrue(cut.startswith(want))
        self.assertNotIn("system text", cut)


class AgyStepsTest(unittest.TestCase):
    def steps(self, *events):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "conv" / ".system_generated" / "logs" / "transcript.jsonl"
            path.parent.mkdir(parents=True)
            rows = [{"type": "USER_INPUT", "content": "hi", "step_index": 0}, *events]
            path.write_text("\n".join(json.dumps({"created_at": f"2026-01-01T00:00:0{i}Z", **e})
                                      for i, e in enumerate(rows)), encoding="utf-8")
            return server.read_agy(path)[0]["steps"]

    @staticmethod
    def plan(index, calls):
        return {"type": "PLANNER_RESPONSE", "step_index": index, "tool_calls": [{"name": "view_file"}] * calls}

    @staticmethod
    def result(index, status="DONE"):
        return {"type": "VIEW_FILE", "source": "MODEL", "status": status, "step_index": index}

    def test_parallel_calls_finish_on_their_own_result(self):
        a, b = self.steps(self.plan(1, 2), self.result(3), self.result(2, "ERROR"))
        self.assertEqual((a["done"] - a["t"], a["error"]), (2, True))
        self.assertEqual((b["done"] - b["t"], b["error"]), (1, False))

    def test_unfinished_call_waits_for_the_next_response(self):
        events = [self.plan(1, 2), self.result(2, "RUNNING"), self.result(3)]
        a, b = self.steps(*events)
        self.assertIsNone(a["done"])
        self.assertIsNotNone(b["done"])
        self.assertIsNotNone(self.steps(*events, self.plan(4, 0))[0]["done"])


class HermesTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        home, now = Path(tmp.name), time.time()
        self.old, self.now = now - 40 * server.DAY, now - 60
        db = sqlite3.connect(home / "state.db")
        db.executescript("create table sessions (id, model, cwd, started_at, ended_at);"
                         "create table messages (id integer primary key, session_id, role, content, tool_calls,"
                         " tool_call_id, timestamp, finish_reason);")
        for sid in ("long", "idle"):
            db.execute("insert into sessions values (?, 'p/m', '/x/demo', ?, null)", (sid, self.old))
            db.execute("insert into messages (session_id, role, content, timestamp) values (?, 'user', 'old', ?)",
                       (sid, self.old))
        calls = json.dumps([{"id": i, "function": {"name": "read_file", "arguments": "{}"}} for i in ("a", "b", "c")])
        for role, tool_calls, call_id, t in (("user", None, None, 0), ("assistant", calls, None, 1),
                                             ("tool", None, "b", 2), ("tool", None, "a", 5)):
            content = '{"output": "", "exit_code": 127, "error": null}\nnote' if call_id == "b" else "new"
            db.execute("insert into messages (session_id, role, content, tool_calls, tool_call_id, timestamp)"
                       " values ('long', ?, ?, ?, ?, ?)", (role, content, tool_calls, call_id, self.now + t))
        db.commit()
        db.close()
        for name, value in (("HERMES_DB", home / "state.db"), ("CLAUDE", home / "claude"), ("GEMINI", home / "gemini")):
            patch = mock.patch.object(server, name, value)
            patch.start()
            self.addCleanup(patch.stop)

    def test_old_session_with_a_new_request_is_shown(self):
        _, runs, problems = server.collect(1)
        self.assertEqual((problems, [r["id"] for r in runs]), ([], ["long:1"]))

    def test_parallel_calls_finish_on_their_own_result(self):
        run = server.collect(1)[1][0]
        self.assertEqual([s["done"] and round(s["done"] - self.now) for s in run["steps"]], [5, 2, None])
        self.assertEqual([s["error"] for s in run["steps"]], [False, True, False])

    def test_failed_tool_results(self):
        for content in ('{"error": "no file"}', '{"success": false}', '{"status": "blocked"}', '{"exit_code": -1}'):
            self.assertTrue(server.hermes_failed(content), content)
        for content in ('{"error": null, "exit_code": 0}', '{"content": "error: x"}', "Error in a web page", "[1]", ""):
            self.assertFalse(server.hermes_failed(content), content)


class HttpTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        home = Path(cls.tmp.name)
        (home / "claude" / "proj").mkdir(parents=True)
        stamp = datetime.fromtimestamp(time.time() - 60, timezone.utc).isoformat()
        events = [
            {"type": "user", "timestamp": stamp, "cwd": "/x/demo", "message": {"content": "/ai-team do it"}},
            {"type": "assistant", "timestamp": stamp, "message": {
                "model": "claude-x-1", "usage": {"input_tokens": 3, "cache_read_input_tokens": 5, "output_tokens": 7}, "stop_reason": "end_turn",
                "content": [{"type": "text", "text": "done\n" + block(ROW)}]}},
            {"type": "user", "timestamp": stamp, "message": {"content": "hello"}},
            {"type": "assistant", "timestamp": stamp, "message": {
                "model": "claude-x-1", "stop_reason": "end_turn", "content": [{"type": "text", "text": "hi"}]}}]
        (home / "claude" / "proj" / "s1.jsonl").write_text("\n".join(map(json.dumps, events)), encoding="utf-8")
        cls.patches = [mock.patch.object(server, "CLAUDE", home / "claude"),
                       mock.patch.object(server, "GEMINI", home / "gemini"),
                       mock.patch.object(server, "HERMES_DB", home / "none.db")]
        for p in cls.patches:
            p.start()
        server.CACHE.clear()
        cls.srv = server.Server(("127.0.0.1", 0), server.Handler)
        threading.Thread(target=cls.srv.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.srv.shutdown()
        cls.srv.server_close()
        for p in cls.patches:
            p.stop()
        server.CACHE.clear()
        cls.tmp.cleanup()

    def get(self, path, host="localhost"):
        c = http.client.HTTPConnection("127.0.0.1", self.srv.server_port, timeout=10)
        try:
            c.request("GET", path, headers={"Host": host})
            r = c.getresponse()
            return r.status, dict(r.getheaders()), r.read()
        finally:
            c.close()

    def test_foreign_host_is_refused_everywhere(self):
        for path in ("/", "/static/app.js", "/api/state"):
            self.assertEqual(self.get(path, "evil.example")[0], 403, path)

    def test_static_files(self):
        for url, (_, ctype) in server.STATIC.items():
            status, headers, body = self.get(url)
            self.assertEqual((status, headers["Content-Type"]), (200, ctype), url)
            self.assertTrue(body, url)

    def test_every_import_and_link_is_served(self):
        for name in re.findall(r'(?:href|src)="(/[^"]+)"', (ROOT / "index.html").read_text(encoding="utf-8")):
            self.assertIn(name, server.STATIC)
        for path in (ROOT / "static").glob("*.js"):
            for name in re.findall(r'from "\./([^"]+)"', path.read_text(encoding="utf-8")):
                self.assertIn("/static/" + name, server.STATIC)

    def test_other_files_are_not_served(self):
        for path in ("/server.py", "/static/../server.py", "/static/%2e%2e/server.py",
                     "/static/vendor/VERSION.md", "/index.html"):
            self.assertEqual(self.get(path)[0], 404, path)

    def test_csp_allows_no_inline_or_eval(self):
        csp = self.get("/")[1]["Content-Security-Policy"]
        self.assertIn("script-src 'self'", csp)
        self.assertNotIn("unsafe", csp)

    def test_api_shapes(self):
        data = json.loads(self.get("/api/state")[2])
        self.assertEqual(set(data), {"now", "problems", "session", "runs"})
        self.assertEqual(data["session"], "s1")
        # a team request counts even when no member left a log
        self.assertEqual([r["team"] for r in data["runs"]], [True, False])
        self.assertEqual(data["runs"][0]["tokens"], {"input": 3, "cache": 5, "output": 7, "note": ""})
        past = json.loads(self.get("/api/history?days=7&q=done")[2])
        self.assertEqual((past["total"], past["truncated"]), (1, False))
        job = json.loads(self.get("/api/job?id=s1:0")[2])["runs"][0]
        self.assertEqual(job["findings"]["rows"][0]["location"], "a.py:1")
        self.assertTrue({"prompt", "steps", "answer", "error", "group", "tokens"} <= set(job))


class SourceTest(unittest.TestCase):
    def test_no_html_injection_or_inline_code(self):
        for path in (ROOT / "static").glob("*.js"):
            self.assertNotRegex(path.read_text(encoding="utf-8"), r"innerHTML|insertAdjacentHTML|outerHTML", path.name)
        page = (ROOT / "index.html").read_text(encoding="utf-8")
        self.assertNotRegex(page, r"<style|style=|<script(?![^>]*\ssrc=)|\son\w+=")


if __name__ == "__main__":
    unittest.main()
