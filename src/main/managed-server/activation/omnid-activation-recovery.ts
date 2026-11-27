// Reconcile interrupted transactions to the recorded slot and state; retain the fence whenever ownership remains unproven.
import type { ServeReadiness } from '../../server/serve-readiness'
import {
  planOmnidTransactionRecovery,
  type OmnidActivationTransaction
} from './omnid-activation-transaction'
import { readOmnidActivationTransaction } from './omnid-activation-transaction-store'
import {
  readOmnidActivationRecord,
  writeOmnidActivationRecord
} from './omnid-activation-record-store'
import {
  omnidActivationFenceExists,
  withStaleOmnidActivationRecoveryLock
} from './omnid-activation-lock'
import { RemoteInstallLockBusyError } from '../install/remote-install-lock'
import { ensureOmnidSlotServing, resolveOmnidSlotIdentity } from './omnid-recovery-slot'
import { reconcileOmnidDecommission } from '../lifecycle/omnid-decommission-recovery'
import {
  recoverOmnidIncumbent,
  type OmnidIncumbentRecoveryOptions
} from './omnid-incumbent-recovery'
import type { OmnidManagedRefusal } from '../../../shared/remote-runtime/omnid-lifecycle/omnid-managed-runtime'
import { resumeInterruptedOmnidCandidate } from './omnid-interrupted-candidate-resume'
import { errorMessage } from '../../../shared/errors/error-message'
import { isOmnidLaunchFailure } from './omnid-launch-failure'

export type OmnidActivationRecoveryResult =
  | { outcome: 'none' }
  | { outcome: 'pending'; code: string; reason: string }
  | {
      outcome: 'recovered'
      resolution: 'committed' | 'restored-incumbent'
      activeVersion: string | null
      readiness: ServeReadiness | null
    }
  /** A launch failure behind an unverifiable refusal still ended a run. */
  | (OmnidManagedRefusal & { launchFailure?: Error })

type OmnidActivationRecoveryOptions = OmnidIncumbentRecoveryOptions

export const OMNID_RECOVERY_UNVERIFIABLE_CODE = 'omnid_recovery_unverifiable'

/** Both pre-fence answers, read moments ago on this connect; they only skip the same two reads. */
export type OmnidActivationIdlePreRead = { transactionAbsent: boolean; fenceOpen: boolean }

export async function recoverInterruptedOmnidActivation(
  options: OmnidActivationRecoveryOptions,
  preRead?: OmnidActivationIdlePreRead
): Promise<OmnidActivationRecoveryResult> {
  if (preRead?.transactionAbsent && preRead.fenceOpen) {
    return { outcome: 'none' }
  }
  try {
    if (
      !(await readOmnidActivationTransaction(options)) &&
      !(await omnidActivationFenceExists(options))
    ) {
      return { outcome: 'none' }
    }
    return await withStaleOmnidActivationRecoveryLock(options, async (lock) => {
      const transaction = await readOmnidActivationTransaction(options)
      if (!transaction) {
        // Interrupted release can remove the journal before the fence; finishing release is enough.
        return { outcome: 'none' }
      }
      const result = await reconcileOmnidTransaction(options, transaction)
      if (result.outcome !== 'recovered') {
        lock.retain()
      }
      return result
    })
  } catch (error) {
    if (error instanceof RemoteInstallLockBusyError) {
      return {
        outcome: 'pending',
        code: 'omnid_recovery_transaction_still_fresh',
        reason:
          'The activation fence is held by a run that may still be working. Retry after the ' +
          'install lock recovery window.'
      }
    }
    return {
      outcome: 'refused',
      verdict: 'unverifiable',
      code: OMNID_RECOVERY_UNVERIFIABLE_CODE,
      reason:
        `The interrupted activation could not be reconciled safely: ${errorMessage(error)} ` +
        'The host remains fenced.',
      ...(isOmnidLaunchFailure(error) ? { launchFailure: error } : {})
    }
  }
}

/** Requires a held fence; unverifiable steps throw to preserve it. */
async function reconcileOmnidTransaction(
  options: OmnidActivationRecoveryOptions,
  transaction: OmnidActivationTransaction
): Promise<OmnidActivationRecoveryResult> {
  const plan = planOmnidTransactionRecovery(transaction, await readOmnidActivationRecord(options))
  if (plan.action === 'refuse') {
    return { outcome: 'refused', verdict: 'unverifiable', code: plan.code, reason: plan.reason }
  }
  if (
    plan.action === 'confirm-decommissioned' ||
    plan.action === 'resume-stop' ||
    plan.action === 'keep-serving'
  ) {
    return reconcileOmnidDecommission(options, plan)
  }
  if (plan.action === 'finish-commit') {
    await writeOmnidActivationRecord(options, plan.record)
  }
  if (plan.action === 'stabilize-committed' || plan.action === 'finish-commit') {
    const activeVersion = plan.action === 'finish-commit' ? plan.record.active : plan.activeVersion
    if (!activeVersion) {
      throw new Error('The committed activation record has no active version.')
    }
    const identity = await resolveOmnidSlotIdentity(options, activeVersion)
    return {
      outcome: 'recovered',
      resolution: 'committed',
      activeVersion,
      readiness: await ensureOmnidSlotServing(options, identity)
    }
  }
  let launchFailure: Error | undefined
  if (transaction.operation === 'activate' && plan.launchedVersion) {
    const readiness = await resumeInterruptedOmnidCandidate(options, transaction)
    if (readiness && 'outcome' in readiness) {
      return readiness
    }
    if (readiness && 'launchFailure' in readiness) {
      launchFailure = readiness.launchFailure
    } else if (readiness) {
      return {
        outcome: 'recovered',
        resolution: 'committed',
        activeVersion: transaction.candidateVersion,
        readiness
      }
    }
  }
  const recovery = await recoverOmnidIncumbent(options, {
    transactionStartedAt: transaction.startedAt,
    launchedVersion: plan.launchedVersion,
    incumbent: plan.activeVersion
      ? await resolveOmnidSlotIdentity(options, plan.activeVersion)
      : null,
    restoreState: plan.restoreState,
    launchedFromState: plan.launchedFromState
  })
  return recovery.outcome === 'refused'
    ? { ...recovery, ...(launchFailure ? { launchFailure } : {}) }
    : {
        outcome: 'recovered',
        resolution: 'restored-incumbent',
        activeVersion: plan.activeVersion,
        readiness: recovery.readiness
      }
}
