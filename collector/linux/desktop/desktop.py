#!/usr/bin/env python3
"""Native GTK3/WebKitGTK 4.1, using distro C ABI rather than a user browser.
Owns only its local graph; never enables sessions, receipts or history."""
import argparse
import ctypes as C
import http.client
import json
import os
from pathlib import Path
import re
import signal
import subprocess
import sys
import time

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "collector/linux/tray"))
from graph_control import GraphController
from runtime_check import assess, guidance, print_report
from lifecycle import TrayLifetime

HELP = frozenset((
    "https://github.com/csunichg/CLI-Graph/releases",
    "https://github.com/openai/codex#quickstart",
    "https://learn.chatgpt.com/docs/auth",
    "https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/guide/index.md",
    "https://github.com/MiniMax-AI/minimax-code#2-sign-in-or-bring-your-own-api-key",
    "https://github.com/deepseek-ai/deepseek-harness",
    "https://www.kimi.com/code/docs/kimi-code-cli/guides/getting-started.html",
    "https://github.com/MiniMax-AI/minimax-code/blob/main/docs/installation.md",
))

def navigation(origin, url, popup=False, gesture=False):
    if not popup and (url in (origin + "/", origin + "/#demo") or
                     re.fullmatch(re.escape(origin) + r"/#[a-f0-9]{64}", url)):
        return "local"
    if not popup and gesture and url.startswith("blob:" + origin + "/"):
        return "local"
    return "help" if gesture and url in HELP else "deny"

def get_graph(graph):
    c = http.client.HTTPConnection("127.0.0.1", graph.port, timeout=3)
    try:
        c.request("GET", "/api/graph", headers={"X-Graph-Token": graph.token})
        r = c.getresponse()
        data = r.read(2*1024*1024+1)
        if r.status != 200 or len(data) > 2*1024*1024:
            raise RuntimeError("GRAPH_UNAVAILABLE")
        return json.loads(data)
    finally:
        c.close()

def before_start(graph):
    d = get_graph(graph)
    # A remembered scope is not consent to resume observation.
    consumer=d["consumer"]
    prior=consumer["started"] is True and consumer.get("preference_state")=="remembered" and isinstance(consumer.get("guide"),dict)
    if ((consumer["started"] is not False and not prior) or
            d["monitor_control"].get("running") is not False or
            d["monitor_mode"].get("mode") != "basic" or
            d["session_feed"].get("health") != "disabled" or
            d["monitor_control"]["paused"] is not True or
            d["monitor_control"].get("generation") != 0 or
            d["process_streams"] != [] or
            d["history_retention"]["enabled"] is not False or
            d["task_receipts"]["state"] != "disabled"):
        raise RuntimeError("GRAPH_CONSENT_BOUNDARY_INVALID")

def self_test():
    graph = GraphController(["--consumer","--without-codex"], root=ROOT)
    try:
        before_start(graph)
        c = http.client.HTTPConnection("127.0.0.1", graph.port, timeout=3)
        try:
            c.request("GET", "/")
            r = c.getresponse()
            assert r.status == 200 and b'activity-rail' in r.read()
        finally: c.close()
        o = graph.origin
        assert navigation(o, graph.url) == "local"
        assert navigation(o, o + "/") == "local"
        assert navigation(o, o + ".evil/") == "deny"
        assert navigation(o, o + "/api/graph") == "deny"
        assert navigation(o, next(iter(HELP)), True, True) == "help"
        assert navigation(o, next(iter(HELP)), True, False) == "deny"
        assert navigation(o, "https://evil.example", True, True) == "deny"
    finally: graph.close(graceful=False)
    assert graph.child.returncode == 0
    print("LINUX_DESKTOP_CONTROLLER_SELF_TEST_OK (paused consent, native core, EOF shutdown)")

def check_runtime():
    r=assess()
    if not r["process_core_ready"] or not r["native_gui_libraries_ready"]:
        raise RuntimeError("\n".join(guidance(r)))
    return r["node_version"]

