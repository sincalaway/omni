// Decorate logged errors with a bounded redacted host tail, never telemetry; missing host evidence preserves the original failure.
import { redactString } from '../../../shared/observability/redactor'
import { quotePosixShell } from '../../../shared/shell/launch/shell-argument-quoting'
import { OMNID_LOG_FILENAME } from './omnid-remote-host-support'
import { execCommand } from '../../ssh/remote-exec/remote-exec-command'
import {
  isWindowsRemoteHost,
  joinRemotePath,
  type RemoteHostPlatform
} from '../../ssh/remote-host/ssh-remote-platform'
import {
  omnidWindowsSlotOpCommand,
  readOmnidWindowsEncodedAnswer
} from './omnid-remote-windows-node'
import { OMNID_WINDOWS_LOG_TAIL_MARKER } from '../host-state/omnid-windows-host-script'
import type { OmnidRemoteExecTarget } from './omnid-remote-runtime-control'

export const OMNID_LOG_TAIL_LINES = 40
export const OMNID_LOG_TAIL_MAX_BYTES = 8 * 1024
// Error decoration must not add an unbounded delay.
const OMNID_LOG_TAIL_TIMEOUT_MS = 10_000

export function omnidLogTailCommand(host: RemoteHostPlatform, slotDir: string): string {
  const log = joinRemotePath(host, slotDir, OMNID_LOG_FILENAME)
  if (isWindowsRemoteHost(host)) {
    return omnidWindowsSlotOpCommand(host, slotDir, 'log-tail', [
      log,
      String(OMNID_LOG_TAIL_MAX_BYTES)
    ])
  }
  return `tail -c ${OMNID_LOG_TAIL_MAX_BYTES} ${quotePosixShell(log)} 2>/dev/null || true`
}

export function parseOmnidLogTail(host: RemoteHostPlatform, output: string): string | null {
  const raw = isWindowsRemoteHost(host)
    ? (readOmnidWindowsEncodedAnswer(output, OMNID_WINDOWS_LOG_TAIL_MARKER) ?? '')
    : output
  const bounded = Buffer.from(raw, 'utf8').subarray(-OMNID_LOG_TAIL_MAX_BYTES).toString('utf8')
  const lines = bounded.replace(/\s+$/u, '').split(/\r?\n/u).slice(-OMNID_LOG_TAIL_LINES)
  const tail = redactString(lines.join('\n'))
  return tail.trim() ? tail : null
}

async function readOmnidLogTail(
  target: OmnidRemoteExecTarget,
  slotDir: string
): Promise<string | null> {
  try {
    // Observe cancellation failures without reusing the already-aborted request signal.
    const output = await execCommand(target.conn, omnidLogTailCommand(target.host, slotDir), {
      wrapCommand: target.host.commandDialect !== 'powershell',
      timeoutMs: OMNID_LOG_TAIL_TIMEOUT_MS
    })
    return parseOmnidLogTail(target.host, output)
  } catch (error) {
    console.warn('[ssh] Could not read the omnid.log tail:', error)
    return null
  }
}

export async function withOmnidLogTail(
  target: OmnidRemoteExecTarget,
  slotDir: string,
  message: string
): Promise<string> {
  const tail = await readOmnidLogTail(target, slotDir)
  return tail ? `${message}\nLast lines of omnid.log:\n${tail}` : message
}
