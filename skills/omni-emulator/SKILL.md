---
name: omni-emulator
description: >-
  iOS Simulator control from inside Omni, with the live device view in Omni's
  emulator pane. Use when driving a booted Apple Simulator on macOS: taps,
  gestures, typing, hardware buttons, rotation, and the accessibility tree, or
  when an iOS change needs simulator evidence. For an Android device or emulator
  use the Android emulator skill; build and install the app with xcodebuild or
  simctl first.
license: Apache-2.0
---

# Omni Emulator

This discovery stub loads the version-matched guide from the Omni executable used for this session.

Prefer Omni over raw `serve-sim` or direct `simctl` for simulator control inside Omni; it
handles device scoping, helper lifecycle, and worktree context.

## Resolve the CLI for this session

Choose the executable once and reuse it for every later command:

- If the `OMNI_CLI_COMMAND` environment variable is set, use its value. Omni exports it
  in sessions it starts when it knows their executable, such as WSL terminals and agent
  chats.
- Otherwise, in a dev checkout whose session exposes `OMNI_DEV_REPO_ROOT`, use `omni-dev`.
- Otherwise, on Linux outside an Omni-managed terminal, use `omni-ide`. Never run bare
  `omni` there — outside Omni's terminals it normally resolves to the
  GNOME Omni screen reader (`/usr/bin/omni`) and starts speech on the user's machine.
- Otherwise, use `omni`.

Below, `OMNI` is a placeholder for the executable you resolved. Substitute it before
running anything; do not create a shell variable or run `OMNI` literally. This works the
same way in POSIX shells, PowerShell, and cmd.exe.

If the selected executable cannot run, report its exact error and stop. Do not fall through
to another executable, which could silently target a different Omni build. Exception: on
Windows, when `OMNI_CLI_COMMAND` or `OMNI_TERMINAL_HANDLE` is set (Omni supplied the
executable), a sandboxed shell that reports it as not recognized or access denied before
Omni itself runs cannot read Omni's install. Re-run that command, and later Omni commands,
with escalated permissions before giving up.

## Load the version-matched guide before running Omni commands

```text
OMNI skills get omni-emulator
```

Prefer `--json`. Use the selected executable's `--help` for commands or flags the guide does
not cover. A `runtime_unavailable` error is usually transient while Omni is busy or
restarting: wait a few seconds and retry the command. Before retrying a command that changes
something, check whether it already took effect, and reuse any request ID the error names.
`OMNI open` can bring Omni's window to the front over the user's work, so never run it to
retry a failed command. Run it only when the user asks, or when Omni is really not running:
`OMNI status --json` reports `result.app.running: false`, or every command, `OMNI status`
included, still cannot connect after about 30 seconds of retries. If a command fails with
`runtime_access_denied`, your sandbox blocked the connection: re-run it with escalated
permissions, and do not run `OMNI open` or restart Omni. If `skills get` is unknown, explain
that updating Omni restores the guide; use `--help` for read-only discovery and do not guess
unsupported commands.
