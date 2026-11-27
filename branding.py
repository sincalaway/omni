from __future__ import annotations

import sys
from typing import TextIO

APP_NAME = "OMNI AGENT"
TAGLINE = "只读项目分析 · Qoder Agent SDK"


def configure_console() -> None:
    for stream in (sys.stdout, sys.stderr):
        reconfigure = getattr(stream, "reconfigure", None)
        if reconfigure is not None:
            reconfigure(encoding="utf-8", errors="replace")


def print_banner(stream: TextIO | None = None) -> None:
    output = stream or sys.stderr
    print(f"  ◉  {APP_NAME}", file=output)
    print(f"     {TAGLINE}", file=output)
