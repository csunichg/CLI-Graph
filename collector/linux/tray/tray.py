#!/usr/bin/env python3
"""Optional StatusNotifierItem tray for Linux desktops with a registered host.

Protocol: freedesktop StatusNotifierItem + the commonly implemented KDE bus
interface, and com.canonical.dbusmenu. The implementation is local; it never
starts a model or enables sessions implicitly.
"""
import os
import hashlib
from pathlib import Path
import signal
import sys
from graph_control import GraphController, graph_flags, parse_args, self_test

# Minimal interoperable interface descriptions, protocol facts (not copied
# implementation code).
SNI = """<node><interface name="org.kde.StatusNotifierItem">
 <property name="Category" type="s" access="read"/>
 <property name="Id" type="s" access="read"/>
 <property name="Title" type="s" access="read"/>
 <property name="Status" type="s" access="read"/>
 <property name="WindowId" type="i" access="read"/>
 <property name="IconName" type="s" access="read"/>
 <property name="IconPixmap" type="a(iiay)" access="read"/>
 <property name="OverlayIconName" type="s" access="read"/>
 <property name="OverlayIconPixmap" type="a(iiay)" access="read"/>
 <property name="AttentionIconName" type="s" access="read"/>
 <property name="AttentionIconPixmap" type="a(iiay)" access="read"/>
 <property name="AttentionMovieName" type="s" access="read"/>
 <property name="IconThemePath" type="s" access="read"/>
 <property name="ToolTip" type="(sa(iiay)ss)" access="read"/>
 <property name="ItemIsMenu" type="b" access="read"/>
 <property name="Menu" type="o" access="read"/>
 <method name="ProvideXdgActivationToken"><arg type="s" direction="in"/></method>
 <method name="Activate"><arg type="i" direction="in"/><arg type="i" direction="in"/></method>
 <method name="SecondaryActivate"><arg type="i" direction="in"/><arg type="i" direction="in"/></method>
 <method name="ContextMenu"><arg type="i" direction="in"/><arg type="i" direction="in"/></method>
 <method name="Scroll"><arg type="i" direction="in"/><arg type="s" direction="in"/></method>
 <signal name="NewTitle"/><signal name="NewIcon"/><signal name="NewAttentionIcon"/>
 <signal name="NewOverlayIcon"/><signal name="NewToolTip"/>
 <signal name="NewStatus"><arg type="s"/></signal>
</interface></node>"""
MENU = """<node><interface name="com.canonical.dbusmenu">
 <property name="Version" type="u" access="read"/><property name="TextDirection" type="s" access="read"/>
 <property name="Status" type="s" access="read"/><property name="IconThemePath" type="as" access="read"/>
 <method name="GetLayout"><arg type="i" direction="in"/><arg type="i" direction="in"/><arg type="as" direction="in"/><arg type="u" direction="out"/><arg type="(ia{sv}av)" direction="out"/></method>
 <method name="GetGroupProperties"><arg type="ai" direction="in"/><arg type="as" direction="in"/><arg type="a(ia{sv})" direction="out"/></method>
 <method name="GetProperty"><arg type="i" direction="in"/><arg type="s" direction="in"/><arg type="v" direction="out"/></method>
 <method name="Event"><arg type="i" direction="in"/><arg type="s" direction="in"/><arg type="v" direction="in"/><arg type="u" direction="in"/></method>
 <method name="EventGroup"><arg type="a(isvu)" direction="in"/><arg type="ai" direction="out"/></method>
 <method name="AboutToShow"><arg type="i" direction="in"/><arg type="b" direction="out"/></method>
 <method name="AboutToShowGroup"><arg type="ai" direction="in"/><arg type="ai" direction="out"/><arg type="ai" direction="out"/></method>
 <signal name="LayoutUpdated"><arg type="u"/><arg type="i"/></signal>
 <signal name="ItemsPropertiesUpdated"><arg type="a(ia{sv})"/><arg type="a(ias)"/></signal>
</interface></node>"""

