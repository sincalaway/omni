/** Reuse SSH update admission: keep newer, rolled-back or launch-rejected incumbents serving; fenced activation replans before committing. */
import {
  OMNID_HOST_NEWER_DEFERRAL_CODE,
  OMNID_UPDATE_WSL_MOVE_RUNNING_CODE,
  type WslHostDeferredUpdate
} from '../../../shared/remote-runtime/wsl-hosts/wsl-host-types'
import { refuseOmnidHostDowngrade } from '../../managed-server/activation/omnid-host-version-admission'
import type { ServeReadiness } from '../../server/serve-readiness'
import type { OmnidActivationRecord } from '../../managed-server/activation/omnid-activation-record'
import { readOmnidActivationRecord } from '../../managed-server/activation/omnid-activation-record-store'
import { readOmnidActivationTransaction } from '../../managed-server/activation/omnid-activation-transaction-store'
import { isWaitingOmnidUpdateDeferral } from '../../managed-server/lifecycle/omnid-managed-auto-update'
import {
  omnidUpdateSkipRefusal,
  planOmnidUpdateForIntent,
  type ManagedOmnidAutoUpdatePlan,
  type OmnidUpdateIntent
} from '../../managed-server/lifecycle/omnid-managed-update-decision'
import {
  omnidUpdateFailureThisLaunch,
  recordOmnidUpdateFailedThisLaunch,
  type OmnidUpdateFailure,
  type OmnidUpdateFailureHost
} from '../../managed-server/lifecycle/omnid-managed-update-failure-memory'
import { OMNID_ACTIVATION_POLICY_REFUSED_CODE } from '../../managed-server/activation/omnid-installed-activation'
import type { OmnidSlotOptions } from '../../managed-server/activation/omnid-recovery-slot'
import { adoptRunningOmnidVersion } from '../../managed-server/activation/omnid-running-version-adoption'
import type { WslOmnidLaunch } from './wsl-omnid-launch-contract'

type WslOmnidReadyLaunch = Extract<WslOmnidLaunch, { outcome: 'ready' }>

export type WslOmnidUpdateAdmission =
  | {
      action: 'serve'
      version: string
      readiness: ServeReadiness
      deferredUpdate: WslHostDeferredUpdate | null
    }
  /** Another run holds the host fence; a later connect adopts or deploys. */
  | { action: 'defer'; deferredUpdate: WslHostDeferredUpdate }
  /** Deploy this app's build on this record. */
  | { action: 'deploy'; record: OmnidActivationRecord }

export async function admitWslOmnidUpdate(args: {
  slot: OmnidSlotOptions
  record: OmnidActivationRecord
  candidateVersion: string
  appVersion: string
  host: OmnidUpdateFailureHost
  intent: OmnidUpdateIntent
  /** A project move to this distro runs here: a redeploy would cut it off, even when forced. */
  moveRunning?: boolean
}): Promise<WslOmnidUpdateAdmission> {
  const { record, candidateVersion, appVersion } = args
  if (!record.active) {
    return { action: 'deploy', record }
  }
  const failure = omnidUpdateFailureThisLaunch(args.host)
  const plan = planOmnidUpdateForIntent(args.intent, {
    record,
    candidateVersion,
    appVersion,
    failedBefore: failure !== null
  })
  const heldForMove = args.moveRunning === true && plan.action === 'update'
  if (!heldForMove && (plan.action !== 'skip' || plan.reason === 'current')) {
    return { action: 'deploy', record }
  }
  const adopted = await adoptRunningOmnidVersion(args.slot, record, candidateVersion)
  if (!adopted) {
    // Nothing active any more: deploy on the record the wake read; its fenced admission re-plans.
    return { action: 'deploy', record: await readOmnidActivationRecord(args.slot) }
  }
  if ('outcome' in adopted) {
    const { candidateVersion: version, code, reason, forceable } = adopted
    return {
      action: 'defer',
      deferredUpdate: { candidateVersion: version, code, reason, forceable: forceable === true }
    }
  }
  return {
    action: 'serve',
    version: adopted.version,
    readiness: adopted.readiness,
    deferredUpdate:
      adopted.version === candidateVersion
        ? null
        : heldForMove
          ? {
              candidateVersion,
              code: OMNID_UPDATE_WSL_MOVE_RUNNING_CODE,
              reason:
                'A project is moving to this WSL host; its server updates once the move finishes.',
              forceable: false
            }
          : skippedUpdateHint(plan, failure, record, candidateVersion, appVersion)
  }
}

