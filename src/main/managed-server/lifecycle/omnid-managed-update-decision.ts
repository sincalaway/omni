import {
  compareAppVersions,
  isValidAppVersion
} from '../../../shared/app-lifecycle/identity/app-version'
import type { OmnidManagedPastLiveTerminals } from '../../../shared/remote-runtime/omnid-lifecycle/omnid-managed-runtime'
import type { OmnidActivationRecord } from '../activation/omnid-activation-record'
import type { OmnidUpdateForce } from '../activation/omnid-update-plan'
import {
  refuseOmnidHostDowngrade,
  type OmnidHostVersionRefusal
} from '../activation/omnid-host-version-admission'

export type ManagedOmnidAutoUpdateSkip =
  | 'current'
  | 'no-template'
  | 'rolled-back'
  | 'failed-before'
  | 'migrating'
  | OmnidHostVersionRefusal

/** Connect honors all skips; Update retries local failures/rollbacks; Force also lifts version skips. */
export type OmnidUpdateIntent = 'connect' | 'update' | 'force'

export type ManagedOmnidAutoUpdatePlan =
  | { action: 'update' }
  | { action: 'skip'; reason: ManagedOmnidAutoUpdateSkip }

export function planManagedOmnidAutoUpdate(input: {
  record: OmnidActivationRecord
  candidateVersion: string | null
  appVersion: string
  failedBefore: boolean
}): ManagedOmnidAutoUpdatePlan {
  const { record, candidateVersion } = input
  if (!candidateVersion) {
    return { action: 'skip', reason: 'no-template' }
  }
  if (record.active === candidateVersion) {
    return { action: 'skip', reason: 'current' }
  }
  if (record.rolledBackFrom === candidateVersion) {
    return { action: 'skip', reason: 'rolled-back' }
  }
  const refusal = refuseOmnidHostDowngrade(record, candidateVersion, input.appVersion)
  if (refusal) {
    return { action: 'skip', reason: refusal }
  }
  // A stopped host has no serving fallback; retry even after a prior failed attempt.
  if (record.active === null && record.previous !== null) {
    return { action: 'update' }
  }
  return input.failedBefore ? { action: 'skip', reason: 'failed-before' } : { action: 'update' }
}

export function planOmnidUpdateForIntent(
  intent: OmnidUpdateIntent,
  input: Parameters<typeof planManagedOmnidAutoUpdate>[0]
): ManagedOmnidAutoUpdatePlan {
  if (intent === 'force') {
    return { action: 'update' }
  }
  if (intent === 'connect') {
    return planManagedOmnidAutoUpdate(input)
  }
  const { rolledBackFrom: _retried, ...record } = input.record
  return planManagedOmnidAutoUpdate({ ...input, record, failedBefore: false })
}

/** Full force over an uncounted census ends terminals omnid runs itself, so it needs a confirmation, never a bare force. */
export function managedOmnidUpdateForce(input: {
  force?: boolean
  pastLiveTerminals?: OmnidManagedPastLiveTerminals
  /** The caller confirmed terminals omnid runs itself end, as CLI `--force --yes` does. */
  endInProcessTerminals?: boolean
}): OmnidUpdateForce | undefined {
  if (input.pastLiveTerminals) {
    return input.pastLiveTerminals.uncounted ? true : 'live-terminals'
  }
  if (!input.force) {
    return input.force
  }
  return input.endInProcessTerminals === true ? true : 'live-terminals'
}

export function admitOmnidRecordForIntent(
  intent: OmnidUpdateIntent,
  appVersion: string
): (record: OmnidActivationRecord, candidateVersion: string) => string | null {
  return (record, candidateVersion) =>
    omnidUpdateSkipRefusal(
      planOmnidUpdateForIntent(intent, {
        record,
        candidateVersion,
        appVersion,
        failedBefore: false
      }),
      record,
      candidateVersion,
      appVersion
    )
}

export function omnidUpdateSkipRefusal(
  plan: ManagedOmnidAutoUpdatePlan,
  record: OmnidActivationRecord,
  candidateVersion: string,
  appVersion: string
): string | null {
  if (plan.action !== 'skip' || plan.reason === 'current') {
    return null
  }
  return plan.reason === 'rolled-back'
    ? `This host's server rolled back from ${candidateVersion}, so a connect does not activate ` +
        'it again; choose Update or Force to retry it.'
    : `Omni ${record.activeAppVersion} last ran this host's server, newer than this ` +
        `Omni (${appVersion}). Update Omni to start it.`
}

/** Content hashes cannot order updates: compare Omni versions, or for legacy hosts offer only this desktop's previously deferred build. */
export function availableManagedOmnidUpdate(input: {
  record: OmnidActivationRecord
  candidateVersion: string | null
  appVersion: string
  /** The build this desktop's last Update or connect deferred on this host. */
  deferredCandidateVersion: string | null
}): string | null {
  const { record, candidateVersion, appVersion } = input
  const hostAppVersion = record.activeAppVersion
  if (!candidateVersion || record.active === null || !isValidAppVersion(appVersion)) {
    return null
  }
  const ordered = hostAppVersion
    ? isValidAppVersion(hostAppVersion) && compareAppVersions(appVersion, hostAppVersion) >= 0
    : input.deferredCandidateVersion === candidateVersion
  if (!ordered) {
    return null
  }
  // Connect rules: a build the user rolled back from is not advertised again.
  const plan = planManagedOmnidAutoUpdate({
    record,
    candidateVersion,
    appVersion,
    failedBefore: false
  })
  return plan.action === 'update' ? candidateVersion : null
}

/** Update anyway was confirmed over one incumbent build; a build activated since then voids it. */
export function admitConfirmedIncumbent(
  admit: (record: OmnidActivationRecord, candidateVersion: string) => string | null,
  incumbentVersion: string | null
): (record: OmnidActivationRecord, candidateVersion: string) => string | null {
  return (record, candidateVersion) =>
    record.active !== incumbentVersion
      ? "This host's server changed since the update was confirmed. Review it and update again."
      : admit(record, candidateVersion)
}
