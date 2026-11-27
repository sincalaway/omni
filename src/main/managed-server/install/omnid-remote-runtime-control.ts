import { OMNID_STARTUP_READINESS_TIMEOUT_MS } from '../../../shared/remote-runtime/omnid-distribution/omnid-profile-preflight'
import {
  omnidLaunchCommand,
  parseOmnidReadinessOutput,
  type OmnidLaunchSpec,
  type OmnidReadinessParse
} from './omnid-remote-launch'
import {
  hasWindowsOmnidLaunchReport,
  readWindowsOmnidLaunchReport,
  readWindowsOmnidSlotRuntime,
  readWindowsOmnidSlotEntry,
  windowsOmnidLaunchCommand,
  windowsOmnidLaunchRuntimeCommand
} from './omnid-remote-launch-windows'
import {
  OMNID_READINESS_WAIT_MAX_SECONDS,
  omnidLaunchExitedDuringWait,
  omnidReadinessWaitCommand,
  parseOmnidReadinessWaitOutput
} from './omnid-remote-readiness-wait'
import type { OmnidHostTransport } from './omnid-host-transport'
import { errorMessage } from '../../../shared/errors/error-message'
import {
  execCommand,
  isSshCommandExitError,
  isUnconfirmedSshCommandTermination
} from '../../ssh/remote-exec/remote-exec-command'
import {
  currentOmnidFence,
  isOmnidFenceLost,
  OmnidFenceLostError,
  posixOmnidFenceGuard
} from '../activation/omnid-activation-fence-scope'
import { omnidWindowsHomeOpCommand } from './omnid-remote-windows-node'
import { OMNID_WINDOWS_FENCE_ARG } from '../host-state/omnid-windows-host-fence-ops'
import {
  isWindowsRemoteHost,
  type RemoteHostPlatform
} from '../../ssh/remote-host/ssh-remote-platform'

// Pause even after early host answers to avoid a tight retry loop.
const READINESS_RETRY_PAUSE_MS = 1_000

export type OmnidRemoteExecTarget = {
  conn: OmnidHostTransport
  host: RemoteHostPlatform
  signal?: AbortSignal
  /** Locates the runtime store for host-record scripts; required on Windows, unused elsewhere. */
  remoteHome?: string
}

/** A held activation fence must still name this run before any host step. */
export async function execOmnidRemote(
  target: OmnidRemoteExecTarget,
  command: string,
  signal = target.signal
): Promise<string> {
  const fence = currentOmnidFence()
  const run = (line: string): Promise<string> =>
    execCommand(target.conn, line, {
      wrapCommand: target.host.commandDialect !== 'powershell',
      signal
    })
  try {
    if (!fence) {
      return await run(command)
    }
    if (!isWindowsRemoteHost(target.host)) {
      return await run(`${posixOmnidFenceGuard(fence)} ${command}`)
    }
    // Host ops check ownership internally; other commands need a preceding check.
    if (!command.includes(OMNID_WINDOWS_FENCE_ARG) && target.remoteHome) {
      await run(omnidWindowsHomeOpCommand(target.host, target.remoteHome, 'fence-check', []))
    }
    return await run(command)
  } catch (error) {
    if (isUnconfirmedSshCommandTermination(error)) {
      throw error
    }
    throw isOmnidFenceLost(error) ? new OmnidFenceLostError() : error
  }
}

/** Only confirmed failures use fallback; unconfirmed failures and lost fences propagate. */
export function execOmnidRemoteOr(
  target: OmnidRemoteExecTarget,
  command: string,
  fallback = ''
): Promise<string> {
  return execOmnidRemote(target, command).catch((error: unknown) => {
    if (isUnconfirmedSshCommandTermination(error) || error instanceof OmnidFenceLostError) {
      throw error
    }
    return fallback
  })
}

/** Recovery paths must finish even when the request that started them was cancelled. */
export function withoutAbortSignal<T extends { signal?: AbortSignal }>(
  options: T
): Omit<T, 'signal'> {
  const { signal: _signal, ...rest } = options
  return rest
}

export async function launchOmnidAndAwaitReadiness(
  target: OmnidRemoteExecTarget & {
    readinessTimeoutMs?: number
    sleep?: (ms: number) => Promise<void>
  },
  spec: OmnidLaunchSpec
): Promise<OmnidReadinessParse> {
  if (isWindowsRemoteHost(target.host)) {
    const slotAnswer = await execOmnidRemote(
      target,
      windowsOmnidLaunchRuntimeCommand(target.host, spec.remoteInstallDir)
    )
    const slotRuntime = readWindowsOmnidSlotRuntime(slotAnswer)
    const slotEntry = readWindowsOmnidSlotEntry(slotAnswer, target.host, spec.remoteInstallDir)
    readWindowsOmnidLaunchReport(
      await windowsLaunchReportOutput(
        target,
        windowsOmnidLaunchCommand(target.host, spec, slotRuntime, slotEntry)
      )
    )
  } else {
    await execOmnidRemote(
      target,
      omnidLaunchCommand(
        target.host,
        spec,
        target.conn.omnidLaunchDetach ?? 'nohup',
        (await target.conn.omnidLaunchEnv?.({ fullVersion: spec.fullVersion })) ?? []
      )
    )
  }
  const deadline = Date.now() + (target.readinessTimeoutMs ?? OMNID_STARTUP_READINESS_TIMEOUT_MS)
  const sleep = target.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)))
  let last = parseOmnidReadinessOutput('')
  let lastWaitError: unknown
  // Always read once, even if client scheduling outlasted the deadline.
  for (let first = true; first || Date.now() < deadline; first = false) {
    target.signal?.throwIfAborted()
    const waitSeconds = Math.min(
      OMNID_READINESS_WAIT_MAX_SECONDS,
      Math.ceil((deadline - Date.now()) / 1000)
    )
    let output: string
    try {
      output = await execOmnidRemote(
        target,
        omnidReadinessWaitCommand(target.host, spec.remoteInstallDir, waitSeconds)
      )
    } catch (error) {
      if (
        (error instanceof Error && error.name === 'AbortError') ||
        isUnconfirmedSshCommandTermination(error) ||
        error instanceof OmnidFenceLostError
      ) {
        throw error
      }
      // Failed reads do not prove launch failure; stopping here could kill a healthy candidate.
      lastWaitError = error
      console.warn(`[omnid] readiness wait failed; retrying: ${errorMessage(error)}`)
      await sleep(READINESS_RETRY_PAUSE_MS)
      continue
    }
    target.signal?.throwIfAborted()
    lastWaitError = undefined
    last = parseOmnidReadinessWaitOutput(target.host, output)
    // An exited launch answers as the deadline would, so callers attach the same log tail.
    if (last.state !== 'pending' || omnidLaunchExitedDuringWait(target.host, output)) {
      return last
    }
    await sleep(READINESS_RETRY_PAUSE_MS)
  }
  if (lastWaitError !== undefined) {
    throw lastWaitError
  }
  return last
}

/** The launcher writes its report before exiting nonzero, so a failed launch still names its cause. */
async function windowsLaunchReportOutput(
  target: OmnidRemoteExecTarget,
  command: string
): Promise<string> {
  try {
    return await execOmnidRemote(target, command)
  } catch (error) {
    // Without a report the command error carries the better diagnostic.
    if (isSshCommandExitError(error) && hasWindowsOmnidLaunchReport(error.stdout)) {
      return error.stdout
    }
    throw error
  }
}
