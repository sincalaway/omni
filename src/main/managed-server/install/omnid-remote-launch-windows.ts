// Win32-OpenSSH kills session jobs; require native breakaway without WMI/PowerShell, then record PID plus creation time.
import {
  OMNID_WINDOWS_BREAKAWAY_CONTRACT,
  parseWindowsBreakawayLaunchReport,
  WINDOWS_BREAKAWAY_ENV_FLAG,
  WINDOWS_BREAKAWAY_LAUNCH_FLAG,
  WINDOWS_BREAKAWAY_PROCESS_FILE_FLAG,
  WINDOWS_BREAKAWAY_STDERR_FLAG,
  WINDOWS_BREAKAWAY_STDERR_KEEP_PREVIOUS_FLAG,
  WINDOWS_BREAKAWAY_STDOUT_FLAG
} from '../../../shared/remote-runtime/omnid-lifecycle/windows-breakaway-launch'
import { joinRemotePath, type RemoteHostPlatform } from '../../ssh/remote-host/ssh-remote-platform'
import {
  omnidWindowsNodeCommandLine,
  omnidWindowsSlotOpCommand,
  readOmnidWindowsEncodedAnswer
} from './omnid-remote-windows-node'
import {
  OMNID_WINDOWS_ENTRY_MARKER,
  OMNID_WINDOWS_RUNTIME_MARKER
} from '../host-state/omnid-windows-host-script'
import {
  OMNID_LOG_FILENAME,
  OMNID_READINESS_FILENAME,
  OMNID_WINDOWS_PROCESS_FILENAME
} from './omnid-remote-host-support'
import { omnidManagedLaunchEnv, type OmnidLaunchSpec } from './omnid-remote-launch'
import { OMNID_WINDOWS_LAUNCH_REFUSED_CODE } from '../../omnid/diagnostics/omnid-host-unavailable'

export class OmnidWindowsLaunchRefusedError extends Error {
  readonly code = OMNID_WINDOWS_LAUNCH_REFUSED_CODE
  constructor(reason: string) {
    super(
      `The Windows host refused to start omnid outside the SSH session (${reason}). omnid needs ` +
        'a job that allows breakaway and a slot with the process-tree launcher; it never falls ' +
        'back to WMI.'
    )
    this.name = 'OmnidWindowsLaunchRefusedError'
  }
}

/** The launcher reported that it could not start omnid. */
export class OmnidWindowsLaunchFailedError extends Error {
  constructor(detail: string) {
    super(`omnid's Windows launcher did not start the candidate: ${detail}.`)
    this.name = 'OmnidWindowsLaunchFailedError'
  }
}

/** Resolve pinned slot runtime and remove stale instance-stop intent before launch. */
export function windowsOmnidLaunchRuntimeCommand(
  host: RemoteHostPlatform,
  slotDir: string
): string {
  return omnidWindowsSlotOpCommand(host, slotDir, 'slot-runtime', [slotDir, 'clear-stop-request'])
}

export function readWindowsOmnidSlotRuntime(output: string): string {
  const runtime = readOmnidWindowsEncodedAnswer(output, OMNID_WINDOWS_RUNTIME_MARKER)
  if (!runtime) {
    throw new Error('The Windows host did not name the runtime this omnid slot needs.')
  }
  return runtime
}

/** Older host scripts omit entry, implying the legacy single-file launcher. */
export function readWindowsOmnidSlotEntry(
  output: string,
  host: RemoteHostPlatform,
  slotDir: string
): string {
  return (
    readOmnidWindowsEncodedAnswer(output, OMNID_WINDOWS_ENTRY_MARKER) ??
    joinRemotePath(host, slotDir, 'omnid.js')
  )
}

export function windowsOmnidLaunchCommand(
  host: RemoteHostPlatform,
  spec: OmnidLaunchSpec,
  slotRuntime: string,
  slotEntry = joinRemotePath(host, spec.remoteInstallDir, 'omnid.js')
): string {
  const dir = spec.remoteInstallDir
  return omnidWindowsNodeCommandLine(slotRuntime, [
    slotEntry,
    WINDOWS_BREAKAWAY_LAUNCH_FLAG,
    // CREATE_ALWAYS removes stale readiness before the launcher returns.
    WINDOWS_BREAKAWAY_STDOUT_FLAG,
    joinRemotePath(host, dir, OMNID_READINESS_FILENAME),
    WINDOWS_BREAKAWAY_STDERR_FLAG,
    joinRemotePath(host, dir, OMNID_LOG_FILENAME),
    // Preserve previous stderr for crash diagnosis across restart.
    WINDOWS_BREAKAWAY_STDERR_KEEP_PREVIOUS_FLAG,
    WINDOWS_BREAKAWAY_PROCESS_FILE_FLAG,
    joinRemotePath(host, dir, OMNID_WINDOWS_PROCESS_FILENAME),
    WINDOWS_BREAKAWAY_ENV_FLAG,
    `OMNI_VERSION=${spec.fullVersion}`,
    WINDOWS_BREAKAWAY_ENV_FLAG,
    `OMNI_USER_DATA=${spec.userDataDir}`,
    ...omnidManagedLaunchEnv(spec).flatMap(([name, value]) => [
      WINDOWS_BREAKAWAY_ENV_FLAG,
      `${name}=${value}`
    ]),
    OMNID_WINDOWS_BREAKAWAY_CONTRACT.argsFlag,
    '--json',
    '--bind',
    spec.bindHost,
    '--port',
    String(spec.port)
  ])
}

export function hasWindowsOmnidLaunchReport(output: string): boolean {
  return parseWindowsBreakawayLaunchReport(OMNID_WINDOWS_BREAKAWAY_CONTRACT, output) !== null
}

/** Return launched PID or surface native-breakaway refusal/failure. */
export function readWindowsOmnidLaunchReport(output: string): number {
  const report = parseWindowsBreakawayLaunchReport(OMNID_WINDOWS_BREAKAWAY_CONTRACT, output)
  if (report?.method === 'breakaway') {
    return report.pid
  }
  if (report?.method === 'unavailable') {
    throw new OmnidWindowsLaunchRefusedError(
      report.step ? `${report.reason} at ${report.step}` : report.reason
    )
  }
  if (report?.method === 'failed') {
    throw new OmnidWindowsLaunchFailedError(
      `${report.reason}${report.step ? ` at ${report.step}` : ''} (code ${String(report.code ?? 0)})`
    )
  }
  throw new Error("omnid's Windows launcher did not start the candidate: no launch report.")
}
