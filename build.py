from __future__ import annotations

import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DIST_DIR = ROOT / "dist" / "OMNI-Agent"
INSTALLER = ROOT / "installer" / "OMNI-Agent-Setup-1.0.0.exe"


def run(command: list[str]) -> None:
    subprocess.run(command, cwd=ROOT, check=True)


def main() -> None:
    pyinstaller = Path(sys.executable).with_name("pyinstaller.exe")
    if not pyinstaller.is_file():
        raise SystemExit("PyInstaller not found. Run: python -m pip install -r requirements-build.txt")

    run([str(pyinstaller), "--noconfirm", str(ROOT / "omni-agent.spec")])

    shutil.copy2(ROOT / ".env.example", DIST_DIR / ".env.example")
    shutil.copytree(
        ROOT / "assets" / "logos",
        DIST_DIR / "assets" / "logos",
        dirs_exist_ok=True,
    )

    iscc = ROOT / ".tools" / "InnoSetup" / "ISCC.exe"
    if not iscc.is_file():
        found = shutil.which("ISCC.exe")
        if not found:
            raise SystemExit("Inno Setup compiler not found in .tools/InnoSetup or PATH.")
        iscc = Path(found)

    run([str(iscc), str(ROOT / "installer.iss")])
    if not INSTALLER.is_file():
        raise SystemExit(f"Installer was not created: {INSTALLER}")

    print(f"EXE: {DIST_DIR / 'OMNI-Agent.exe'}")
    print(f"Installer: {INSTALLER}")


if __name__ == "__main__":
    main()
