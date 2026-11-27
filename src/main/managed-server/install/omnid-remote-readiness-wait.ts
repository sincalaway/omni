// Wait on-host in one bounded exec; repeated SSH polling spawned process bursts and triggered Windows EDR.
import { quotePosixShell } from '../../../shared/shell/launch/shell-argument-quoting'
import {
  isWindowsRemoteHost,
  joinRemotePath,
  type RemoteHostPlatform
} from '../../ssh/remote-host/ssh-remote-platform'
import {
  OMNID_PID_FILENAME,
  OMNID_PID_MACHINE_FILENAME,
  OMNID_READINESS_FILENAME,
  OMNID_READINESS_MAX_BYTES,
  OMNID_LAUNCH_MACHINE_COMMAND,
  POSIX_NO_SUCH_PROCESS_CASE
} from './omnid-remote-host-support'
import {
  parseOmnidReadinessOutput,
  readOmnidReadinessCommand,
  type OmnidReadinessParse
} from './omnid-remote-launch'
import {
  omnidWindowsSlotOpCommand,
  readOmnidWindowsEncodedAnswer
} from './omnid-remote-windows-node'
import { OMNID_WINDOWS_READINESS_MARKER } from '../host-state/omnid-windows-host-script'

// Stay below the 30-second exec timeout so waits can answer before channel expiry.
export const OMNID_READINESS_WAIT_MAX_SECONDS = 20

const OMNID_LAUNCH_EXITED_MARKER = 'OMNID_LAUNCH_EXITED'

function posixReadinessWaitCommand(
  host: RemoteHostPlatform,
  remoteInstallDir: string,
  waitSeconds: number
): string {
  const file = quotePosixShell(joinRemotePath(host, remoteInstallDir, OMNID_READINESS_FILENAME))
  const read = `head -c ${OMNID_READINESS_MAX_BYTES + 1} ${file} 2>/dev/null`
  const pidFile = quotePosixShell(joinRemotePath(host, remoteInstallDir, OMNID_PID_FILENAME))
  const pidMachine = quotePosixShell(
    joinRemotePath(host, remoteInstallDir, OMNID_PID_MACHINE_FILENAME)
  )
  return [
    // Fail early only on proven exit from the launching machine; shared homes and unverified PIDs must keep waiting.
    `omnid_launch_here() { omnid_recorded=$(cat ${pidMachine} 2>/dev/null) && [ -n "$omnid_recorded" ] && [ "$omnid_recorded" = "$(${OMNID_LAUNCH_MACHINE_COMMAND} 2>/dev/null)" ]; };`,
    `omnid_launch_exited() { omnid_launch_here || return 1; pid=$(cat ${pidFile} 2>/dev/null); case "$pid" in "" | *[!0-9]*) return 1;; esac;`,
    `probe_error=$(LC_ALL=C kill -0 "$pid" 2>&1) || { case "$probe_error" in ${POSIX_NO_SUCH_PROCESS_CASE}) return 0;; esac; return 1; };`,
    'case "$(ps -o stat= -p "$pid" 2>/dev/null)" in Z*) return 0;; esac; return 1; };',
    // Probe fractional sleep once; POSIX hosts may support only integer seconds.
    'if sleep 0.05 2>/dev/null; then omnid_readiness_wait_step=0.05; omnid_readiness_full_every=5;',
    'else omnid_readiness_wait_step=1; omnid_readiness_full_every=1; fi;',
    // Bound elapsed time, not iterations: slow filesystem reads otherwise overrun the client exec deadline.
    `omnid_readiness_wait_end=$(($(date +%s) + ${waitSeconds})); omnid_readiness_polls=0;`,
    // Between full checks (every 0.25 s) only a builtin test watches for the file, so polling spawns nothing.
    `while :; do if [ -s ${file} ] || [ $((omnid_readiness_polls % omnid_readiness_full_every)) -eq 0 ]; then`,
    '[ "$(date +%s)" -lt "$omnid_readiness_wait_end" ] || break;',
    `[ "$(${read} | wc -l)" -gt 0 ] && break;`,
    `[ "$(${read} | wc -c)" -gt ${OMNID_READINESS_MAX_BYTES} ] && break;`,
    `omnid_launch_exited && { echo ${OMNID_LAUNCH_EXITED_MARKER}; break; };`,
    'fi; omnid_readiness_polls=$((omnid_readiness_polls + 1)); sleep "$omnid_readiness_wait_step"; done;',
    `${read} || true`
  ].join(' ')
}

export function omnidReadinessWaitCommand(
  host: RemoteHostPlatform,
  remoteInstallDir: string,
  waitSeconds: number
): string {
  const seconds = Math.max(0, Math.min(OMNID_READINESS_WAIT_MAX_SECONDS, Math.ceil(waitSeconds)))
  if (!isWindowsRemoteHost(host)) {
    return posixReadinessWaitCommand(host, remoteInstallDir, seconds)
  }
  return omnidWindowsSlotOpCommand(host, remoteInstallDir, 'readiness-wait', [
    joinRemotePath(host, remoteInstallDir, OMNID_READINESS_FILENAME),
    String(OMNID_READINESS_MAX_BYTES),
    String(seconds)
  ])
}

export function parseOmnidReadinessWaitOutput(
  host: RemoteHostPlatform,
  output: string
): OmnidReadinessParse {
  return parseOmnidReadinessOutput(
    isWindowsRemoteHost(host)
      ? (readOmnidWindowsEncodedAnswer(output, OMNID_WINDOWS_READINESS_MARKER) ?? '')
      : withoutLaunchExitedMarker(output)
  )
}

export function omnidLaunchExitedDuringWait(host: RemoteHostPlatform, output: string): boolean {
  return !isWindowsRemoteHost(host) && output.startsWith(`${OMNID_LAUNCH_EXITED_MARKER}\n`)
}

function withoutLaunchExitedMarker(output: string): string {
  return output.startsWith(`${OMNID_LAUNCH_EXITED_MARKER}\n`)
    ? output.slice(OMNID_LAUNCH_EXITED_MARKER.length + 1)
    : output
}

export function readOmnidReadinessNowCommand(
  host: RemoteHostPlatform,
  remoteInstallDir: string
): string {
  // Windows host wait with zero delay substitutes for the unavailable head command.
  return isWindowsRemoteHost(host)
    ? omnidReadinessWaitCommand(host, remoteInstallDir, 0)
    : readOmnidReadinessCommand(host, remoteInstallDir)
}
