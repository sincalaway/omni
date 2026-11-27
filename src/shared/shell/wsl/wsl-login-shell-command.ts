import { getFishClaudeShellFunction } from '../launch/agents/claude-shell-function'
import { getFishCodexShellLaunchPreflight } from '../launch/agents/codex-shell-function'
import { FISH_CWD_REPORT_BLOCK } from '../fish-cwd-report'
import { buildPosixStdoutFence, type PosixStdoutFence } from '../launch/posix-stdout-fence'
import { quotePosixShell } from '../launch/shell-argument-quoting'

/** Use --exec to preserve guest argv. WSL’s -- expands $name even without a shell, corrupting scripts such as awk field references; host escaping cannot reliably prevent it. */
export function buildWslExecArgs(
  distro: string | undefined,
  shellArgs: readonly string[],
  options: { user?: string } = {}
): string[] {
  return [
    ...(distro ? ['-d', distro] : []),
    ...(options.user ? ['-u', options.user] : []),
    '--exec',
    ...shellArgs
  ]
}

export function buildWslLoginShellCommand(command: string): string {
  const quotedCommand = quotePosixShell(command)
  return [
    '_omni_wsl_shell=$(getent passwd "$(id -un)" 2>/dev/null | cut -d: -f7)',
    'if [ -z "$_omni_wsl_shell" ] || [ ! -x "$_omni_wsl_shell" ]; then',
    '  _omni_wsl_shell="${SHELL:-/bin/bash}"',
    'fi',
    'if [ -z "$_omni_wsl_shell" ] || [ ! -x "$_omni_wsl_shell" ]; then',
    '  _omni_wsl_shell=/bin/sh',
    'fi',
    '_omni_wsl_shell_name=$(basename "$_omni_wsl_shell" | tr "[:upper:]" "[:lower:]")',
    'case "$_omni_wsl_shell_name" in',
    `  sh|dash) exec "$_omni_wsl_shell" -lc ${quotedCommand} ;;`,
    `  bash|zsh|ksh|mksh|ash) exec "$_omni_wsl_shell" -ilc ${quotedCommand} ;;`,
    `  *) exec /bin/sh -lc ${quotedCommand} ;;`,
    'esac'
  ].join('\n')
}

export type WslCapturedLoginShellCommand = PosixStdoutFence

/** Use interactive bash/zsh login rc files for the user’s PATH, then fence stdout to exclude distro rc/motd chatter. */
export function buildWslCapturedLoginShellCommand(
  command: string,
  nonce?: string
): WslCapturedLoginShellCommand {
  const fence = buildPosixStdoutFence(command, 'WSL', nonce)
  return { ...fence, command: buildWslLoginShellCommand(fence.command) }
}

/** A bridge fish pane's `-C`: run after the user's config.fish, so it adds and never replaces. */
export function getWslFishInitCommand(): string {
  return `${getFishCodexShellLaunchPreflight()}${getFishClaudeShellFunction()}\n${FISH_CWD_REPORT_BLOCK}`
}

export function buildWslInteractiveLoginShellCommand(): string {
  return [
    '_omni_wsl_shell=$(getent passwd "$(id -un)" 2>/dev/null | cut -d: -f7)',
    'if [ -z "$_omni_wsl_shell" ] || [ ! -x "$_omni_wsl_shell" ]; then',
    '  _omni_wsl_shell="${SHELL:-/bin/bash}"',
    'fi',
    'if [ -z "$_omni_wsl_shell" ] || [ ! -x "$_omni_wsl_shell" ]; then',
    '  _omni_wsl_shell=/bin/sh',
    'fi',
    '_omni_shell_ready_root=""',
    // Use the host-published content-addressed wrapper root, /p-translated by WSLENV. Retain userData fallback for older hosts.
    'if [ -n "${OMNI_SHELL_READY_ROOT:-}" ]; then',
    '  _omni_shell_ready_root="${OMNI_SHELL_READY_ROOT%/}"',
    'elif [ -n "${OMNI_USER_DATA_PATH:-}" ]; then',
    '  _omni_shell_ready_root="${OMNI_USER_DATA_PATH%/}/shell-ready"',
    'fi',
    '_omni_wsl_shell_name=$(basename "$_omni_wsl_shell" | tr "[:upper:]" "[:lower:]")',
    'case "$_omni_wsl_shell_name" in',
    '  bash)',
    '    if [ -n "${_omni_shell_ready_root:-}" ] && [ -f "${_omni_shell_ready_root}/bash/rcfile" ]; then',
    '      exec "$_omni_wsl_shell" --rcfile "${_omni_shell_ready_root}/bash/rcfile"',
    '    fi',
    '    ;;',
    // A WSL fish pane gets its agent wrappers and cwd hook here, without a shell-ready wrapper.
    // fish before 2.7 rejects -C and would fail the pane; it starts plain.
    // fish 2.x prints --version to stderr, so both streams are read.
    '  fish)',
    '    _omni_fish_version=$("$_omni_wsl_shell" --version 2>&1)',
    '    case "${_omni_fish_version##*version }" in',
    '      [01].*|2.[0-6]|2.[0-6].*) ;;',
    `      *) exec "$_omni_wsl_shell" -l -C ${quotePosixShell(getWslFishInitCommand())} ;;`,
    '    esac',
    '    ;;',
    '  zsh)',
    '    if [ -n "${_omni_shell_ready_root:-}" ] && [ -d "${_omni_shell_ready_root}/zsh" ]; then',
    '      export ZDOTDIR="${_omni_shell_ready_root}/zsh"',
    '    fi',
    '    ;;',
    // Why ENV: dash has no rcfile flag or prompt hook; an interactive sh reads $ENV after ~/.profile.
    // The shell expands ENV's value, so a root containing $, ` or \ is skipped, never mangled.
    '  sh|dash|ash)',
    '    if [ -n "${_omni_shell_ready_root:-}" ] && [ -f "${_omni_shell_ready_root}/sh/env" ]; then',
    '      case "$_omni_shell_ready_root" in',
    "        *'$'*|*'`'*|*'\\'*) ;;",
    '        *)',
    // If ~/.profile replaces ENV, nothing of ours runs after it to unset this; it then holds only the
    // user's own former ENV value.
    '          if [ -n "${ENV+x}" ]; then export OMNI_WSL_USER_ENV="$ENV"; fi',
    '          export ENV="${_omni_shell_ready_root}/sh/env"',
    '          ;;',
    '      esac',
    '    fi',
    '    ;;',
    'esac',
    'exec "$_omni_wsl_shell" -l'
  ].join('\n')
}
