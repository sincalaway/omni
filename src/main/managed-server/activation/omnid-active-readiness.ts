import { evaluateOmnidActivation, type OmnidActivationExpectation } from './omnid-activation-gate'
import {
  omnidLivenessProbeCommand,
  parseOmnidLiveness,
  type OmnidLaunchSpec,
  type OmnidReadinessParse
} from '../install/omnid-remote-launch'
import {
  execOmnidRemote,
  launchOmnidAndAwaitReadiness,
  type OmnidRemoteExecTarget
} from '../install/omnid-remote-runtime-control'
import {
  parseOmnidReadinessWaitOutput,
  readOmnidReadinessNowCommand
} from '../install/omnid-remote-readiness-wait'
import type { ServeReadiness } from '../../server/serve-readiness'
import { withOmnidLogTail } from '../install/omnid-remote-log-tail'
import type { RemoteHostPlatform } from '../../ssh/remote-host/ssh-remote-platform'

type OmnidReadinessFailureVerdict = 'exited' | 'unverifiable' | 'rejected'

export class OmnidActiveReadinessError extends Error {
  constructor(
    readonly verdict: OmnidReadinessFailureVerdict,
    message: string
  ) {
    super(message)
    this.name = 'OmnidActiveReadinessError'
  }
}

/** A launched omnid that did not publish acceptable readiness; inspection failures stay the base error. */
export class OmnidLaunchReadinessError extends OmnidActiveReadinessError {
  constructor(verdict: OmnidReadinessFailureVerdict, message: string) {
    super(verdict, message)
    this.name = 'OmnidLaunchReadinessError'
  }
}

function gatedReadiness(
  parsed: OmnidReadinessParse,
  expectation: OmnidActivationExpectation,
  label: string
): ServeReadiness {
  const readiness = parsed.state === 'ready' ? parsed.readiness : null
  const verdict = evaluateOmnidActivation(readiness, expectation)
  if (verdict.decision === 'reject') {
    throw new OmnidActiveReadinessError(
      'rejected',
      `${label} failed its readiness check: ${verdict.reason}`
    )
  }
  if (!readiness) {
    throw new OmnidActiveReadinessError(
      'rejected',
      `${label} passed activation without a readiness payload.`
    )
  }
  const coverage = omnidDaemonCoverageRefusal(readiness)
  if (coverage) {
    throw new OmnidActiveReadinessError('rejected', `${label} ${coverage}`)
  }
  return readiness
}

/** Require PTY self-test coverage, or handshake on platforms that cannot spawn-probe. Older slots without coverage metadata retain the identity-only gate. */
function omnidDaemonCoverageRefusal(readiness: ServeReadiness): string | null {
  const health = readiness.health
  const coverage = health?.terminalDaemon?.selfTest?.coverage
  if (!health || coverage === undefined || coverage === 'pty-spawn') {
    return null
  }
  if (coverage === 'handshake' && health.platform === 'win32') {
    return null
  }
  return (
    `reported terminal-daemon coverage '${String(coverage)}', which does not prove a PTY can ` +
    `be created on ${health.platform}.`
  )
}

export async function probeActiveOmnidReadiness(
  target: OmnidRemoteExecTarget & { remoteInstallDir: string },
  expectation: OmnidActivationExpectation
): Promise<ServeReadiness> {
  assertActiveOmnidLive(
    await execOmnidRemote(target, omnidLivenessProbeCommand(target.host, target.remoteInstallDir)),
    expectation
  )
  return activeOmnidReadinessFromOutput(
    target.host,
    await execOmnidRemote(
      target,
      readOmnidReadinessNowCommand(target.host, target.remoteInstallDir)
    ),
    expectation
  )
}

/** Throws unless the liveness probe's answer proves the active slot's process is running. */
export function assertActiveOmnidLive(
  livenessOutput: string,
  expectation: OmnidActivationExpectation
): void {
  const liveness = parseOmnidLiveness(livenessOutput)
  if (liveness === 'DEAD') {
    throw new OmnidActiveReadinessError(
      'exited',
      `omnid ${expectation.fullVersion} is recorded active but its process has exited.`
    )
  }
  if (liveness === 'NEVER_LAUNCHED') {
    throw new OmnidActiveReadinessError(
      'exited',
      `omnid ${expectation.fullVersion} is recorded active but was never started from its install directory.`
    )
  }
  if (liveness !== 'LIVE') {
    throw new OmnidActiveReadinessError(
      'unverifiable',
      `omnid ${expectation.fullVersion} process state is unverifiable.`
    )
  }
}

export function activeOmnidReadinessFromOutput(
  host: RemoteHostPlatform,
  readinessOutput: string,
  expectation: OmnidActivationExpectation
): ServeReadiness {
  return gatedReadiness(
    parseOmnidReadinessWaitOutput(host, readinessOutput),
    expectation,
    'The active omnid'
  )
}

/** Accept recovery/rollback launches only when they prove the expected build. */
export async function launchOmnidSlotAndAwaitReadiness(
  target: OmnidRemoteExecTarget & {
    readinessTimeoutMs?: number
    sleep?: (ms: number) => Promise<void>
  },
  spec: OmnidLaunchSpec,
  expectation: OmnidActivationExpectation
): Promise<ServeReadiness> {
  const parsed = await launchOmnidAndAwaitReadiness(target, spec)
  try {
    return gatedReadiness(parsed, expectation, `omnid ${spec.fullVersion}`)
  } catch (error) {
    if (!(error instanceof OmnidActiveReadinessError)) {
      throw error
    }
    const message = await withOmnidLogTail(target, spec.remoteInstallDir, error.message)
    throw new OmnidLaunchReadinessError(error.verdict, message)
  }
}