WATCHERS = ("org.kde.StatusNotifierWatcher", "org.freedesktop.StatusNotifierWatcher")
SNI_PATH, MENU_PATH = "/StatusNotifierItem", "/MenuBar"
SNI_IFACE, MENU_IFACE = "org.kde.StatusNotifierItem", "com.canonical.dbusmenu"

def bundled_icon_pixmaps():
    # StatusNotifierItem ARGB32 byte order is A,R,G,B (network byte order).
    # Fixed, bounded source asset derived from the same approved PNG logo.
    # A host needs neither our local filesystem path nor SVG/theme loaders.
    sizes=(24,32,48)
    count=4*sum(n*n for n in sizes)
    path=Path(__file__).resolve().with_name("logo.argb")
    try:
        if path.is_symlink() or not path.is_file() or path.stat().st_size!=count:
            return []
        with path.open("rb") as f: data=f.read(count+1)
        if len(data)!=count or hashlib.sha256(data).hexdigest()!="a668c0f74e8e95070f33528b52d2e81053a651fd6806a31f27bc46e6b1865a92":
            return []
    except OSError:
        return []
    offset=0;out=[]
    for n in sizes:
        end=offset+4*n*n
        out.append((n,n,list(data[offset:end])))
        offset=end
    return out

def load_gio():
    global Gio, GLib, V
    import gi
    gi.require_version("Gio", "2.0")
    from gi.repository import Gio, GLib
    V = GLib.Variant

def call(bus, name, path, interface, method, parameters, reply=None, timeout=3000):
    return bus.call_sync(name, path, interface, method, parameters,
                         GLib.VariantType.new(reply) if reply else None,
                         Gio.DBusCallFlags.NONE, timeout, None)

def watcher(bus):
    for name in WATCHERS:
        try:
            owner = call(bus, "org.freedesktop.DBus", "/org/freedesktop/DBus",
                         "org.freedesktop.DBus", "GetNameOwner", V("(s)", (name,)), "(s)").unpack()[0]
            for iface in WATCHERS:
                try:
                    host = call(bus, owner, "/StatusNotifierWatcher", "org.freedesktop.DBus.Properties",
                                "Get", V("(ss)", (iface, "IsStatusNotifierHostRegistered")), "(v)").unpack()[0]
                    if host is True:
                        return name, owner, iface
                except GLib.Error:
                    continue
        except GLib.Error:
            continue
    return None

