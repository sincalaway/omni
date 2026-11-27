import {
  WINDOWS_CLAUDE_BACKGROUND_JOB_GUARD,
  buildPosixClaudeBackgroundJobGuardLines
} from '../../agent-hooks/installation/scripts/claude-background-job-guard'
import { posixCurlCommand } from '../../agent-hooks/installation/scripts/hook-post-command'
import { WINDOWS_HOOK_STDIN_READER } from '../../agent-hooks/installation/scripts/hook-stdin-contract'
import {
  CLAUDE_STATUSLINE_MIN_POST_INTERVAL_SECONDS,
  CLAUDE_STATUSLINE_PATHNAME
} from '../../../shared/agent-usage/rate-limits/claude-statusline-rate-limits'
import { wrapWindowsDirectCmdHookCommand } from '../../agent-hooks/installation/commands/windows-direct-cmd-hook-command'
import { getManagedCommand } from './hook-settings'

const STATUSLINE_CLEANUP_LABEL = 'omni_statusline_cleanup'
const STATUSLINE_PROBE_LABEL = 'omni_statusline_probe'

// PowerShell needs a bare safe path; unsafe paths keep runtime HOME to avoid per-tick PowerShell spawns.
export function getManagedStatusLineCommand(scriptPath: string): string {
  return (
    (process.platform === 'win32' ? wrapWindowsDirectCmdHookCommand(scriptPath) : null) ??
    getManagedCommand(scriptPath)
  )
}

