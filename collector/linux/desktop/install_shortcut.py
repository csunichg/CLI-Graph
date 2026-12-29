#!/usr/bin/env python3
"""Install/remove only this package's user-level application menu entry."""
import argparse
import os
from pathlib import Path
ROOT=Path(__file__).resolve().parents[3]

def quote(value):
    if any(c in value for c in "\n\r\0"): raise ValueError("Unsupported package path")
    return '"' + value.replace("\\","\\\\\\\\").replace('"','\\\\"').replace('$','\\\\$').replace(chr(96),'\\\\'+chr(96)).replace('%','%%') + '"'
def text(root):
    icon=str(root/"collector/linux/desktop/icon.png")
    if any(c in icon for c in "\n\r\0"): raise ValueError("Unsupported package path")
    return ("[Desktop Entry]\nVersion=1.0\nType=Application\nName=CLI Graph (Private Preview)\n"
            "Comment=Local agent CLI process workbench\n"
            f"Exec={quote(str(root/'Start-Desktop-Linux.sh'))}\n"
            f"Icon={icon.replace(chr(92),chr(92)*2)}\n"
            "Terminal=false\nCategories=Development;Utility;\nStartupNotify=true\nActions=Tray;\n"
            "[Desktop Action Tray]\nName=Open with optional background tray\n"
            f"Exec={quote(str(root/'Start-Desktop-Linux.sh'))} --tray\n")
def main():
    p=argparse.ArgumentParser(); p.add_argument("--remove",action="store_true"); a=p.parse_args()
    appdir=Path(os.environ.get("XDG_DATA_HOME") or Path.home()/".local/share")/"applications"
    target=appdir/"cli-graph-private-preview.desktop"; body=text(ROOT).encode()
    if target.is_symlink(): raise SystemExit("拒绝覆盖或删除链接。")
    if target.exists():
        if not target.is_file() or target.read_bytes()!=body:
            raise SystemExit("已有不同版本的 CLI Graph 快捷方式，请先从原包移除。")
        if a.remove:
            target.unlink(); print("已移除当前版本快捷方式（应用文件保持不变）。")
        else: print("当前版本快捷方式已存在。")
    elif a.remove: print("当前版本没有已安装快捷方式。")
    else:
        appdir.mkdir(parents=True,exist_ok=True)
        with target.open("xb") as f: f.write(body)
        print("已添加应用菜单快捷方式。请保留此文件夹。")
if __name__=="__main__": main()
