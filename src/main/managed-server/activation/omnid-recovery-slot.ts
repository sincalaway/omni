/** Only positive host evidence proves slot exit. Unanswered probes stay unverifiable and never authorize starting a second slot. */
import type { ServeReadiness } from '../../server/serve-readiness'
import type { OmnidActivationExpectation } from './omnid-activation-gate'
import { OMNID_INSTALL_MODEL } from '../install/remote-install-model'
import { computeRemoteInstallDir } from '../install/remote-versioned-install'
import { readRemoteOmnidBuildHash } from '../install/omnid-remote-build-hash'
import {
  launchOmnidSlotAndAwaitReadiness,
  OmnidActiveReadinessError,
  probeActiveOmnidReadiness
} from './omnid-active-readiness'
import {
  omnidLivenessProbeCommand,
  omnidLivenessProvenExited,
  parseOmnidLiveness,
  type OmnidLiveness
} from '../install/omnid-remote-launch'
import {
  parseOmnidStopOutcome,
  stopOmnidCommand,
  type OmnidStopOutcome
} from '../install/omnid-remote-process-control'
import {
  execOmnidRemote,
  type OmnidRemoteExecTarget
} from '../install/omnid-remote-runtime-control'
import { omnidActivationTransactionRoot } from './omnid-activation-transaction'
import {
  initialOmnidActivationAdmissionCommand,
  parseInitialOmnidActivationAdmission
} from './omnid-initial-activation-admission'

export const OMNID_SLOT_STOP_WAIT_SECONDS = 20

export type OmnidSlotOptions = OmnidRemoteExecTarget & {
  remoteHome: string
  /** Host Node for legacy slots only; a slot's own runtime marker wins. */
  nodePath: string
  userDataDir: string
  bindHost: string
  port: number
  readinessTimeoutMs?: number
  sleep?: (ms: number) => Promise<void>
}

export type OmnidSlotIdentity = { version: string; remoteDir: string; buildHash: string }

function expectation(identity: OmnidSlotIdentity): OmnidActivationExpectation {
  return { buildHash: identity.buildHash, fullVersion: identity.version }
}

export function omnidSlotDir(options: OmnidSlotOptions, version: string): string {
  return computeRemoteInstallDir(OMNID_INSTALL_MODEL, options.remoteHome, version)
}

/** Hash installed bytes so readiness must prove the same build. */
export async function resolveOmnidSlotIdentity(
  options: OmnidSlotOptions,
  version: string
): Promise<OmnidSlotIdentity> {
  const remoteDir = omnidSlotDir(options, version)
  return { version, remoteDir, buildHash: await readRemoteOmnidBuildHash(options, remoteDir) }
}

export function launchOmnidSlot(
  options: OmnidSlotOptions,
  identity: OmnidSlotIdentity
): Promise<ServeReadiness> {
  return launchOmnidSlotAndAwaitReadiness(
    options,
    {
      remoteInstallDir: identity.remoteDir,
      nodePath: options.nodePath,
      fullVersion: identity.version,
      userDataDir: options.userDataDir,
      bindHost: options.bindHost,
      port: options.port,
      // Every SSH launch is client-managed, so every one may idle out and be woken on connect.
      activationRoot: omnidActivationTransactionRoot(options.host, options.remoteHome)
    },
    expectation(identity)
  )
}

/** Proves the slot serves, starting it only on proven exit. */
export async function ensureOmnidSlotServing(
  options: OmnidSlotOptions,
  identity: OmnidSlotIdentity
): Promise<ServeReadiness> {
  const liveness = parseOmnidLiveness(
    await execOmnidRemote(options, omnidLivenessProbeCommand(options.host, identity.remoteDir))
  )
  if (liveness === 'LIVE') {
    return probeActiveOmnidReadiness(
      { ...options, remoteInstallDir: identity.remoteDir },
      expectation(identity)
    )
  }
  if (!omnidLivenessProvenExited(liveness)) {
    throw new OmnidActiveReadinessError(
      'unverifiable',
      `omnid ${identity.version} process state is unverifiable.`
    )
  }
  return launchOmnidSlot(options, identity)
}

/** `justLaunched` only for a slot this run started; otherwise the readiness PID must agree. */
export async function stopOmnidSlot(
  options: OmnidSlotOptions,
  remoteDir: string,
  justLaunched: boolean
): Promise<OmnidStopOutcome> {
  return parseOmnidStopOutcome(
    await execOmnidRemote(
      options,
      stopOmnidCommand(
        options.host,
        remoteDir,
        justLaunched
          ? { waitSeconds: OMNID_SLOT_STOP_WAIT_SECONDS, justLaunched: true }
          : { waitSeconds: OMNID_SLOT_STOP_WAIT_SECONDS, nodePath: options.nodePath }
      )
    )
  )
}

type OmnidSlotQuiescence = 'exited' | 'other-slot-serving'

/** Prove candidate exit before replacing state and rule out another running slot, unless it already serves. Missing PID files prove nothing: SSH may drop after nohup but before $! is recorded, so inspect data-root ownership. */
export async function quiesceInterruptedOmnidSlot(
  options: OmnidSlotOptions,
  /** `null` when nothing was launched, so only `otherSlot` needs ruling out. */
  version: string | null,
  otherSlot: OmnidSlotIdentity | null
): Promise<OmnidSlotQuiescence> {
  const remoteDir = version === null ? null : omnidSlotDir(options, version)
  const stopped =
    remoteDir === null ? 'already-exited' : await stopOmnidSlot(options, remoteDir, false)
  let exited = stopped === 'stopped' || stopped === 'already-exited'
  if ((stopped === 'unknown' || stopped === 'unconfirmed') && remoteDir !== null) {
    // No verified answer, e.g. the slot died before readiness; liveness decides.
    exited = omnidLivenessProvenExited(await slotLiveness(options, remoteDir))
  }
  if (otherSlot) {
    const other = await slotLiveness(options, otherSlot.remoteDir)
    if (other === 'LIVE' && (exited || stopped === 'no-pid')) {
      // The serving slot holds the instance lock, so a PID-less launch cannot own the state.
      await probeActiveOmnidReadiness(
        { ...options, remoteInstallDir: otherSlot.remoteDir },
        expectation(otherSlot)
      )
      return 'other-slot-serving'
    }
    if (!omnidLivenessProvenExited(other)) {
      throw new OmnidActiveReadinessError(
        'unverifiable',
        `omnid ${version ?? 'candidate'} (${stopped}) and ${otherSlot.version} (${other}) cannot both be ` +
          'ruled out as owners of the shared state; it was not replaced.'
      )
    }
  }
  if (!exited && stopped === 'no-pid' && remoteDir !== null) {
    const admission = parseInitialOmnidActivationAdmission(
      await execOmnidRemote(
        options,
        initialOmnidActivationAdmissionCommand(
          options.host,
          options.userDataDir,
          remoteDir,
          options.nodePath
        )
      )
    )
    exited = admission.decision === 'proceed'
  }
  if (!exited) {
    throw new OmnidActiveReadinessError(
      'unverifiable',
      `omnid ${version ?? 'candidate'} could not be confirmed stopped (${stopped}); replacing its state would be unsafe.`
    )
  }
  return 'exited'
}

export async function slotLiveness(
  options: OmnidSlotOptions,
  remoteDir: string
): Promise<OmnidLiveness> {
  return parseOmnidLiveness(
    await execOmnidRemote(options, omnidLivenessProbeCommand(options.host, remoteDir))
  )
}