// Forward live usage without OAuth polling; emit no stdout to preserve the terminal statusline.
export function getManagedStatusLineScript(target: 'local' | 'posix' = 'local'): string {
  if (target === 'local' && process.platform === 'win32') {
    return [
      '@echo off',
      'setlocal',
      WINDOWS_CLAUDE_BACKGROUND_JOB_GUARD,
      // Endpoint refresh never sets the pane key, so this guard can precede stdin capture.
      'if "%OMNI_PANE_KEY%"=="" exit /b 0',
      // UUID suffixes and sanitized legacy delimiters keep filenames safe.
      'set "OMNI_STATUSLINE_PANE_ID=%OMNI_PANE_KEY:~-36%"',
      'set "OMNI_STATUSLINE_PANE_ID=%OMNI_STATUSLINE_PANE_ID::=_%"',
      // Buffer before spawning curl; per-pane names avoid same-second %RANDOM% collisions.
      'set "OMNI_STATUSLINE_PAYLOAD_FILE=%TEMP%\\omni-claude-statusline-%OMNI_STATUSLINE_PANE_ID%.tmp"',
      `${WINDOWS_HOOK_STDIN_READER} >"%OMNI_STATUSLINE_PAYLOAD_FILE%" 2>nul`,
      // Builtin throttling avoids findstr and curl spawns on streaming ticks.
      'set "OMNI_STATUSLINE_STAMP_FILE=%TEMP%\\omni-claude-statusline-last-%OMNI_STATUSLINE_PANE_ID%.tmp"',
      'set "OMNI_STATUSLINE_NOW="',
      'set "OMNI_STATUSLINE_TIME=%TIME: =0%"',
      'for /f "tokens=1-3 delims=:.," %%a in ("%OMNI_STATUSLINE_TIME%") do set /a "OMNI_STATUSLINE_NOW=(1%%a %% 100)*3600+(1%%b %% 100)*60+(1%%c %% 100)" 2>nul',
      'set "OMNI_STATUSLINE_LAST="',
      'set "OMNI_STATUSLINE_ELAPSED="',
      'if exist "%OMNI_STATUSLINE_STAMP_FILE%" set /p OMNI_STATUSLINE_LAST=<"%OMNI_STATUSLINE_STAMP_FILE%"',
      'if defined OMNI_STATUSLINE_LAST for /f "delims=0123456789" %%d in ("%OMNI_STATUSLINE_LAST%") do set "OMNI_STATUSLINE_LAST="',
      'if defined OMNI_STATUSLINE_NOW if defined OMNI_STATUSLINE_LAST set /a "OMNI_STATUSLINE_ELAPSED=OMNI_STATUSLINE_NOW-OMNI_STATUSLINE_LAST" 2>nul',
      `if not defined OMNI_STATUSLINE_ELAPSED goto :${STATUSLINE_PROBE_LABEL}`,
      `if %OMNI_STATUSLINE_ELAPSED% GEQ 0 if %OMNI_STATUSLINE_ELAPSED% LSS ${CLAUDE_STATUSLINE_MIN_POST_INTERVAL_SECONDS} goto :${STATUSLINE_CLEANUP_LABEL}`,
      `:${STATUSLINE_PROBE_LABEL}`,
      // Non-subscriber payloads lack rate_limits; skip their endpoint lookup and curl spawn.
      // Escaped quotes match the JSON key, avoiding false matches in paths.
      '"%SystemRoot%\\System32\\findstr.exe" /c:\\"rate_limits\\" "%OMNI_STATUSLINE_PAYLOAD_FILE%" >nul 2>nul',
      `if errorlevel 1 goto :${STATUSLINE_CLEANUP_LABEL}`,
      // Refresh stale endpoint coordinates after Omni restarts, falling back to PTY env.
      'if defined OMNI_AGENT_HOOK_ENDPOINT if exist "%OMNI_AGENT_HOOK_ENDPOINT%" call "%OMNI_AGENT_HOOK_ENDPOINT%" 2>nul',
      `if "%OMNI_AGENT_HOOK_PORT%"=="" goto :${STATUSLINE_CLEANUP_LABEL}`,
      `if "%OMNI_AGENT_HOOK_TOKEN%"=="" goto :${STATUSLINE_CLEANUP_LABEL}`,
      // Stamp only eligible posts so skipped ticks never postpone the next post.
      'if defined OMNI_STATUSLINE_NOW (>"%OMNI_STATUSLINE_STAMP_FILE%" echo %OMNI_STATUSLINE_NOW%)',
      // An always-defined field posts empty configDir when unset, rather than a literal %VAR%.
      'set "OMNI_STATUSLINE_CONFIG_DIR_FIELD=configDir="',
      'if defined CLAUDE_CONFIG_DIR set "OMNI_STATUSLINE_CONFIG_DIR_FIELD=configDir=%CLAUDE_CONFIG_DIR%"',
      [
        '"%SystemRoot%\\System32\\curl.exe" -sS -X POST',
        `"http://127.0.0.1:%OMNI_AGENT_HOOK_PORT%${CLAUDE_STATUSLINE_PATHNAME}"`,
        '--connect-timeout 0.5 --max-time 1.5',
        '-H "Content-Type: application/x-www-form-urlencoded"',
        '-H "X-Omni-Agent-Hook-Token: %OMNI_AGENT_HOOK_TOKEN%"',
        '--data-urlencode "paneKey=%OMNI_PANE_KEY%"',
        '--data-urlencode "%OMNI_STATUSLINE_CONFIG_DIR_FIELD%"',
        '--data-urlencode "env=%OMNI_AGENT_HOOK_ENV%"',
        '--data-urlencode "version=%OMNI_AGENT_HOOK_VERSION%"',
        '--data-urlencode "payload@%OMNI_STATUSLINE_PAYLOAD_FILE%"',
        '>nul 2>&1'
      ].join(' '),
      `:${STATUSLINE_CLEANUP_LABEL}`,
      'del "%OMNI_STATUSLINE_PAYLOAD_FILE%" >nul 2>nul',
      'exit /b 0',
      ''
    ].join('\r\n')
  }

  return [
    '#!/bin/sh',
    // Builtin capture avoids per-tick cat spawns.
    'payload=',
    'while IFS= read -r omni_statusline_line || [ -n "$omni_statusline_line" ]; do',
    '  payload="${payload}${omni_statusline_line}\n"',
    'done',
    'payload=${payload%?}',
    'if [ -z "$payload" ]; then',
    '  exit 0',
    'fi',
    ...buildPosixClaudeBackgroundJobGuardLines(),
    // Non-subscriber payloads lack rate_limits; avoid spawning curl for them.
    'case "$payload" in',
    '  *\'"rate_limits"\'*) ;;',
    '  *) exit 0 ;;',
    'esac',
    'if [ -n "$OMNI_AGENT_HOOK_ENDPOINT" ] && [ -r "$OMNI_AGENT_HOOK_ENDPOINT" ]; then',
    '  . "$OMNI_AGENT_HOOK_ENDPOINT" 2>/dev/null || :',
    'fi',
    'if [ -z "$OMNI_AGENT_HOOK_PORT" ] || [ -z "$OMNI_AGENT_HOOK_TOKEN" ] || [ -z "$OMNI_PANE_KEY" ]; then',
    '  exit 0',
    'fi',
    // The stable leaf UUID excludes path-unsafe and overlong tab IDs.
    'omni_statusline_pane_id=${OMNI_PANE_KEY##*:}',
    // Legacy numeric leaf IDs were tab-local; include a safe tab ID to isolate their stamps.
    'case "$omni_statusline_pane_id" in',
    "  ''|*[!0-9]*) ;;",
    '  *)',
    '    omni_statusline_tab_id=${OMNI_PANE_KEY%:*}',
    '    case "$omni_statusline_tab_id" in',
    "      ''|*[!A-Za-z0-9._-]*) ;;",
    '      *) omni_statusline_pane_id="${omni_statusline_tab_id}_${omni_statusline_pane_id}" ;;',
    '    esac',
    '    ;;',
    'esac',
    'omni_statusline_stamp="${TMPDIR:-/tmp}/omni-claude-statusline-last-${omni_statusline_pane_id}"',
    // Use the payload clock to avoid per-tick date spawns; fall back if the schema changes.
    'omni_statusline_now=',
    'case "$payload" in',
    '  *\'"total_duration_ms"\'*)',
    '    omni_statusline_duration=${payload#*\'"total_duration_ms"\'}',
    '    omni_statusline_duration=${omni_statusline_duration#*:}',
    '    omni_statusline_duration=${omni_statusline_duration#"${omni_statusline_duration%%[![:space:]]*}"}',
    '    omni_statusline_duration=${omni_statusline_duration%%[!0-9]*}',
    '    case "$omni_statusline_duration" in',
    '      0|[1-9]|[1-9][0-9]*)',
    '        if [ "${#omni_statusline_duration}" -le 15 ]; then',
    '          omni_statusline_now=$((omni_statusline_duration / 1000))',
    '        fi',
    '        ;;',
    '    esac',
    '    ;;',
    'esac',
    'if [ -z "$omni_statusline_now" ]; then',
    '  omni_statusline_now=$(date +%s 2>/dev/null) || omni_statusline_now=',
    'fi',
    // Canonical decimals avoid fatal dash octal errors (008); malformed stamps must fail open.
    'case "$omni_statusline_now" in 0|[1-9]|[1-9][0-9]*) ;; *) omni_statusline_now= ;; esac',
    'if [ -n "$omni_statusline_now" ] && [ -f "$omni_statusline_stamp" ]; then',
    '  omni_statusline_last=',
    '  IFS= read -r omni_statusline_last <"$omni_statusline_stamp" 2>/dev/null || :',
    '  case "$omni_statusline_last" in 0|[1-9]|[1-9][0-9]*) ;; *) omni_statusline_last= ;; esac',
    '  if [ "${#omni_statusline_last}" -gt 15 ]; then omni_statusline_last=; fi',
    '  if [ -n "$omni_statusline_last" ]; then',
    '    omni_statusline_elapsed=$((omni_statusline_now - omni_statusline_last))',
    `    if [ "$omni_statusline_elapsed" -ge 0 ] && [ "$omni_statusline_elapsed" -lt ${CLAUDE_STATUSLINE_MIN_POST_INTERVAL_SECONDS} ]; then`,
    '      exit 0',
    '    fi',
    '  fi',
    'fi',
    'if [ -n "$omni_statusline_now" ]; then',
    '  printf \'%s\' "$omni_statusline_now" >"$omni_statusline_stamp" 2>/dev/null || :',
    'fi',
    `printf '%s' "$payload" | ${posixCurlCommand()} -sS -X POST "http://127.0.0.1:\${OMNI_AGENT_HOOK_PORT}${CLAUDE_STATUSLINE_PATHNAME}" \\`,
    '  --connect-timeout 0.5 --max-time 1.5 \\',
    '  -H "Content-Type: application/x-www-form-urlencoded" \\',
    '  -H "X-Omni-Agent-Hook-Token: ${OMNI_AGENT_HOOK_TOKEN}" \\',
    '  --data-urlencode "paneKey=${OMNI_PANE_KEY}" \\',
    '  --data-urlencode "configDir=${CLAUDE_CONFIG_DIR}" \\',
    '  --data-urlencode "env=${OMNI_AGENT_HOOK_ENV}" \\',
    '  --data-urlencode "version=${OMNI_AGENT_HOOK_VERSION}" \\',
    '  --data-urlencode "payload@-" >/dev/null 2>&1 || true',
    'exit 0',
    ''
  ].join('\n')
}
