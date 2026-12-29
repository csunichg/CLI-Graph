"""Read-only Linux runtime assessment. No downloads, graph, CLI sessions or models."""
import ctypes as C
import json
import os
import platform
import re
import subprocess
import sys

REQUIRED_GUI={
    "libgtk-3.so.0":("gtk_init_check","gtk_window_new","gtk_main"),
    "libwebkit2gtk-4.1.so.0":("webkit_web_context_new_ephemeral","webkit_web_view_new_with_context",
                             "webkit_web_context_set_network_proxy_settings","webkit_web_view_load_uri"),
    "libgobject-2.0.so.0":("g_signal_connect_data",),
    "libglib-2.0.so.0":("g_timeout_add",),
    "libgio-2.0.so.0":("g_app_info_launch_default_for_uri",),
}

def version_at_least(value, floor):
    try:
        m=re.fullmatch(r"v?([0-9]+)\.([0-9]+)(?:\.([0-9]+))?(?:[-+][0-9A-Za-z.-]+)?",value)
        return bool(m and tuple(int(x or 0) for x in m.groups())>=floor)
    except (ValueError,TypeError):
        return False

def assess(*,env=None,arch=None,glibc=None,node_probe=None,library_probe=None,symbol_probe=None,gi_probe=None):
    """Inputs injectable for deterministic tests; no host paths or tokens returned."""
    env=os.environ if env is None else env
    arch=platform.machine() if arch is None else arch
    if glibc is None:
        try: glibc=(os.confstr("CS_GNU_LIBC_VERSION") or "").replace("glibc ", "", 1)
        except (OSError,ValueError,AttributeError): glibc=""
    if node_probe is None:
        def node_probe():
            return subprocess.check_output(["node","--version"],text=True,timeout=5,stderr=subprocess.DEVNULL).strip()
    if library_probe is None:
        def library_probe(name,symbols=()):
            lib=C.CDLL(name)
            return all(hasattr(lib,s) for s in symbols)
    if symbol_probe is None:
        def symbol_probe(name,symbol,version):
            # dlvsym checks the exact symbol+version imported by the pinned
            # binaries, not a misleading grep of a library filename.
            lib=C.CDLL(name)
            lookup=C.CDLL(None).dlvsym
            lookup.restype=C.c_void_p
            lookup.argtypes=[C.c_void_p,C.c_char_p,C.c_char_p]
            return bool(lookup(C.c_void_p(lib._handle),symbol.encode(),version.encode()))
    if gi_probe is None:
        def gi_probe():
            import gi
            gi.require_version("Gio","2.0")
            from gi.repository import Gio, GLib
            return bool(Gio and GLib)
    def check(fn,*args):
        try: return bool(fn(*args))
        except Exception: return False
    try: node=node_probe()
    except Exception: node=""
    node_ok=version_at_least(node,(22,0,0))
    # Only expose a bounded recognized numeric version; never raw subprocess text.
    node_version=node if isinstance(node,str) and version_at_least(node,(0,0,0)) and len(node)<80 else None
    glibc_ok=version_at_least(glibc,(2,38,0))
    glibc_version=glibc if isinstance(glibc,str) and version_at_least(glibc,(0,0,0)) and len(glibc)<30 else None
    cpp31=check(symbol_probe,"libstdc++.so.6","_ZNSt7__cxx1112basic_stringIcSt11char_traitsIcESaIcEE15_M_replace_coldEPcmPKcmm","GLIBCXX_3.4.31")
    cxxabi=check(symbol_probe,"libstdc++.so.6","_ZdlPvm","CXXABI_1.3.9")
    cpp32=check(symbol_probe,"libstdc++.so.6","_ZSt21ios_base_library_initv","GLIBCXX_3.4.32")
    core=arch in ("x86_64","amd64") and node_ok and glibc_ok and cpp31 and cxxabi
    gui_missing=[name for name,symbols in REQUIRED_GUI.items() if not check(library_probe,name,symbols)]
    core_sessions=core and cpp32 and check(library_probe,"libcrypto.so.3")
    compressed=core_sessions and check(library_probe,"libzstd.so.1")
    sqlite=core_sessions and check(library_probe,"libsqlite3.so.0")
    return {"schema_version":1,"architecture_x64":arch in ("x86_64","amd64"),
            "node_version":node_version,"node_22":node_ok,"glibc_version":glibc_version,"glibc_2_38":glibc_ok,
            "glibcxx_3_4_31":cpp31,"cxxabi_1_3_9":cxxabi,"glibcxx_3_4_32":cpp32,
            "process_core_ready":core,"native_gui_libraries_ready":not gui_missing,"native_gui_missing":gui_missing,
            "display_hint":bool(env.get("DISPLAY") or env.get("WAYLAND_DISPLAY")),
            "session_adapters":{"codex":compressed,"dsh":compressed,"kimi-code":compressed,"minimax-code":sqlite},
            "tray_bindings_ready":check(gi_probe),
            "tray_host_checked":False}