def public_error(error):
    codes={
        "GRAPH_NODE_MISSING":"未找到 Node.js。请运行 --check 查看具体依赖。",
        "GRAPH_START_PROCESS_FAILED":"无法启动本地图谱进程。请运行 --check 检查依赖及权限。",
        "GRAPH_READY_TIMEOUT":"本地图谱启动超时，已尝试停止本次启动的进程。",
        "GRAPH_CHILD_EXITED":"本地图谱启动后异常退出。请运行 --check 检查系统兼容性。",
        "GRAPH_LOCAL_ENDPOINT_INVALID":"本地连接信息无效，已停止本次进程。",
        "GRAPH_DIRECTORY_NOT_FOUND":"发行包文件缺失。请重新解包至独立目录。",
        "GRAPH_CONSENT_BOUNDARY_INVALID":"初始监控状态不安全，已停止本次进程。",
    }
    text=str(error)
    if text in codes: return codes[text]
    if isinstance(error,RuntimeError) and not text.startswith("GRAPH_"): return text
    return "无法启动独立工作台。请运行 --check 检查 Node.js 与系统运行库。"

P=C.c_void_p
S=C.c_char_p
I=C.c_int
def bind(lib, name, result, *args):
    f=getattr(lib,name); f.restype=result; f.argtypes=args
    return f

