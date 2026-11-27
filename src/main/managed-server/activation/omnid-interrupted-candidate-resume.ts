/** Resume through the original readiness gate before undoing: the candidate may already serve changed state, and stopping it could require operator consent before anything can serve again. */
import type { ServeReadiness } from '../../server/serve-readiness'
import { withActivatedVersion } from './omnid-activation-record'
import { writeOmnidActivationRecord } from './omnid-activation-record-store'
import type { OmnidActivateTransaction } from './omnid-activation-transaction'
import { writeOmnidActivationTransaction } from './omnid-activation-transaction-store'
import { withOmnidActivationCandidateReady } from './omnid-activation-transaction-transitions'
import { OmnidActiveReadinessError } from './omnid-active-readiness'
import { omnidLivenessProvenExited } from '../install/omnid-remote-launch'
import {
  OMNID_RECOVERY_CHANGED_STATE_CODE,
  type OmnidManagedRefusal
} from '../../../shared/remote-runtime/omnid-lifecycle/omnid-managed-runtime'
import {
  ensureOmnidSlotServing,
  omnidSlotDir,
  resolveOmnidSlotIdentity,
  slotLiveness
} from './omnid-recovery-slot'
import type { OmnidIncumbentRecoveryOptions } from './omnid-incumbent-recovery'
import { isOmnidLaunchFailure } from './omnid-launch-failure'

/** Under the held fence, return null (or the candidate's launch failure) for undo; a refusal leaves the host untouched for an operator. */
export async function resumeInterruptedOmnidCandidate(
  options: OmnidIncumbentRecoveryOptions,
  transaction: OmnidActivateTransaction
): Promise<ServeReadiness | OmnidManagedRefusal | { launchFailure: Error } | null> {
  const snapshotState = transaction.snapshot.state
  const incumbent = transaction.recordBefore.active
  if (
    transaction.phase !== 'snapshot-captured' ||
    snapshotState === 'pending' ||
    // A serving incumbent holds the port and instance lock; undo keeps it.
    (incumbent !== null &&
      !omnidLivenessProvenExited(await slotLiveness(options, omnidSlotDir(options, incumbent))))
  ) {
    return null
  }
  const candidate = await resolveOmnidSlotIdentity(options, transaction.candidateVersion)
  const candidateLiveness = await slotLiveness(options, candidate.remoteDir)
  // Old journals lack candidate app version, so commit would drop downgrade protection; undo a possibly serving candidate only with consent.
  if (transaction.candidateAppVersion === undefined) {
    if (omnidLivenessProvenExited(candidateLiveness) || options.acceptChangedState) {
      return null
    }
    if (candidateLiveness === 'UNKNOWN') {
      throw new Error(`Could not tell whether omnid ${transaction.candidateVersion} is running.`)
    }
    return {
      outcome: 'refused',
      verdict: 'live',
      code: OMNID_RECOVERY_CHANGED_STATE_CODE,
      reason:
        `An older Omni left version ${transaction.candidateVersion} running without finishing ` +
        'its update, and did not record which app started it, so it was neither committed nor ' +
        'stopped. Recover to stop it, restore the prelaunch snapshot and restart the previous ' +
        'build; what it changed is discarded.'
    }
  }
  // Undo must rule out an unprovable candidate before starting another slot.
  if (candidateLiveness === 'UNKNOWN') {
    return null
  }
  let readiness: ServeReadiness
  try {
    readiness = await ensureOmnidSlotServing(options, candidate)
  } catch (error) {
    // Only candidate evidence permits undo; unanswered hosts retain the fence.
    if (error instanceof OmnidActiveReadinessError && error.verdict !== 'unverifiable') {
      // Undo still follows; the failed candidate launch is a failed run all the same.
      return isOmnidLaunchFailure(error) ? { launchFailure: error } : null
    }
    throw error
  }
  const now = new Date()
  const recordAfter = withActivatedVersion(
    transaction.recordBefore,
    transaction.candidateVersion,
    snapshotState === 'captured'
      ? {
          dirName: transaction.snapshot.dirName,
          takenBeforeVersion: transaction.candidateVersion,
          readableByVersion: incumbent,
          takenAt: transaction.startedAt
        }
      : null,
    now,
    transaction.candidateAppVersion ?? undefined
  )
  await writeOmnidActivationTransaction(
    options,
    withOmnidActivationCandidateReady(transaction, recordAfter, now)
  )
  await writeOmnidActivationRecord(options, recordAfter)
  return readiness
}
