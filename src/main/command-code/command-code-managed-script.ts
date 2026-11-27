import { posixCurlCommand } from '../agent-hooks/installation/scripts/hook-post-command'
import { OMNI_AGENT_HOOKS_DISABLED_ENV } from '../../shared/agent-hook-listener/transport/agent-hook-suppression-env'
import { buildPosixScrubSafeEnvRestoreLines } from '../../shared/agent-hook-listener/transport/agent-hook-scrub-safe-env'
import { buildWindowsAgentHookPostCommand } from '../agent-hooks/installation/commands/windows-agent-hook-post-command'
import {
  buildPosixHookPayloadCapture,
  buildPosixHookSpoolLines,
  buildWindowsHookEnvironmentGuardLines
} from '../agent-hooks/installation/scripts/hook-stdin-contract'

export type CommandCodeManagedScriptTarget = 'local' | 'posix'

export function buildCommandCodeManagedScript(
  target: CommandCodeManagedScriptTarget = 'local'
): string {
  if (target === 'local' && process.platform === 'win32') {
    return [
      '@echo off',
      'setlocal',
      `if "%${OMNI_AGENT_HOOKS_DISABLED_ENV}%"=="1" exit /b 0`,
      'if "%OMNI_AGENT_HOOK_PORT%"=="" if defined OMNI_AGENT_HOOK_ENDPOINT if exist "%OMNI_AGENT_HOOK_ENDPOINT%" call "%OMNI_AGENT_HOOK_ENDPOINT%" 2>nul',
      'if "%OMNI_AGENT_HOOK_TOKEN%"=="" if not "%OMNI_AGENT_HOOK_PORT%"=="" call :sourceEndpointByPort',
      ...buildWindowsHookEnvironmentGuardLines(),
      buildWindowsAgentHookPostCommand('command-code'),
      'exit /b 0',
      ':sourceEndpointByPort',
      'if not defined APPDATA exit /b 0',
      'if exist "%APPDATA%\\omni-dev\\agent-hooks" for /r "%APPDATA%\\omni-dev\\agent-hooks" %%F in (endpoint.cmd) do call :maybeSourceEndpoint "%%~fF"',
      // Per-worktree `pnpm dev` profiles live one level down; FOR /R cannot take a FOR variable as its root.
      'if "%OMNI_AGENT_HOOK_TOKEN%"=="" if exist "%APPDATA%\\omni-dev-wt" for /d %%P in ("%APPDATA%\\omni-dev-wt\\*") do call :scanEndpointDir "%%~fP\\agent-hooks"',
      'if "%OMNI_AGENT_HOOK_TOKEN%"=="" if exist "%APPDATA%\\omni\\agent-hooks" for /r "%APPDATA%\\omni\\agent-hooks" %%F in (endpoint.cmd) do call :maybeSourceEndpoint "%%~fF"',
      'exit /b 0',
      ':scanEndpointDir',
      'if not "%OMNI_AGENT_HOOK_TOKEN%"=="" exit /b 0',
      'if exist "%~1" for /r "%~1" %%F in (endpoint.cmd) do call :maybeSourceEndpoint "%%~fF"',
      'exit /b 0',
      ':maybeSourceEndpoint',
      'if not "%OMNI_AGENT_HOOK_TOKEN%"=="" exit /b 0',
      'for /f "tokens=2 delims==" %%P in (\'findstr /b /c:"set OMNI_AGENT_HOOK_PORT=" "%~1" 2^>nul\') do if "%%P"=="%OMNI_AGENT_HOOK_PORT%" call "%~1" 2>nul',
      'exit /b 0',
      ''
    ].join('\r\n')
  }

  return [
    '#!/bin/sh',
    // Command Code strips TOKEN-named variables from hook env; pane identity survives.
    ...buildPosixScrubSafeEnvRestoreLines(),
    ...buildPosixHookPayloadCapture(),
    `if [ "\${${OMNI_AGENT_HOOKS_DISABLED_ENV}:-}" = 1 ]; then exit 0; fi`,
    ...buildPosixHookSpoolLines('command-code'),
    '__omni_read_ancestor_var() {',
    '  __omni_name="$1"',
    '  __omni_pid="${PPID:-}"',
    '  while [ -n "$__omni_pid" ] && [ "$__omni_pid" != "0" ] && [ "$__omni_pid" != "1" ]; do',
    '    __omni_env=""',
    '    if [ -r "/proc/$__omni_pid/environ" ]; then',
    '      __omni_env=$(tr "\\000" "\\n" < "/proc/$__omni_pid/environ" 2>/dev/null)',
    '    fi',
    '    if [ -z "$__omni_env" ]; then',
    '      __omni_env=$(ps eww -p "$__omni_pid" -o command= 2>/dev/null | tr " " "\\n")',
    '    fi',
    // A scrubbed hook may recover identity, but must never cross a background launch.
    `    if printf '%s\\n' "$__omni_env" | grep -qx '${OMNI_AGENT_HOOKS_DISABLED_ENV}=1'; then return 1; fi`,
    '    __omni_value=$(printf "%s\\n" "$__omni_env" | sed -n "s/^${__omni_name}=//p" | head -n 1)',
    '    if [ -n "$__omni_value" ]; then',
    '      printf "%s\\n" "$__omni_value"',
    '      return 0',
    '    fi',
    '    __omni_pid=$(ps -o ppid= -p "$__omni_pid" 2>/dev/null | tr -d " ")',
    '  done',
    '  return 1',
    '}',
    '__omni_fill_token_from_ancestor() {',
    '  __omni_value=$(__omni_read_ancestor_var OMNI_AGENT_HOOK_TOKEN) || return 0',
    '  [ -n "$__omni_value" ] && export "OMNI_AGENT_HOOK_TOKEN=$__omni_value"',
    '}',
    '__omni_endpoint_value() {',
    '  __omni_endpoint_name="$1"',
    '  __omni_endpoint_path="$2"',
    '  sed -n "s/^${__omni_endpoint_name}=//p" "$__omni_endpoint_path" 2>/dev/null | head -n 1',
    '}',
    '__omni_fill_from_endpoint_file() {',
    '  __omni_endpoint_path="$1"',
    '  [ -r "$__omni_endpoint_path" ] || return 0',
    '  __omni_endpoint_port=$(__omni_endpoint_value OMNI_AGENT_HOOK_PORT "$__omni_endpoint_path")',
    '  if [ -n "${OMNI_AGENT_HOOK_PORT:-}" ] && [ -n "$__omni_endpoint_port" ] && [ "$__omni_endpoint_port" != "$OMNI_AGENT_HOOK_PORT" ]; then',
    '    return 0',
    '  fi',
    '  for __omni_endpoint_name in OMNI_AGENT_HOOK_PORT OMNI_AGENT_HOOK_TOKEN OMNI_AGENT_HOOK_ENV OMNI_AGENT_HOOK_VERSION; do',
    '    eval "__omni_current=\\${$__omni_endpoint_name:-}"',
    '    [ -z "$__omni_current" ] || continue',
    '    __omni_endpoint_value=$(__omni_endpoint_value "$__omni_endpoint_name" "$__omni_endpoint_path")',
    '    [ -n "$__omni_endpoint_value" ] && export "$__omni_endpoint_name=$__omni_endpoint_value"',
    '  done',
    '}',
    'if [ -n "$OMNI_AGENT_HOOK_ENDPOINT" ] && [ -r "$OMNI_AGENT_HOOK_ENDPOINT" ]; then',
    '  __omni_fill_from_endpoint_file "$OMNI_AGENT_HOOK_ENDPOINT"',
    'fi',
    '# Recover stripped token metadata by matching the preserved loopback port.',
    'if [ -z "$OMNI_AGENT_HOOK_TOKEN" ] && [ -n "$OMNI_AGENT_HOOK_PORT" ]; then',
    '  for endpoint in \\',
    '    "$HOME/Library/Application Support/omni-dev/agent-hooks"/*/endpoint.env \\',
    '    "$HOME/Library/Application Support/omni-dev/agent-hooks/endpoint.env" \\',
    '    "${XDG_CONFIG_HOME:-$HOME/.config}/omni-dev/agent-hooks"/*/endpoint.env \\',
    '    "${XDG_CONFIG_HOME:-$HOME/.config}/omni-dev/agent-hooks/endpoint.env" \\',
    '    "$HOME/Library/Application Support/omni-dev-wt"/*/agent-hooks/*/endpoint.env \\',
    '    "${XDG_CONFIG_HOME:-$HOME/.config}/omni-dev-wt"/*/agent-hooks/*/endpoint.env \\',
    '    "$HOME/Library/Application Support/omni/agent-hooks/endpoint.env" \\',
    '    "${XDG_CONFIG_HOME:-$HOME/.config}/omni/agent-hooks/endpoint.env"; do',
    '    [ -r "$endpoint" ] || continue',
    '    endpoint_port=$(sed -n "s/^OMNI_AGENT_HOOK_PORT=//p" "$endpoint" | head -n 1)',
    '    if [ "$endpoint_port" = "$OMNI_AGENT_HOOK_PORT" ]; then',
    '      __omni_fill_from_endpoint_file "$endpoint"',
    '      break',
    '    fi',
    '  done',
    'fi',
    // Last resort for hosts without an endpoint file: read only the token from the parent TUI.
    'if [ -z "$OMNI_AGENT_HOOK_TOKEN" ] && [ -n "$OMNI_PANE_KEY" ] && [ -n "$OMNI_AGENT_HOOK_PORT" ]; then',
    '  __omni_fill_token_from_ancestor',
    'fi',
    'if [ -z "$OMNI_AGENT_HOOK_PORT" ] || [ -z "$OMNI_AGENT_HOOK_TOKEN" ] || [ -z "$OMNI_PANE_KEY" ]; then',
    '  spool_hook_event',
    '  exit 0',
    'fi',
    // Bound stalled posts and pipe large payloads through stdin to avoid EDR command-line false positives.
    `printf '%s' "$payload" | ${posixCurlCommand()} -sS -X POST "http://127.0.0.1:\${OMNI_AGENT_HOOK_PORT}/hook/command-code" \\`,
    '  --connect-timeout 0.5 --max-time 1.5 \\',
    '  -H "Content-Type: application/x-www-form-urlencoded" \\',
    '  -H "X-Omni-Agent-Hook-Token: ${OMNI_AGENT_HOOK_TOKEN}" \\',
    '  --data-urlencode "paneKey=${OMNI_PANE_KEY}" \\',
    '  --data-urlencode "tabId=${OMNI_TAB_ID}" \\',
    '  --data-urlencode "launchToken=${OMNI_AGENT_LAUNCH_TOKEN}" \\',
    '  --data-urlencode "worktreeId=${OMNI_WORKTREE_ID}" \\',
    '  --data-urlencode "env=${OMNI_AGENT_HOOK_ENV}" \\',
    '  --data-urlencode "version=${OMNI_AGENT_HOOK_VERSION}" \\',
    '  --data-urlencode "payload@-" >/dev/null 2>&1 || spool_hook_event',
    'exit 0',
    ''
  ].join('\n')
}