class Window:
    def __init__(self, tray_requested=False):
        self.lifetime=TrayLifetime(tray_requested)
        self.tray=None; self.tray_bus=None; self.tray_host=None
        self.retry_requested=False
        try:
            self.gtk=C.CDLL("libgtk-3.so.0")
            self.web=C.CDLL("libwebkit2gtk-4.1.so.0")
            self.obj=C.CDLL("libgobject-2.0.so.0")
            self.glib=C.CDLL("libglib-2.0.so.0")
            self.gio=C.CDLL("libgio-2.0.so.0")
        except OSError:
            raise RuntimeError("需要 GTK3 / WebKitGTK 4.1。请安装发行版系统组件，或运行 Start-Easy-Linux.sh 浏览器版。") from None
        if not bind(self.gtk,"gtk_init_check",I,P,P)(None,None):
            raise RuntimeError("没有可用图形桌面。请在桌面会话中启动，或使用 Start-Easy-Linux.sh。")
        self.callbacks=[]; self.failed=False; self.finished=False; self.graph=None
        self.window=bind(self.gtk,"gtk_window_new",P,I)(0)
        bind(self.gtk,"gtk_window_set_title",None,P,S)(self.window,b"CLI Graph")
        bind(self.gtk,"gtk_window_set_default_size",None,P,I,I)(self.window,1280,820)
        bind(self.gtk,"gtk_window_set_icon_from_file",I,P,S,P)(self.window,os.fsencode(ROOT/"collector/linux/desktop/icon.png"),None)
        self.context=bind(self.web,"webkit_web_context_new_ephemeral",P)()
        if not self.context: raise RuntimeError("无法创建隔离网页容器。")
        # Loopback must not be sent to the environment's proxy.
        bind(self.web,"webkit_web_context_set_network_proxy_settings",None,P,I,P)(self.context,1,None)
        self.view=bind(self.web,"webkit_web_view_new_with_context",P,P)(self.context)
        if not self.view: raise RuntimeError("无法初始化 WebKitGTK。")
        settings=bind(self.web,"webkit_web_view_get_settings",P,P)(self.view)
        bind(self.web,"webkit_settings_set_enable_developer_extras",None,P,I)(settings,0)
        bind(self.gtk,"gtk_container_add",None,P,P)(self.window,self.view)
        self.quit=bind(self.gtk,"gtk_main_quit",None)
        self.main=bind(self.gtk,"gtk_main",None)
        self.show=bind(self.gtk,"gtk_widget_show_all",None,P)
        self.connect(self.window,"destroy",C.CFUNCTYPE(None,P,P),self.destroy)
        self.connect(self.window,"delete-event",C.CFUNCTYPE(I,P,P,P),self.close_event)
        self.connect(self.view,"decide-policy",C.CFUNCTYPE(I,P,P,I,P),self.policy)
        self.connect(self.view,"load-failed",C.CFUNCTYPE(I,P,I,S,P,P),self.load_failed)
        self.connect(self.view,"web-process-terminated",C.CFUNCTYPE(None,P,I,P),self.web_failed)

    def connect(self,obj,name,kind,fn):
        cb=kind(fn); self.callbacks.append(cb)
        bind(self.obj,"g_signal_connect_data",C.c_ulong,P,S,P,P,P,I)(obj,name.encode(),C.cast(cb,P),None,None,0)
    def timer(self,ms,fn):
        cb=C.CFUNCTYPE(I,P)(fn); self.callbacks.append(cb)
        bind(self.glib,"g_timeout_add",C.c_uint,C.c_uint,P,P)(ms,C.cast(cb,P),None)
    def message(self,text,retry=False):
        f=self.gtk.gtk_message_dialog_new
        f.restype=P; f.argtypes=[P,I,I,I,S]
        d=f(self.window,3,3,0 if retry else 1,b"%s",S(text.encode()))
        if d:
            if retry:
                add=bind(self.gtk,"gtk_dialog_add_button",P,P,S,I)
                add(d,"关闭".encode(),0); add(d,"重新启动（重新确认监控）".encode(),100)
            answer=bind(self.gtk,"gtk_dialog_run",I,P)(d)
            bind(self.gtk,"gtk_widget_destroy",None,P)(d)
            return answer==100
        return False
    def policy(self,_view,decision,kind,_data):
        if kind not in (0,1): return 0
        use=bind(self.web,"webkit_policy_decision_use",None,P)
        ignore=bind(self.web,"webkit_policy_decision_ignore",None,P)
        try:
            a=bind(self.web,"webkit_navigation_policy_decision_get_navigation_action",P,P)(decision)
            req=bind(self.web,"webkit_navigation_action_get_request",P,P)(a)
            uri=bind(self.web,"webkit_uri_request_get_uri",S,P)(req).decode()
            gesture=bool(bind(self.web,"webkit_navigation_action_is_user_gesture",I,P)(a))
            rule=navigation(self.graph.origin,uri,kind==1,gesture)
            if rule=="local": use(decision); return 1
            ignore(decision)
            if rule=="help":
                bind(self.gio,"g_app_info_launch_default_for_uri",I,S,P,P)(uri.encode(),None,None)
            return 1
        except Exception:
            ignore(decision); return 1
    def load_failed(self,*_):
        self.failed=True; return 0
    def web_failed(self,*_): self.failed=True
    def request_exit(self):
        self.lifetime.shutdown()
        if not self.finished:
            self.finished=True; self.quit()
    def destroy(self,*_): self.request_exit()
    def tray_ready(self):
        try:
            import tray
            return bool(self.tray and not self.tray.closing and tray.watcher(self.tray_bus)==self.tray_host)
        except Exception: return False
    def close_event(self,*_):
        graph_alive=bool(self.graph and self.graph.child.poll() is None and not self.failed)
        if self.lifetime.close_window(self.tray_ready(),graph_alive)=="hide":
            bind(self.gtk,"gtk_widget_hide",None,P)(self.window)
            return 1
        return 0  # default GTK destroy closes only our own graph
    def show_from_tray(self):
        if self.lifetime.show_window():
            self.show(self.window)
            bind(self.gtk,"gtk_window_present",None,P)(self.window)
    def prepare_tray(self):
        if not self.lifetime.requested: return
        try:
            import tray
            tray.load_gio()
            self.tray_bus=tray.Gio.bus_get_sync(tray.Gio.BusType.SESSION,None)
            self.tray_host=tray.watcher(self.tray_bus)
        except Exception: self.tray_host=None
        if not self.tray_host:
            raise RuntimeError("当前桌面未提供兼容托盘宿主。请不带 --tray 启动；不会开启不可见后台监控。")
    def refresh_tray(self):
        if not self.lifetime.requested or self.tray is not None: return
        try:
            import tray
            generation=self.graph.state()["generation"]
            if generation<=0: return  # no tray Resume before Welcome consent
            if tray.watcher(self.tray_bus)!=self.tray_host:
                raise RuntimeError("TRAY_HOST_LOST")
            if not self.lifetime.should_register(generation, True): return
            self.tray=tray.Tray(self.tray_bus,self.tray_host,self.graph,
                               show_dashboard=self.show_from_tray,on_exit=self.request_exit)
            self.lifetime.registration_succeeded()
        except Exception:
            # Abandon hide-to-tray; leave normal visible application usable.
            self.lifetime=TrayLifetime(False)
            if self.tray:
                self.tray.detach(); self.tray=None
            self.message("托盘注册失败。窗口仍可使用；关闭窗口将停止图谱。")
    def tick(self,_):
        if self.finished: return 0
        if self.failed or self.graph.child.poll() is not None:
            # Stop owned graph before displaying a dialog; never silently
            # keep collecting while the renderer is dead or auto-resume.
            self.failed=True; self.lifetime.shutdown()
            if self.tray:
                self.tray.detach(); self.tray=None
            if self.graph:
                self.graph.close(graceful=False)
            self.show(self.window)
            self.retry_requested=self.message("本地图谱或网页容器已停止。本次监控已关闭。可重新启动并再次确认监控。",retry=True)
            self.request_exit(); return 0
        self.refresh_tray()
        return 1
    def evaluate(self,js,callback):
        # Test-only local JS query, never executed in ordinary desktop use.
        def done(view,result,_):
            v=bind(self.web,"webkit_web_view_evaluate_javascript_finish",P,P,P,P)(view,result,None)
            if not v: callback(None); return
            jsc=C.CDLL("libjavascriptcoregtk-4.1.so.0")
            ptr=bind(jsc,"jsc_value_to_string",P,P)(v)
            try: callback(C.string_at(ptr).decode() if ptr else None)
            finally:
                if ptr: bind(self.glib,"g_free",None,P)(ptr)
                bind(self.obj,"g_object_unref",None,P)(v)
        cb=C.CFUNCTYPE(None,P,P,P)(done); self.callbacks.append(cb)
        bind(self.web,"webkit_web_view_evaluate_javascript",None,P,S,C.c_ssize_t,S,S,P,P,P)(
            self.view,js.encode(),-1,None,None,None,C.cast(cb,P),None)
    def gui_test(self):
        # Real WebKit/GTK window acceptance against a fresh process-only graph.
        # Click one navigation control at a time, validate on the next GLib
        # tick (after layout), and close through GTK's actual delete-event.
        self.deadline=time.monotonic()+25
        self.busy=False; self.clicked=False; self.selected=False; self.ok=False
        self.nav_pages=("tasks","sessions","tools","diagnostics","overview")
        self.nav_index=0; self.nav_pending=False; self.started_verified=False
        def tick(_):
            if time.monotonic()>self.deadline or self.failed:
                self.quit(); return 0
            if self.busy: return 1
            self.busy=True
            if not self.clicked:
                js="String(!!document.querySelector('.activity-rail') && !!document.querySelector('#consumerWelcome')?.open)"
            elif not self.selected:
                js="String(!document.querySelector('#consumerGuide')?.hidden && !!document.querySelector('#consumerGuideChoices input[value=codex]'))"
            elif not self.started_verified:
                js="String(!document.querySelector('#consumerWelcome')?.open && !!document.querySelector('.activity-rail') && !document.querySelector('#page-overview')?.hidden)"
            else:
                page=self.nav_pages[self.nav_index]
                if not self.nav_pending:
                    js=f"(()=>{{const b=document.querySelector('[data-page={page}]'); if(!b) return 'false'; b.click(); return 'true'}})()"
                else:
                    js=f"(()=>{{const b=document.querySelector('[data-page={page}]'),p=document.querySelector('#page-{page}');return String(!!b&&!!p&&b.getAttribute('aria-current')==='page'&&!p.hidden&&p.getBoundingClientRect().width>0)}})()"
            def ready(value):
                self.busy=False
                if value!="true": return
                if not self.clicked:
                    try: before_start(self.graph)
                    except Exception:
                        self.failed=True; self.quit(); return
                    self.clicked=True
                    self.evaluate("document.querySelector('#consumerStart').click(); 'clicked'",lambda _:None)
                elif not self.selected:
                    self.selected=True
                    self.evaluate("document.querySelector('#consumerGuideChoices input[value=codex]').click(); document.querySelector('#consumerGuideStart').click(); 'selected'",lambda _:None)
                elif not self.started_verified:
                    try:
                        d=get_graph(self.graph)
                        self.started_verified=(d["consumer"]["started"] is True and
                            d["monitor_control"]["paused"] is False and
                            d["session_feed"]["health"]=="disabled" and not d["history_retention"]["enabled"])
                    except Exception: self.started_verified=False
                elif not self.nav_pending:
                    self.nav_pending=True
                else:
                    self.nav_pending=False
                    self.nav_index+=1
                    if self.nav_index==len(self.nav_pages):
                        self.ok=True
                        bind(self.gtk,"gtk_window_close",None,P)(self.window)
            self.evaluate(js,ready); return 1
        self.timer(250,tick)
    def run(self,test=False):
        self.prepare_tray()  # absence must not leave a hidden observer
        self.graph=GraphController(["--consumer"]+(["--without-codex"] if test else []),root=ROOT)
        try:
            before_start(self.graph)
            bind(self.web,"webkit_web_view_load_uri",None,P,S)(self.view,self.graph.url.encode())
            self.show(self.window)
            if test: self.gui_test()
            else: self.timer(1000,self.tick)
            self.timer(200,lambda _:0 if self.finished else 1)
            self.main()
            if test:
                if not self.ok: raise RuntimeError("NATIVE_GUI_SMOKE_FAILED")
                print("LINUX_NATIVE_WEBKIT_GUI_OK (welcome, explicit start, local graph, five navigation views, GTK close)")
            return 75 if self.retry_requested else int(self.failed)
        finally:
            self.lifetime.shutdown()
            if self.tray: self.tray.detach()
            self.graph.close(graceful=False)
            if test:
                if self.graph.child.returncode!=0:
                    raise RuntimeError("NATIVE_GUI_OWNED_SHUTDOWN_FAILED")
                print("LINUX_NATIVE_WEBKIT_OWNED_SHUTDOWN_OK")

