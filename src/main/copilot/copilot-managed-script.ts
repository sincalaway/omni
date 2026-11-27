import { posixCurlCommand } from '../agent-hooks/installation/scripts/hook-post-command'
import { buildWindowsAgentHookPostCommand } from '../agent-hooks/installation/commands/windows-agent-hook-post-command'
import { getSharedManagedScriptPath } from '../agent-hooks/installation/scripts/managed-hook-script-path'
import {
  buildPosixHookPayloadCapture,
  buildPosixHookSpoolLines,
  buildWindowsHookEnvironmentGuardLines
} from '../agent-hooks/installation/scripts/hook-stdin-contract'

export function getManagedScriptFileName(): string {
  return process.platform === 'win32' ? 'copilot-hook.cmd' : 'copilot-hook.sh'
}

export function getManagedScriptPath(): string {
  return getSharedManagedScriptPath(getManagedScriptFileName())
}

export function getManagedScript(target: 'local' | 'posix' = 'local'): string {
  if (target === 'local' && process.platform === 'win32') {
    return [
      '@echo off',
      'setlocal',
      // Why: Copilot consumes stdout for some hooks, so answer before any guard can exit.
      'echo {}',
      // Why: the direct registration passes the event as %1; the encoded fallback sets the env var.
      'if not "%~1"=="" set "OMNI_COPILOT_HOOK_EVENT=%~1"',
      // Why: refresh endpoint coordinates for PTYs surviving an Omni restart.
      'if defined OMNI_AGENT_HOOK_ENDPOINT if exist "%OMNI_AGENT_HOOK_ENDPOINT%" call "%OMNI_AGENT_HOOK_ENDPOINT%" 2>nul',
      ...buildWindowsHookEnvironmentGuardLines(),
      buildWindowsAgentHookPostCommand('copilot', [
        '  --data-urlencode "hookEventName=%OMNI_COPILOT_HOOK_EVENT%" ^'
      ]),
      'exit /b 0',
      ''
    ].join('\r\n')
  }

  return [
    '#!/bin/sh',
    "printf '{}\\n'",
    ...buildPosixHookPayloadCapture(),
    ...buildPosixHookSpoolLines('copilot'),
    // Answer Copilot before endpoint refresh, stdin parsing or posting can fail.
    'if [ -n "$OMNI_AGENT_HOOK_ENDPOINT" ] && [ -r "$OMNI_AGENT_HOOK_ENDPOINT" ]; then',
    '  . "$OMNI_AGENT_HOOK_ENDPOINT" 2>/dev/null || :',
    'fi',
    'if [ -z "$OMNI_AGENT_HOOK_PORT" ] || [ -z "$OMNI_AGENT_HOOK_TOKEN" ] || [ -z "$OMNI_PANE_KEY" ]; then',
    '  spool_hook_event',
    '  exit 0',
    'fi',
    // Keep large tool payloads off curl's command line to avoid EDR false positives.
    `printf '%s' "$payload" | ${posixCurlCommand()} -sS -X POST "http://127.0.0.1:\${OMNI_AGENT_HOOK_PORT}/hook/copilot" \\`,
    '  --connect-timeout 0.5 --max-time 1.5 \\',
    '  -H "Content-Type: application/x-www-form-urlencoded" \\',
    '  -H "X-Omni-Agent-Hook-Token: ${OMNI_AGENT_HOOK_TOKEN}" \\',
    '  --data-urlencode "paneKey=${OMNI_PANE_KEY}" \\',
    '  --data-urlencode "tabId=${OMNI_TAB_ID}" \\',
    '  --data-urlencode "launchToken=${OMNI_AGENT_LAUNCH_TOKEN}" \\',
    '  --data-urlencode "worktreeId=${OMNI_WORKTREE_ID}" \\',
    '  --data-urlencode "hookEventName=${OMNI_COPILOT_HOOK_EVENT}" \\',
    '  --data-urlencode "env=${OMNI_AGENT_HOOK_ENV}" \\',
    '  --data-urlencode "version=${OMNI_AGENT_HOOK_VERSION}" \\',
    '  --data-urlencode "payload@-" >/dev/null 2>&1 || spool_hook_event',
    'exit 0',
    ''
  ].join('\n')
}
