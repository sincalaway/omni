/**
 * WSL reads an active slot's liveness, readiness and pid in one guest command; SSH keeps
 * `probeActiveOmnidReadiness`'s separate reads. The answers are judged exactly as those are.
 */
import type { OmnidHostTarget } from '../../managed-server/install/omnid-host-transport'
import type { OmnidRemoteContext } from '../../managed-server/install/omnid-remote-context'
import { omnidLivenessProbeCommand } from '../../managed-server/install/omnid-remote-launch'
import { readOmnidReadinessNowCommand } from '../../managed-server/install/omnid-remote-readiness-wait'
import { execOmnidRemote } from '../../managed-server/install/omnid-remote-runtime-control'
import { OMNID_PID_FILENAME } from '../../managed-server/install/omnid-remote-host-support'
import { managedOmnidInstallDir } from '../../managed-server/lifecycle/omnid-managed-runtime-context'
import {
  activeOmnidReadinessFromOutput,
  assertActiveOmnidLive,
  OmnidActiveReadinessError
} from '../../managed-server/activation/omnid-active-readiness'
import { computeLocalOmnidBuildHash } from '../../managed-server/install/omnid-local-build-hash'
import type { ServeReadiness } from '../../server/serve-readiness'
import { quotePosixShell } from '../../../shared/shell/launch/shell-argument-quoting'
import { OMNID_WSL_HOST_ENV } from '../../../shared/remote-runtime/serve-supervisor/omnid-server-launch-env'
import { execCommand } from '../../ssh/remote-exec/remote-exec-command'
import { joinRemotePath } from '../../ssh/remote-host/ssh-remote-platform'

const SECTION_END = '__OMNI_WSL_ACTIVE_PROBE_END__'
const WSL_HOST_LAUNCH = '__OMNI_WSL_HOST_LAUNCH__'
const OTHER_LAUNCH = '__OMNI_OTHER_LAUNCH__'

/**
 * How the serving omnid was started: by a WSL host (it carries the marker), some other way
 * (usually an SSH host pointed at the distro, #43632), or unknown when its environment is unreadable.
 */
export type WslOmnidLaunchMode = 'wsl-host' | 'other' | 'unknown'

type WslContext = OmnidRemoteContext<OmnidHostTarget>

function pidFile(context: WslContext, fullVersion: string): string {
  return quotePosixShell(
    joinRemotePath(context.host, managedOmnidInstallDir(context, fullVersion), OMNID_PID_FILENAME)
  )
}

function pidCommand(context: WslContext, fullVersion: string): string {
  return `cat ${pidFile(context, fullVersion)} 2>/dev/null || true`
}

/**
 * The readiness file says nothing of the launch, so read the process's own environment. An
 * unreadable or empty one (another user's process, a kernel thread) prints nothing: unknown.
 */
function launchModeCommand(context: WslContext, fullVersion: string): string {
  return (
    `omnid_lp=$(cat ${pidFile(context, fullVersion)} 2>/dev/null); case "$omnid_lp" in "" | *[!0-9]*) ;; ` +
    `*) omnid_le=$(tr '\\0' '\\n' 2>/dev/null < "/proc/$omnid_lp/environ"); ` +
    `if [ -n "$omnid_le" ]; then if printf '%s\\n' "$omnid_le" | ` +
    `grep -qx ${quotePosixShell(`${OMNID_WSL_HOST_ENV}=1`)}; then echo ${WSL_HOST_LAUNCH}; ` +
    `else echo ${OTHER_LAUNCH}; fi; fi;; esac`
  )
}

function parseLaunchMode(output: string): WslOmnidLaunchMode {
  // A pid file without its newline runs the pid and the answer together.
  return output.includes(WSL_HOST_LAUNCH)
    ? 'wsl-host'
    : output.includes(OTHER_LAUNCH)
      ? 'other'
      : 'unknown'
}

function parsePid(output: string): number | null {
  const pid = Number.parseInt(output, 10)
  return Number.isSafeInteger(pid) && pid > 0 ? pid : null
}

export async function readWslOmnidPid(
  context: WslContext,
  fullVersion: string,
  signal?: AbortSignal
): Promise<number | null> {
  return parsePid(
    await execCommand(context.connection, pidCommand(context, fullVersion), { signal })
  )
}

/** Each section ends with a marker on its own line; the newline before it is the probe's own. */
export function wslOmnidActiveProbeCommand(context: WslContext, fullVersion: string): string {
  const installDir = managedOmnidInstallDir(context, fullVersion)
  const end = `printf '\\n%s\\n' ${SECTION_END}`
  return [
    omnidLivenessProbeCommand(context.host, installDir),
    end,
    readOmnidReadinessNowCommand(context.host, installDir),
    end,
    pidCommand(context, fullVersion),
    // Same section as the pid: parsePid reads only its first number.
    launchModeCommand(context, fullVersion)
  ].join('\n')
}

export async function probeWslActiveOmnid(
  context: WslContext,
  localOmnidDir: string,
  fullVersion: string,
  signal?: AbortSignal
): Promise<{ readiness: ServeReadiness; pid: number | null; launch: WslOmnidLaunchMode }> {
  const output = await execOmnidRemote(
    { conn: context.connection, host: context.host, signal },
    wslOmnidActiveProbeCommand(context, fullVersion)
  )
  const sections = output.split(`\n${SECTION_END}\n`)
  if (sections.length !== 3) {
    throw new OmnidActiveReadinessError(
      'unverifiable',
      `omnid ${fullVersion} process state is unverifiable.`
    )
  }
  const [liveness = '', readiness = '', pid = ''] = sections
  const expectation = { buildHash: computeLocalOmnidBuildHash(localOmnidDir), fullVersion }
  assertActiveOmnidLive(liveness, expectation)
  return {
    readiness: activeOmnidReadinessFromOutput(context.host, readiness, expectation),
    pid: parsePid(pid),
    launch: parseLaunchMode(pid)
  }
}