def show_startup_error(text):
    if not (os.environ.get("DISPLAY") or os.environ.get("WAYLAND_DISPLAY")):
        return
    try:
        gtk=C.CDLL("libgtk-3.so.0")
        if not bind(gtk,"gtk_init_check",I,P,P)(None,None): return
        dialog=gtk.gtk_message_dialog_new
        dialog.restype=P; dialog.argtypes=[P,I,I,I,S]
        d=dialog(None,3,3,1,b"%s",S(text.encode()))
        if d:
            bind(gtk,"gtk_window_set_title",None,P,S)(d,b"CLI Graph")
            bind(gtk,"gtk_dialog_run",I,P)(d)
            bind(gtk,"gtk_widget_destroy",None,P)(d)
    except Exception:
        # Terminal diagnostics remain available via --check.
        pass

def main():
    p=argparse.ArgumentParser(description="CLI Graph Linux 独立工作台")
    g=p.add_mutually_exclusive_group()
    g.add_argument("--check",action="store_true",help="Read-only dependency check")
    g.add_argument("--check-json",action="store_true",help="Machine-readable read-only dependency check")
    g.add_argument("--self-test",action="store_true",help="No-GUI local lifecycle test; no observation")
    g.add_argument("--gui-self-test",action="store_true",help="Isolated native WebKit GUI smoke")
    p.add_argument("--tray",action="store_true",help="Explicit native hide-to-tray after monitoring consent (compatible host required)")
    a=p.parse_args()
    if a.tray and (a.self_test or a.gui_self_test or a.check or a.check_json): p.error("--tray requires normal desktop launch")
    if a.check or a.check_json:
        r=assess()
        if a.check_json: print(json.dumps(r,ensure_ascii=False))
        else: print_report(r)
        return 0 if r["process_core_ready"] and r["native_gui_libraries_ready"] else 2
    if a.self_test: self_test(); return 0
    window=None
    try:
        check_runtime()
        window=Window(tray_requested=a.tray)
        def stop(_signum,_frame): window.request_exit()
        signal.signal(signal.SIGTERM,stop); signal.signal(signal.SIGINT,stop)
        code=window.run(test=a.gui_self_test)
        if code==75 and not a.gui_self_test:
            # Explicit Retry only. Re-exec drops the entire failed web context
            # and all old loopback capability, returning to paused Welcome.
            os.execv(sys.executable,[sys.executable,"-B",str(Path(__file__).resolve()),*sys.argv[1:]])
        return code
    except Exception as e:
        msg=public_error(e)
        print(msg,file=sys.stderr)
        if not a.gui_self_test:
            if window: window.message(msg)
            else: show_startup_error(msg)
        return 1

if __name__=="__main__": sys.exit(main())
