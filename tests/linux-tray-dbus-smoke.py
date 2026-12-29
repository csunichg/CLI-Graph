"""Actual KDE-compatible SNI bus registration and menu events on a private test bus.
No desktop shell is claimed; the host is a deliberately controlled test peer.
"""
import os
from pathlib import Path
import subprocess
import sys
import threading
import time
import gi
gi.require_version("Gio", "2.0")
from gi.repository import Gio, GLib
V = GLib.Variant
ROOT = Path(__file__).resolve().parent.parent
assert sys.platform.startswith("linux")
assert os.environ.get("DBUS_SESSION_BUS_ADDRESS"), "Run via dbus-run-session"
WATCHER = "org.kde.StatusNotifierWatcher"
WP = "/StatusNotifierWatcher"
MENU = "com.canonical.dbusmenu"
MP = "/MenuBar"
SNI = "org.kde.StatusNotifierItem"
SP = "/StatusNotifierItem"
XML = """<node><interface name="org.kde.StatusNotifierWatcher">
 <property name="IsStatusNotifierHostRegistered" type="b" access="read"/>
 <property name="ProtocolVersion" type="i" access="read"/>
 <method name="RegisterStatusNotifierItem"><arg type="s" direction="in"/></method>
</interface></node>"""
bus = Gio.bus_get_sync(Gio.BusType.SESSION, None)
def call(name, path, iface, method, p, out=None):
    return bus.call_sync(name, path, iface, method, p, GLib.VariantType.new(out) if out else None,
                         Gio.DBusCallFlags.NONE, 5000, None)
def owner(name):
    return call("org.freedesktop.DBus", "/org/freedesktop/DBus", "org.freedesktop.DBus",
                "GetNameOwner", V("(s)", (name,)), "(s)").unpack()[0]
def name_command(method, args, reply):
    return call("org.freedesktop.DBus", "/org/freedesktop/DBus", "org.freedesktop.DBus", method, args, reply)
def claim():
    res = name_command("RequestName", V("(su)", (WATCHER, 4)), "(u)").unpack()[0]
    assert res == 1, "Private test bus must not already contain a watcher"
def release():
    return name_command("ReleaseName", V("(s)", (WATCHER,)), "(u)").unpack()[0]
claim()
registration = []
event = threading.Event()
host_available = True
def prop(conn, sender, path, iface, name):
    if name == "IsStatusNotifierHostRegistered": return V("b", host_available)
    if name == "ProtocolVersion": return V("i", 0)
    return None
def method(conn, sender, path, iface, meth, parameters, invocation):
    try:
        item, = parameters.unpack()
        assert item.startswith("org.kde.StatusNotifierItem-")
        assert owner(item) == sender
        registration.append(item)
        event.set()
        invocation.return_value(V("()", ()))
    except Exception:
        invocation.return_dbus_error("org.cli_graph.TestFailed", "Bad registered item")
info = Gio.DBusNodeInfo.new_for_xml(XML)
rid = bus.register_object(WP, info.interfaces[0], method, prop, None)
loop = GLib.MainLoop()
errors = []
def run_child():
    return subprocess.Popen([str(ROOT/"Start-Tray-Linux.sh")], cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
def query_prop(item, p):
    return call(item, SP, "org.freedesktop.DBus.Properties", "Get", V("(ss)", (SNI,p)), "(v)").unpack()[0]
def menu_enabled(item, id):
    return call(item, MP, MENU, "GetProperty", V("(is)", (id, "enabled")), "(v)").unpack()[0]
def click(item, id):
    call(item, MP, MENU, "Event", V("(isvu)", (id, "clicked", V("s", ""), 0)), "()")
def wait_for(fn, desc):
    for _ in range(60):
        if fn(): return
        time.sleep(.1)
    raise AssertionError(desc)
def absent(item):
    try: owner(item); return False
    except GLib.Error: return True
def verify():
    global host_available
    processes=[]
    try:
        p = run_child(); processes.append(p)
        assert event.wait(20), "Tray failed to register"
        item = registration[-1]
        assert query_prop(item, "Category") == "ApplicationStatus"
        assert query_prop(item,"IconName")==""
        pixmaps=query_prop(item,"IconPixmap")
        assert [(w,h,len(p)) for w,h,p in pixmaps]==[(24,24,24*24*4),(32,32,32*32*4),(48,48,48*48*4)]
        assert any(pixmaps[1][2][i] for i in range(0,32*32*4,4)), "transparent icon"
        assert query_prop(item,"ToolTip")[1]==pixmaps

        assert query_prop(item, "Menu") == MP and query_prop(item, "Status") == "Active"
        revid, layout = call(item, MP, MENU, "GetLayout", V("(iias)", (0, -1, [])), "(u(ia{sv}av))").unpack()
        assert revid >= 1 and layout[0] == 0 and len(layout[2]) == 5
        assert "打开图谱" in repr(layout) and "退出图谱" in repr(layout)
        wait_for(lambda: menu_enabled(item, 3) is True and menu_enabled(item, 4) is False, "Initial monitor state")
        click(item, 3)
        wait_for(lambda: menu_enabled(item, 3) is False and menu_enabled(item, 4) is True, "Pause control")
        assert "暂停" in query_prop(item, "ToolTip")[-1]
        click(item, 4)
        wait_for(lambda: menu_enabled(item, 3) is True and menu_enabled(item, 4) is False, "Resume control")
        click(item, 5)
        _, err = p.communicate(timeout=15)
        assert p.returncode == 0, err
        wait_for(lambda: absent(item), "Tray did not leave bus after exit")
        event.clear()
        q = run_child(); processes.append(q)
        assert event.wait(20), "Second registration failed"
        item2 = registration[-1]
        wait_for(lambda: menu_enabled(item2, 3) is True, "Second graph not ready")
        assert release() == 1
        _, err = q.communicate(timeout=15)
        assert q.returncode == 0, err
        wait_for(lambda: absent(item2), "Watcher loss did not close graph tray")
        claim()
        host_available = False
        event.clear()
        no_host = run_child(); processes.append(no_host)
        _, err = no_host.communicate(timeout=15)
        assert no_host.returncode == 2 and not event.is_set(), err
        print("LINUX_TRAY_ACTUAL_DBUS_SMOKE_OK registration menu pause resume exit watcher-loss no-host")
    except BaseException as e:
        errors.append(e)
    finally:
        for x in processes:
            if x.poll() is None:
                x.terminate()
                try: x.wait(timeout=12)
                except subprocess.TimeoutExpired: x.kill(); x.wait()
        GLib.idle_add(loop.quit)

threading.Thread(target=verify, daemon=True).start()
loop.run()
bus.unregister_object(rid)
if errors: raise errors[0]