class Tray:
    def __init__(self, bus, host, graph, *, show_dashboard=None, on_exit=None):
        self.bus, self.host, self.graph = bus, host, graph
        self.loop = GLib.MainLoop()
        self.show_dashboard = show_dashboard or graph.open_dashboard
        self.on_exit = on_exit
        self.reg = []
        self.timer = None
        self.signals = []
        self.owner_signal = None
        self.detached = False
        self.icon_pixmaps = bundled_icon_pixmaps()
        self.icon_name = "" if self.icon_pixmaps else "utilities-system-monitor"
        self.status = "正在启动"
        self.paused = None
        self.revision = 1
        self.ticks = 0
        self.closing = False
        self.name = f"org.kde.StatusNotifierItem-{os.getpid()}-1"
        got = call(bus, "org.freedesktop.DBus", "/org/freedesktop/DBus",
                   "org.freedesktop.DBus", "RequestName", V("(su)", (self.name, 4)), "(u)").unpack()[0]
        if got != 1:
            raise RuntimeError("TRAY_BUS_NAME_UNAVAILABLE")
        try:
            self.node_info = Gio.DBusNodeInfo.new_for_xml(SNI)
            self.menu_info = Gio.DBusNodeInfo.new_for_xml(MENU)
            for path, info in ((SNI_PATH,self.node_info),(MENU_PATH,self.menu_info)):
                reg_id=bus.register_object(path, info.interfaces[0], self.method, self.property, None)
                if not reg_id: raise RuntimeError("TRAY_EXPORT_FAILED")
                self.reg.append(reg_id)
            _, owner, iface = host
            call(bus, owner, "/StatusNotifierWatcher", iface, "RegisterStatusNotifierItem",
                 V("(s)", (self.name,)), "()")
            self.refresh()
            self.timer = GLib.timeout_add_seconds(1, self.tick)
            # A native GTK application already owns process signals. Do not
            # install a second competing Unix signal handler in embedded mode.
            if self.on_exit is None:
                self.signals = [GLib.unix_signal_add(GLib.PRIORITY_DEFAULT, x, self.exit)
                                for x in (signal.SIGINT, signal.SIGTERM)]
            self.owner_signal = bus.signal_subscribe(
                "org.freedesktop.DBus", "org.freedesktop.DBus", "NameOwnerChanged",
                "/org/freedesktop/DBus", host[0], Gio.DBusSignalFlags.NONE, self.watcher_changed)
        except Exception:
            self.detach()
            raise

    def property(self, conn, sender, path, interface, name):
        if interface == SNI_IFACE:
            props = {
                "Category": V("s", "ApplicationStatus"), "Id": V("s", "cli-graph"),
                "Title": V("s", "CLI Graph"), "Status": V("s", "Active"),
                "WindowId": V("i", 0), "IconName": V("s", self.icon_name),
                "IconPixmap": V("a(iiay)", self.icon_pixmaps), "OverlayIconName": V("s", ""),
                "OverlayIconPixmap": V("a(iiay)", []), "AttentionIconName": V("s", ""),
                "AttentionIconPixmap": V("a(iiay)", []), "AttentionMovieName": V("s", ""),
                "IconThemePath": V("s", ""), "ToolTip": V("(sa(iiay)ss)", (self.icon_name, self.icon_pixmaps, "CLI Graph", self.status)),
                "ItemIsMenu": V("b", False), "Menu": V("o", MENU_PATH),
            }
        else:
            props = {"Version": V("u", 3), "TextDirection": V("s", "ltr"),
                     "Status": V("s", "normal"), "IconThemePath": V("as", [])}
        return props.get(name)

    def items(self):
        # root, status, open, pause, resume, exit. IDs stable for the session.
        return {
            0: {"children-display": V("s", "submenu")},
            1: {"label": V("s", self.status), "enabled": V("b", False)},
            2: {"label": V("s", "打开图谱"), "enabled": V("b", self.paused is not None)},
            3: {"label": V("s", "暂停监控"), "enabled": V("b", self.paused is False)},
            4: {"label": V("s", "恢复监控"), "enabled": V("b", self.paused is True)},
            5: {"label": V("s", "退出图谱"), "enabled": V("b", not self.closing)},
        }

    def props(self, item, names):
        props = {"visible": V("b", True), **self.items()[item]}
        return {k: v for k, v in props.items() if not names or k in names}

    def layout(self, item, depth, names):
        children = []
        if item == 0 and depth != 0:
            for i in range(1, 6):
                children.append(V("(ia{sv}av)", (i, self.props(i, names), [])))
        return (item, self.props(item, names), children)

    def event(self, item, kind):
        if kind != "clicked" or item not in (2, 3, 4, 5):
            return
        if item == 5:
            # Complete the method call before stopping the bus service.
            GLib.idle_add(self.exit)
        elif item == 2 and self.paused is not None:
            self.show_dashboard()
        elif item == 3 and self.paused is False:
            self.graph.control(True)
            self.refresh()
        elif item == 4 and self.paused is True:
            self.graph.control(False)
            self.refresh()

    def method(self, conn, sender, path, interface, method, parameters, invocation):
        try:
            args = parameters.unpack()
            value = V("()", ())
            if interface == SNI_IFACE:
                if method == "Activate" and self.paused is not None:
                    self.show_dashboard()
                # ContextMenu is drawn by the host via the exported menu.
            elif method == "GetLayout":
                item, depth, names = args
                if item not in self.items() or len(names) > 64:
                    raise ValueError()
                value = V("(u(ia{sv}av))", (self.revision, self.layout(item, depth, names)))
            elif method == "GetGroupProperties":
                ids, names = args
                if len(ids) > 64 or len(names) > 64:
                    raise ValueError()
                value = V("(a(ia{sv}))", ([(i, self.props(i, names)) for i in (ids or list(self.items())) if i in self.items()],))
            elif method == "GetProperty":
                item, prop = args
                value = V("(v)", (self.props(item, [prop])[prop],))
            elif method == "Event":
                self.event(args[0], args[1])
            elif method == "EventGroup":
                events, = args
                if len(events) > 64:
                    raise ValueError()
                errors = []
                for item, kind, _, _ in events:
                    if item not in self.items():
                        errors.append(item)
                    else:
                        self.event(item, kind)
                value = V("(ai)", (errors,))
            elif method == "AboutToShow":
                value = V("(b)", (False,))
            elif method == "AboutToShowGroup":
                ids, = args
                if len(ids) > 64:
                    raise ValueError()
                value = V("(aiai)", ([], [i for i in ids if i not in self.items()]))
            invocation.return_value(value)
        except Exception:
            invocation.return_dbus_error("org.cli_graph.LocalControlFailed", "Local graph control failed")

    def refresh(self):
        old = self.status, self.paused
        try:
            s = self.graph.state()
            self.paused = s["paused"]
            self.status = "监控已暂停（CLI 继续运行）" if self.paused else "监控运行中"
        except Exception:
            self.paused = None
            self.status = "图谱已断开"
        if old != (self.status, self.paused):
            self.revision += 1
            self.bus.emit_signal(None, MENU_PATH, MENU_IFACE, "LayoutUpdated", V("(ui)", (self.revision, 0)))
            self.bus.emit_signal(None, SNI_PATH, SNI_IFACE, "NewToolTip", None)

    def watcher_changed(self, conn, sender, path, interface, sig, parameters):
        name, old, new = parameters.unpack()
        if name == self.host[0] and new != self.host[1]:
            self.exit()

    def tick(self):
        if self.closing:
            return False
        self.refresh()
        self.ticks += 1
        if self.graph.child.poll() is not None or self.ticks % 5 == 0 and watcher(self.bus) != self.host:
            # No invisible monitor left behind on a host that disappears.
            self.exit()
            return False
        return True

    def exit(self):
        if not self.closing:
            self.closing = True
            self.loop.quit()
            if self.on_exit is not None:
                self.on_exit()
        return False

    def detach(self):
        """Release only this registration, safe after partial construction."""
        if self.detached:
            return
        self.detached=True
        self.closing=True
        if self.owner_signal is not None:
            try: self.bus.signal_unsubscribe(self.owner_signal)
            except Exception: pass
        for rid in self.reg:
            try: self.bus.unregister_object(rid)
            except Exception: pass
        # GLib may already have removed one-shot callbacks after exit.
        for sid in [self.timer,*self.signals]:
            if sid:
                try:
                    if GLib.MainContext.default().find_source_by_id(sid):
                        GLib.source_remove(sid)
                except Exception: pass
        try:
            call(self.bus, "org.freedesktop.DBus", "/org/freedesktop/DBus",
                 "org.freedesktop.DBus", "ReleaseName", V("(s)", (self.name,)), "(u)")
        except Exception: pass

    def run(self):
        try:
            self.loop.run()
        finally:
            self.graph.close()
            self.detach()

def main(argv=None):
    args = parse_args(argv)
    flags = graph_flags(args)
    if args.self_test:
        self_test(flags)
        return 0
    graph = None
    try:
        load_gio()
        bus = Gio.bus_get_sync(Gio.BusType.SESSION, None)
        host = watcher(bus)
        if not host:
            print("没有可用的桌面托盘宿主；请使用 Start-Core-Linux.sh。需要支持 StatusNotifierItem 的桌面。", file=sys.stderr)
            return 2
        graph = GraphController(flags)
        tray = Tray(bus, host, graph)
        tray.run()
        return 0
    except ImportError:
        print("缺少系统 Python 的 PyGObject（python3-gi）；普通浏览器启动器仍可用。", file=sys.stderr)
        return 2
    except Exception:
        print("无法启动 Linux 托盘；请使用普通浏览器启动器。", file=sys.stderr)
        return 1
    finally:
        if graph is not None:
            graph.close()

if __name__ == "__main__":
    sys.exit(main())
