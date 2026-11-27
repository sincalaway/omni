import { evaluateOmnidActivation, type OmnidActivationVerdict } from './omnid-activation-gate'
import { omnidActivationTransactionRoot } from './omnid-activation-transaction'
import type { OmnidReadinessParse } from '../install/omnid-remote-launch'
import {
  launchOmnidAndAwaitReadiness,
  type OmnidRemoteExecTarget
} from '../install/omnid-remote-runtime-control'
import { isUnconfirmedSshCommandTermination } from '../../ssh/remote-exec/remote-exec-command'

type CandidateLaunchTarget = Parameters<typeof launchOmnidAndAwaitReadiness>[0] &
  OmnidRemoteExecTarget & {
    remoteHome: string
    nodePath: string
    userDataDir: string
    bindHost: string
    port: number
  }

/** Rethrow unconfirmed SSH cleanup: it provides no candidate evidence and must never mean rejection. */
export async function launchAndJudgeOmnidSlot(
  options: CandidateLaunchTarget,
  slot: { remoteInstallDir: string; fullVersion: string; buildHash: string }
): Promise<{ verdict: OmnidActivationVerdict; launchError: unknown }> {
  let parsed: OmnidReadinessParse | null = null
  let launchError: unknown
  try {
    parsed = await launchOmnidAndAwaitReadiness(options, {
      remoteInstallDir: slot.remoteInstallDir,
      nodePath: options.nodePath,
      fullVersion: slot.fullVersion,
      userDataDir: options.userDataDir,
      bindHost: options.bindHost,
      port: options.port,
      activationRoot: omnidActivationTransactionRoot(options.host, options.remoteHome)
    })
  } catch (error) {
    if (isUnconfirmedSshCommandTermination(error)) {
      throw error
    }
    launchError = error
  }
  const verdict = evaluateOmnidActivation(parsed?.state === 'ready' ? parsed.readiness : null, {
    buildHash: slot.buildHash,
    fullVersion: slot.fullVersion
  })
  return { verdict, launchError }
}
