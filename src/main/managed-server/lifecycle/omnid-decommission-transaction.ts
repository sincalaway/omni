// Only process-exited may commit; dispatched phases nest under prepared for released readers.
import {
  serializeOmnidActivationRecord,
  withDeactivatedVersion,
  withDeactivatedVersionCommitted,
  type OmnidActivationRecord
} from '../activation/omnid-activation-record'
import { OMNID_ACTIVATION_TRANSACTION_SCHEMA_VERSION } from '../activation/omnid-activation-transaction-schema'
import type { OmnidManagedStopRequest } from '../../../shared/remote-runtime/omnid-lifecycle/omnid-stop-request'

export type OmnidDecommissionTransaction = {
  schemaVersion: typeof OMNID_ACTIVATION_TRANSACTION_SCHEMA_VERSION
  transactionId: string
  operation: 'decommission'
  phase: 'prepared' | 'stop-dispatched' | 'process-exited'
  startedAt: string
  updatedAt: string
  activeVersion: string
  recordBefore: OmnidActivationRecord
  recordAfter: OmnidActivationRecord
  request: OmnidManagedStopRequest | null
}

/** Released desktops drop this field. */
type OmnidDecommissionDispatch = {
  phase: 'stop-dispatched' | 'process-exited'
  request: OmnidManagedStopRequest
}

type OmnidDecommissionJournal = Omit<OmnidDecommissionTransaction, 'phase' | 'request'> & {
  phase: 'prepared'
  request: null
  dispatched?: OmnidDecommissionDispatch
}

export type OmnidDecommissionRecoveryPlan =
  | { action: 'confirm-decommissioned'; version: string; record: OmnidActivationRecord | null }
  /** Completion or cancellation must settle a possibly delivered request. */
  | { action: 'resume-stop'; request: OmnidManagedStopRequest; record: OmnidActivationRecord }
  | { action: 'keep-serving'; version: string }

export function createOmnidDecommissionTransaction(options: {
  transactionId: string
  recordBefore: OmnidActivationRecord & { active: string }
  now: Date
}): OmnidDecommissionTransaction {
  const timestamp = options.now.toISOString()
  return {
    schemaVersion: OMNID_ACTIVATION_TRANSACTION_SCHEMA_VERSION,
    transactionId: options.transactionId,
    operation: 'decommission',
    phase: 'prepared',
    startedAt: timestamp,
    updatedAt: timestamp,
    activeVersion: options.recordBefore.active,
    recordBefore: options.recordBefore,
    recordAfter: withDeactivatedVersion(options.recordBefore),
    request: null
  }
}

export function withOmnidDecommissionStopDispatched(
  transaction: OmnidDecommissionTransaction,
  request: OmnidManagedStopRequest,
  now: Date
): OmnidDecommissionTransaction {
  return { ...transaction, phase: 'stop-dispatched', updatedAt: now.toISOString(), request }
}

export function withOmnidDecommissionProcessExited(
  transaction: OmnidDecommissionTransaction,
  now: Date
): OmnidDecommissionTransaction {
  return { ...transaction, phase: 'process-exited', updatedAt: now.toISOString() }
}

/** Keep top-level prepared so released readers relaunch the recorded build instead of downgrading.
 * Their parser drops dispatched; their completed-stop path loses activeAppVersion protection. */
export function omnidDecommissionJournal(
  transaction: OmnidDecommissionTransaction
): OmnidDecommissionJournal {
  const { phase, request, ...rest } = transaction
  return phase === 'prepared' || !request
    ? { ...rest, phase: 'prepared', request: null }
    : { ...rest, phase: 'prepared', request: null, dispatched: { phase, request } }
}

export function omnidDecommissionTransactionDefect(
  transaction: OmnidDecommissionTransaction
): string | null {
  if (transaction.recordBefore.active !== transaction.activeVersion) {
    return 'decommission version does not match recordBefore'
  }
  if (
    serializeOmnidActivationRecord(transaction.recordAfter) !==
    serializeOmnidActivationRecord(withDeactivatedVersion(transaction.recordBefore))
  ) {
    return 'recordAfter is not the deactivated recordBefore'
  }
  if (transaction.request && transaction.request.version !== transaction.activeVersion) {
    return 'stop request names another version'
  }
  return null
}

export function planOmnidDecommissionRecovery(
  transaction: OmnidDecommissionTransaction,
  committed: boolean
): OmnidDecommissionRecoveryPlan {
  if (committed) {
    return { action: 'confirm-decommissioned', version: transaction.activeVersion, record: null }
  }
  if (transaction.phase === 'process-exited') {
    return {
      action: 'confirm-decommissioned',
      version: transaction.activeVersion,
      record: committedOmnidDecommissionRecord(transaction)
    }
  }
  if (transaction.phase === 'stop-dispatched' && transaction.request) {
    return {
      action: 'resume-stop',
      request: transaction.request,
      record: committedOmnidDecommissionRecord(transaction)
    }
  }
  return { action: 'keep-serving', version: transaction.activeVersion }
}

/** Preserve advisory fields alongside the journaled recordAfter. */
export function committedOmnidDecommissionRecord(
  transaction: OmnidDecommissionTransaction
): OmnidActivationRecord {
  return withDeactivatedVersionCommitted(transaction.recordBefore)
}
