import { writeOmnidActivationRecord } from '../activation/omnid-activation-record-store'
import type { OmnidActivationRecoveryResult } from '../activation/omnid-activation-recovery'
import type { OmnidDecommissionRecoveryPlan } from './omnid-decommission-transaction'
import { settleOmnidDecommissionStop } from './omnid-decommission-stop'
import {
  omnidLivenessProbeCommand,
  omnidLivenessProvenExited,
  parseOmnidLiveness
} from '../install/omnid-remote-launch'
import { execOmnidRemote } from '../install/omnid-remote-runtime-control'
import {
  ensureOmnidSlotServing,
  omnidSlotDir,
  resolveOmnidSlotIdentity,
  type OmnidSlotOptions
} from '../activation/omnid-recovery-slot'

/** Only proven exit clears an interrupted decommission journal. */
export async function reconcileOmnidDecommission(
  options: OmnidSlotOptions,
  plan: OmnidDecommissionRecoveryPlan
): Promise<OmnidActivationRecoveryResult> {
  if (plan.action === 'keep-serving') {
    const identity = await resolveOmnidSlotIdentity(options, plan.version)
    return {
      outcome: 'recovered',
      resolution: 'restored-incumbent',
      activeVersion: plan.version,
      readiness: await ensureOmnidSlotServing(options, identity)
    }
  }
  if (plan.action === 'resume-stop') {
    const settlement = await settleOmnidDecommissionStop(options, plan.request)
    if (settlement.state === 'unsettled') {
      return {
        outcome: 'refused',
        verdict: settlement.verdict,
        code: 'omnid_recovery_decommission_unsettled',
        reason: settlement.reason
      }
    }
    if (settlement.state === 'withdrawn') {
      return reconcileOmnidDecommission(options, {
        action: 'keep-serving',
        version: plan.request.version
      })
    }
    return reconcileOmnidDecommission(options, {
      action: 'confirm-decommissioned',
      version: plan.request.version,
      record: plan.record
    })
  }
  // Live or unanswered slots retain the fence; only proven exit permits commit.
  const liveness = parseOmnidLiveness(
    await execOmnidRemote(
      options,
      omnidLivenessProbeCommand(options.host, omnidSlotDir(options, plan.version))
    )
  )
  if (!omnidLivenessProvenExited(liveness)) {
    return {
      outcome: 'refused',
      verdict: liveness === 'LIVE' ? 'live' : 'unverifiable',
      code: 'omnid_recovery_decommissioned_slot_not_exited',
      reason: `omnid ${plan.version} is recorded as stopped but is ${liveness.toLowerCase()}.`
    }
  }
  if (plan.record) {
    await writeOmnidActivationRecord(options, plan.record)
  }
  return { outcome: 'recovered', resolution: 'committed', activeVersion: null, readiness: null }
}