/** The launch an admission ends in, or the record to deploy on. */
export async function admitWslOmnidLaunch(
  args: Parameters<typeof admitWslOmnidUpdate>[0],
  distro: string,
  readyLaunch: (serving: {
    fullVersion: string
    readiness: ServeReadiness
  }) => Promise<WslOmnidReadyLaunch>
): Promise<WslOmnidLaunch | OmnidActivationRecord> {
  const admission = await admitWslOmnidUpdate(args)
  if (admission.action === 'deploy') {
    return admission.record
  }
  if (admission.action === 'defer') {
    return { outcome: 'deferred', distro, ...admission.deferredUpdate }
  }
  const ready = await readyLaunch({
    fullVersion: admission.version,
    readiness: admission.readiness
  })
  return admission.deferredUpdate ? { ...ready, deferredUpdate: admission.deferredUpdate } : ready
}

/** Offer Update/Force for retriable host deferrals; newer hosts get no hint because Update cannot change that refusal. */
function skippedUpdateHint(
  plan: ManagedOmnidAutoUpdatePlan,
  failure: OmnidUpdateFailure | null,
  record: OmnidActivationRecord,
  candidateVersion: string,
  appVersion: string
): WslHostDeferredUpdate | null {
  if (plan.action !== 'skip') {
    return null
  }
  if (plan.reason === 'failed-before' && failure) {
    return { candidateVersion, ...failure, forceable: true }
  }
  const refusal =
    plan.reason === 'rolled-back'
      ? omnidUpdateSkipRefusal(plan, record, candidateVersion, appVersion)
      : null
  return refusal
    ? {
        candidateVersion,
        code: OMNID_ACTIVATION_POLICY_REFUSED_CODE,
        reason: refusal,
        forceable: true
      }
    : null
}

/** Do not retry rejected/thrown incumbent updates this launch, matching SSH. Waits/policy refusals never attempted activation and record no failure. */
export function recordWslOmnidUpdateFailure(
  host: OmnidUpdateFailureHost,
  incumbentVersion: string | null,
  failure: OmnidUpdateFailure | null
): void {
  if (incumbentVersion && failure) {
    recordOmnidUpdateFailedThisLaunch(host, failure)
  }
}

export function wslOmnidDeferralFailure(deployed: {
  code: string
  reason: string
}): OmnidUpdateFailure | null {
  return isWaitingOmnidUpdateDeferral(deployed.code) ||
    deployed.code === OMNID_ACTIVATION_POLICY_REFUSED_CODE
    ? null
    : { code: deployed.code, reason: deployed.reason }
}

/** A policy refusal over a host a newer Omni runs gets its own code: an Update cannot pass it. */
export async function wslOmnidDeferralCode(
  slot: OmnidSlotOptions,
  deployed: { code: string; fullVersion: string },
  appVersion: string
): Promise<string> {
  if (deployed.code !== OMNID_ACTIVATION_POLICY_REFUSED_CODE) {
    return deployed.code
  }
  const record = await readOmnidActivationRecord(slot).catch(() => null)
  return record && refuseOmnidHostDowngrade(record, deployed.fullVersion, appVersion)
    ? OMNID_HOST_NEWER_DEFERRAL_CODE
    : deployed.code
}

/** The record only once the incumbent is back and no journal awaits recovery; else null. */
export async function readRestoredWslOmnidRecord(
  slot: OmnidSlotOptions,
  incumbent: string
): Promise<OmnidActivationRecord | null> {
  // Unreadable transaction state proves no restoration; preserve the rejection.
  if (await readOmnidActivationTransaction(slot).catch(() => true)) {
    return null
  }
  const record = await readOmnidActivationRecord(slot).catch(() => null)
  return record?.active === incumbent ? record : null
}