def guidance(r):
    lines=[]
    if not r["architecture_x64"]: lines.append("当前发行包只支持 Linux x64。")
    if not r["node_22"]: lines.append("需要 Node.js 22+（当前："+str(r["node_version"] or "未找到")+"）。请先通过 Node.js 官方渠道安装支持的版本；不自动安装。Ubuntu 24.04 的常规 nodejs 包可能仍是 18，不能代替 22+。")
    if not r["glibc_2_38"]: lines.append("原生采集器需要 GLIBC 2.38+；当前："+str(r["glibc_version"] or "未知")+"。需兼容发行版或重新构建原生采集器。")
    if not r["glibcxx_3_4_31"] or not r["cxxabi_1_3_9"]:
        lines.append("现有 C++ 运行库缺少 GLIBCXX_3.4.31 / CXXABI_1.3.9；不建议覆盖系统库。请使用兼容发行版或独立新版发行包。")
    if r["native_gui_missing"]:
        lines.append("独立窗口缺少："+", ".join(r["native_gui_missing"])+"。Ubuntu 24.04/Debian 新版通常需 libgtk-3-0t64、libwebkit2gtk-4.1-0；请按发行版官方说明自行安装。")
        if r["process_core_ready"]: lines.append("无需更改系统即可使用同包 Start-Easy-Linux.sh（浏览器工作台）。")
    if not r["display_hint"]: lines.append("未发现图形桌面会话入口；请在本地图形桌面运行。该提示不等于实际 GUI 验收。")
    optional=[k for k,v in r["session_adapters"].items() if not v]
    if optional: lines.append("以下会话/用量适配器运行库尚未就绪："+", ".join(optional)+"。基础进程监控可独立运行；会话采集不会自动开启。")
    if not r["tray_bindings_ready"]: lines.append("托盘模式缺少 Python PyGObject/Gio（如 python3-gi）；普通窗口和浏览器版不依赖它。")
    return lines

def print_report(r):
    print("CLI Graph Linux 运行环境检查")
    print("基础进程监控："+("可用" if r["process_core_ready"] else "缺少依赖"))
    print("原生窗口运行库："+("可用" if r["native_gui_libraries_ready"] else "缺少依赖"))
    print("图形桌面入口："+("已发现，仍需实测" if r["display_hint"] else "未发现"))
    print("会话/用量（可选）："+", ".join(k+"="+("可用" if v else "缺少依赖") for k,v in r["session_adapters"].items()))
    print("托盘绑定："+("可用，宿主需实测" if r["tray_bindings_ready"] else "缺少依赖"))
    for line in guidance(r): print("• "+line)
    if r["process_core_ready"] and r["native_gui_libraries_ready"]: print("LINUX_DESKTOP_DEPENDENCIES_OK (Node "+str(r["node_version"])+", GTK3, WebKitGTK 4.1)")
    print("未安装组件、未启动采集、未读取会话。")
