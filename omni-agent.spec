from pathlib import Path

from PyInstaller.utils.hooks import collect_submodules

ROOT = Path(SPECPATH)
SDK_BUNDLED = ROOT / ".venv" / "Lib" / "site-packages" / "qoder_agent_sdk" / "_bundled"
ASSETS = ROOT / "assets"

a = Analysis(
    [str(ROOT / "agent.py")],
    pathex=[str(ROOT)],
    binaries=[],
    datas=[
        (str(SDK_BUNDLED), "qoder_agent_sdk/_bundled"),
        (str(ASSETS), "assets"),
    ],
    hiddenimports=collect_submodules("qoder_agent_sdk"),
    hookspath=[],
    runtime_hooks=[],
    excludes=[],
    noarchive=False,
    optimize=0,
)

pyz = PYZ(a.pure)

exe = EXE(
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name="OMNI-Agent",
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=False,
    console=True,
    disable_windowed_traceback=False,
    argv_emulation=False,
    target_arch=None,
    codesign_identity=None,
    entitlements_file=None,
    icon=str(ASSETS / "omni-agent.ico"),
)

coll = COLLECT(
    exe,
    a.binaries,
    a.datas,
    strip=False,
    upx=False,
    upx_exclude=[],
    name="OMNI-Agent",
)
