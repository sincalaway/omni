import type { OmnidActivationRecord } from './omnid-activation-record'
import { OMNID_ACTIVATION_TRANSACTION_SCHEMA_VERSION } from './omnid-activation-transaction-schema'
import type {
  OmnidActivateTransaction,
  OmnidRollbackTransaction
} from './omnid-activation-transaction'

export function createOmnidActivationTransaction(options: {
  transactionId: string
  candidateVersion: string
  appVersion?: string
  recordBefore: OmnidActivationRecord
  snapshotDirName: string
  now: Date
}): OmnidActivateTransaction {
  const timestamp = options.now.toISOString()
  return {
    schemaVersion: OMNID_ACTIVATION_TRANSACTION_SCHEMA_VERSION,
    transactionId: options.transactionId,
    operation: 'activate',
    phase: 'prepared',
    startedAt: timestamp,
    updatedAt: timestamp,
    candidateVersion: options.candidateVersion,
    candidateAppVersion: options.appVersion ?? null,
    recordBefore: options.recordBefore,
    recordAfter: null,
    snapshot: { dirName: options.snapshotDirName, state: 'pending' }
  }
}

export function withOmnidActivationIncumbentStopped(
  transaction: OmnidActivateTransaction,
  now: Date
): OmnidActivateTransaction {
  return {
    ...transaction,
    phase: 'incumbent-stopped',
    updatedAt: now.toISOString()
  }
}

export function withOmnidActivationSnapshot(
  transaction: OmnidActivateTransaction,
  state: 'captured' | 'empty',
  now: Date
): OmnidActivateTransaction {
  return {
    ...transaction,
    phase: 'snapshot-captured',
    updatedAt: now.toISOString(),
    snapshot: { dirName: transaction.snapshot.dirName, state }
  }
}

export function withOmnidActivationCandidateReady(
  transaction: OmnidActivateTransaction,
  recordAfter: OmnidActivationRecord,
  now: Date
): OmnidActivateTransaction {
  return {
    ...transaction,
    phase: 'candidate-ready',
    updatedAt: now.toISOString(),
    recordAfter
  }
}

export function createOmnidRollbackTransaction(options: {
  transactionId: string
  incumbentVersion: string
  targetVersion: string
  recordBefore: OmnidActivationRecord
  recordAfter: OmnidActivationRecord
  rescueDirName: string
  now: Date
}): OmnidRollbackTransaction {
  const timestamp = options.now.toISOString()
  return {
    schemaVersion: OMNID_ACTIVATION_TRANSACTION_SCHEMA_VERSION,
    transactionId: options.transactionId,
    operation: 'rollback',
    phase: 'prepared',
    startedAt: timestamp,
    updatedAt: timestamp,
    incumbentVersion: options.incumbentVersion,
    targetVersion: options.targetVersion,
    recordBefore: options.recordBefore,
    recordAfter: options.recordAfter,
    rescue: { dirName: options.rescueDirName, state: 'pending' }
  }
}

export function withOmnidRollbackPhase(
  transaction: OmnidRollbackTransaction,
  phase: 'incumbent-stopped' | 'rollback-state-restored' | 'target-ready',
  now: Date
): OmnidRollbackTransaction {
  return { ...transaction, phase, updatedAt: now.toISOString() }
}

export function withOmnidRollbackRescue(
  transaction: OmnidRollbackTransaction,
  state: 'captured' | 'empty',
  now: Date
): OmnidRollbackTransaction {
  return {
    ...transaction,
    phase: 'rescue-captured',
    updatedAt: now.toISOString(),
    rescue: { dirName: transaction.rescue.dirName, state }
  }
}
