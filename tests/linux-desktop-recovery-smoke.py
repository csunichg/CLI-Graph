"""No-display regression for Linux preflight, local ownership, and tray gate."""
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch
ROOT=Path(__file__).resolve().parent.parent
sys.path.insert(0,str(ROOT/"collector/linux/desktop"))
sys.path.insert(0,str(ROOT/"collector/linux/tray"))
from runtime_check import assess, guidance, version_at_least
from lifecycle import TrayLifetime
from graph_control import GraphController
from desktop import navigation, public_error, before_start, HELP
from install_shortcut import text

class LinuxRecovery(unittest.TestCase):
    def status(self, **overrides):
        params=dict(env={"DISPLAY":":1"},arch="x86_64",glibc="2.39",node_probe=lambda:"v24.24.0",
                    library_probe=lambda n,s=():True,symbol_probe=lambda *a:True,gi_probe=lambda:True)
        params.update(overrides); return assess(**params)
    def test_all_ready_still_only_hint(self):
        r=self.status(); self.assertTrue(r["process_core_ready"]); self.assertTrue(r["native_gui_libraries_ready"])
        self.assertTrue(all(r["session_adapters"].values())); self.assertFalse(r["tray_host_checked"])
    def test_ubuntu_missing_node_gui_no_fake_ready(self):
        r=self.status(node_probe=lambda:"v18.19.1",
            library_probe=lambda n,s=():not n.startswith(("libgtk","libwebkit")),gi_probe=lambda:False)
        self.assertFalse(r["process_core_ready"]); self.assertFalse(r["native_gui_libraries_ready"]); self.assertFalse(r["tray_bindings_ready"])
        self.assertIn("Node.js 22+", "\n".join(guidance(r))); self.assertNotIn("无需更改系统即可", "\n".join(guidance(r)))
    def test_optional_session_abi_missing_keeps_core(self):
        r=self.status(symbol_probe=lambda n,s,v:v!="GLIBCXX_3.4.32",env={})
        self.assertTrue(r["process_core_ready"]); self.assertFalse(r["display_hint"]); self.assertFalse(any(r["session_adapters"].values()))
    def test_web_fallback_only_if_core_ready(self):
        r=self.status(library_probe=lambda n,s=():n!="libwebkit2gtk-4.1.so.0")
        self.assertTrue(r["process_core_ready"]); self.assertIn("Start-Easy-Linux.sh","\n".join(guidance(r)))
    def test_arch_glibc_and_version(self):
        self.assertFalse(self.status(arch="aarch64")["process_core_ready"])
        self.assertFalse(self.status(glibc="2.37")["process_core_ready"])
        self.assertTrue(version_at_least("v22.0.0",(22,0,0)));self.assertFalse(version_at_least("v21.9.9",(22,0,0)))
    def test_tray_gate_no_consent_or_host(self):
        t=TrayLifetime(True);self.assertFalse(t.should_register(0,True));self.assertFalse(t.should_register(1,False))
        self.assertEqual(t.close_window(True,True),"exit")
    def test_tray_same_graph_hide_and_show(self):
        t=TrayLifetime(True);self.assertTrue(t.should_register(1,True));t.registration_succeeded()
        self.assertEqual(t.close_window(True,True),"hide");self.assertTrue(t.hidden)
        self.assertTrue(t.show_window());self.assertFalse(t.hidden)
        self.assertEqual(t.close_window(False,True),"exit");self.assertFalse(t.show_window())
    def test_tray_default_and_graph_failure_stop(self):
        t=TrayLifetime(False);self.assertEqual(t.close_window(True,True),"exit")
        t=TrayLifetime(True);t.registration_succeeded();self.assertEqual(t.close_window(True,False),"exit")
    def test_navigation_boundaries(self):
        o="http://127.0.0.1:12345"
        self.assertEqual(navigation(o,o+"/"),"local")
        self.assertEqual(navigation(o,o+"/#demo"),"local")
        self.assertEqual(navigation(o,o+"/#demo-malicious"),"deny")
        self.assertEqual(navigation(o,o+"/api/graph"),"deny")
        self.assertEqual(navigation(o,"https://evil.example",True,True),"deny")
    def test_paused_remembered_scope_and_strict_navigation(self):
        snapshot={"consumer":{"started":True,"preference_state":"remembered","guide":{"selected":["codex"],"enabled":["codex"],"unavailable":[]}},
                  "monitor_control":{"paused":True,"running":False,"generation":0},
                  "monitor_mode":{"mode":"basic"},"session_feed":{"health":"disabled"},
                  "process_streams":[],"history_retention":{"enabled":False},"task_receipts":{"state":"disabled"}}
        with patch("desktop.get_graph",return_value=snapshot):
            before_start(None)
            snapshot["monitor_control"]["generation"]=1
            with self.assertRaisesRegex(RuntimeError,"GRAPH_CONSENT_BOUNDARY_INVALID"): before_start(None)
            snapshot["monitor_control"]["generation"]=0
            snapshot["consumer"]["preference_state"]="saved"
            with self.assertRaisesRegex(RuntimeError,"GRAPH_CONSENT_BOUNDARY_INVALID"): before_start(None)
        o="http://127.0.0.1:12345"
        for url in HELP:
            self.assertEqual(navigation(o,url,True,True),"help")
            self.assertEqual(navigation(o,url,True,False),"deny")
            self.assertEqual(navigation(o,url+"?unexpected=1",True,True),"deny")
    def test_own_graph_errors_no_raw_message(self):
        with tempfile.TemporaryDirectory() as tmp:
            p=Path(tmp);(p/"graph").mkdir();(p/"graph/core-server.mjs").write_text("")
            with patch("graph_control.subprocess.Popen",side_effect=FileNotFoundError("secret")):
                with self.assertRaisesRegex(RuntimeError,"GRAPH_NODE_MISSING"): GraphController(root=p)
        self.assertNotIn("secret",public_error(OSError("secret")))
        self.assertIn("Node.js",public_error(RuntimeError("GRAPH_NODE_MISSING")))
    def test_desktop_action_tray_is_explicit(self):
        menu=text(Path("/opt/CLI Graph"));self.assertIn("Actions=Tray;",menu)
        self.assertIn('"/opt/CLI Graph/Start-Desktop-Linux.sh" --tray',menu)
        self.assertIn("Terminal=false",menu)
        self.assertIn("Icon=/opt/CLI Graph/collector/linux/desktop/icon.png",menu)

if __name__=="__main__": unittest.main(verbosity=2)
