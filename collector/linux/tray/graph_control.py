"""Local, owned graph process controller. No model task or private history by default."""
import argparse
import http.client
import json
import os
from pathlib import Path
import queue
import re
import signal
import subprocess
import threading
from urllib.parse import urlsplit

VENDORS = ("dsh", "kimi-code", "minimax-code")
ROOT = Path(__file__).resolve().parents[3]

def parse_args(argv=None):
    p = argparse.ArgumentParser(description="CLI Graph Linux tray")
    p.add_argument("--dlc", action="append", choices=VENDORS, default=[])
    p.add_argument("--sessions", action="store_true")
    p.add_argument("--session-dlc", action="append", choices=VENDORS, default=[])
    p.add_argument("--remember-workspaces", action="store_true")
    p.add_argument("--self-test", action="store_true", help="Process-only local controller test; no GUI or sessions")
    a = p.parse_args(argv)
    if len(set(a.dlc)) != len(a.dlc) or len(set(a.session_dlc)) != len(a.session_dlc):
        p.error("DLC selection cannot be repeated")
    if not set(a.session_dlc).issubset(a.dlc) or (a.session_dlc or a.remember_workspaces) and not a.sessions:
        p.error("Select the process DLC first; sessions must be explicitly enabled")
    if a.self_test and a.sessions:
        p.error("Self-test never reads sessions")
    return a

def graph_flags(a):
    flags = [x for d in a.dlc for x in ("--dlc", d)]
    if a.sessions:
        flags += ["--sessions"] + [x for d in a.session_dlc for x in ("--session-dlc", d)]
    if a.remember_workspaces:
        flags.append("--remember-workspaces")
    return flags

class GraphController:
    def __init__(self, flags=(), root=ROOT):
        self.child = None
        self.url = None
        self._closing = False
        self.port = None
        self.token = None
        self.origin = None
        root = Path(root).resolve()
        if not (root / "graph/core-server.mjs").is_file():
            raise RuntimeError("GRAPH_DIRECTORY_NOT_FOUND")
        try:
            self.child = subprocess.Popen(["node", "graph/core-server.mjs", "--tray-control", *flags],
                                         cwd=root, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                         stderr=subprocess.DEVNULL, start_new_session=True)
        except FileNotFoundError:
            raise RuntimeError("GRAPH_NODE_MISSING") from None
        except OSError:
            raise RuntimeError("GRAPH_START_PROCESS_FAILED") from None
        ready = queue.Queue(maxsize=1)
        def drain():
            try:
                for line in iter(lambda: self.child.stdout.readline(4096), b""):
                    if len(line)<4096 and line.endswith(b"\n") and line.startswith(b"GRAPH_READY ") and self.url is None:
                        try: ready.put_nowait(line[12:].strip().decode("ascii"))
                        except (queue.Full, UnicodeError): pass
            finally:
                try: ready.put_nowait(None)
                except queue.Full: pass
        threading.Thread(target=drain, daemon=True).start()
        try:
            try: raw = ready.get(timeout=20)
            except queue.Empty: raise RuntimeError("GRAPH_READY_TIMEOUT") from None
            if raw is None: raise RuntimeError("GRAPH_CHILD_EXITED")
            u = urlsplit(raw)
            if (u.scheme != "http" or u.hostname != "127.0.0.1" or not u.port
                    or u.netloc != f"127.0.0.1:{u.port}" or u.path != "/" or u.query
                    or not re.fullmatch("[0-9a-f]{64}", u.fragment)):
                raise RuntimeError("GRAPH_LOCAL_ENDPOINT_INVALID")
            self.url, self.port, self.token = raw, u.port, u.fragment
            self.origin = f"http://127.0.0.1:{self.port}"
        except Exception as error:
            self.close(graceful=False)
            code=str(error) if isinstance(error,RuntimeError) and re.fullmatch(r"GRAPH_[A-Z_]+",str(error)) else "GRAPH_LOCAL_ENDPOINT_INVALID"
            raise RuntimeError(code) from None

    def request(self, path, post=False):
        if not self.token or not self.child or self.child.poll() is not None:
            raise RuntimeError("GRAPH_NOT_RUNNING")
        if path not in ("/api/monitor/state", "/api/monitor/pause", "/api/monitor/resume", "/api/monitor/shutdown"):
            raise RuntimeError("GRAPH_INVALID_CONTROL")
        # Direct loopback connection, no environment proxy or redirect following.
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=3)
        try:
            headers = {"X-Graph-Token": self.token}
            if post:
                headers["Origin"] = self.origin
                headers["Content-Length"] = "0"
            conn.request("POST" if post else "GET", path, body=b"" if post else None, headers=headers)
            res = conn.getresponse()
            data = res.read(8193)
            if res.status != 200 or len(data) > 8192:
                raise RuntimeError("GRAPH_CONTROL_REJECTED")
            return json.loads(data)
        finally:
            conn.close()

    def state(self):
        s = self.request("/api/monitor/state")
        if not isinstance(s.get("paused"), bool) or not isinstance(s.get("generation"), int):
            raise RuntimeError("GRAPH_STATE_INVALID")
        return s

    def control(self, pause):
        s = self.request("/api/monitor/" + ("pause" if pause else "resume"), True)
        if s.get("paused") is not pause:
            raise RuntimeError("GRAPH_CONTROL_NOT_APPLIED")
        return s

    def open_dashboard(self):
        if self.child.poll() is not None or not self.url:
            raise RuntimeError("GRAPH_NOT_RUNNING")
        subprocess.Popen(["xdg-open", self.url], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                         stderr=subprocess.DEVNULL, start_new_session=True)

    def close(self, graceful=True):
        if self._closing:
            return
        self._closing = True
        p = self.child
        if p is None:
            return
        try:
            if p.poll() is None and graceful and self.token:
                try: self.request("/api/monitor/shutdown", True)
                except Exception: pass
            if p.stdin:
                try: p.stdin.close()
                except OSError: pass
            try:
                p.wait(timeout=8)
            except subprocess.TimeoutExpired:
                # Only the new process group created for this graph, not an
                # observed CLI; the normal path uses authorized shutdown/EOF.
                try:
                    if p.poll() is None and os.getpgid(p.pid) == p.pid:
                        os.killpg(p.pid, signal.SIGTERM)
                except ProcessLookupError: pass
                try: p.wait(timeout=3)
                except subprocess.TimeoutExpired:
                    try:
                        if p.poll() is None and os.getpgid(p.pid) == p.pid:
                            os.killpg(p.pid, signal.SIGKILL)
                    except ProcessLookupError: pass
                    p.wait(timeout=3)
        finally:
            self.token = None
            self.url = None
            if p.stdout:
                p.stdout.close()

def self_test(flags):
    graph = GraphController(flags)
    try:
        initial = graph.state()
        assert not initial["paused"] and initial["generation"] == 1
        graph.control(True)
        assert graph.state()["paused"]
        graph.control(False)
        resumed = graph.state()
        assert not resumed["paused"] and resumed["generation"] == 2
    finally:
        graph.close()
    assert graph.child.returncode == 0
    # A dedicated pipe EOF is also sufficient; no control HTTP call.
    second = GraphController(flags)
    second.close(graceful=False)
    assert second.child.returncode == 0
    print("LINUX_TRAY_CONTROLLER_SELF_TEST_OK")
