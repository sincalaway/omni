import type { OmnidManagedRuntimeStatus } from '../../../shared/remote-runtime/omnid-lifecycle/omnid-managed-runtime'
import { runTargetLifecycle } from '../../ipc/ssh/ssh-target-lifecycle-queue'
import type { OmnidActivationTransaction } from '../activation/omnid-activation-transaction'
import { readOmnidActivationTransaction } from '../activation/omnid-activation-transaction-store'
import {
  requireManagedOmnidEnvironment,
  resolveLinkedOmnidContext
} from './omnid-managed-runtime-context'
import { currentManagedOmnidUpdateDeferral } from './omnid-managed-update-deferrals'
import { findIncompleteManagedOmnidMigration } from './omnid-managed-migration-status'
import { collectManagedTerminalCensus } from './omnid-terminal-census-client'
import { getAppEnvironment } from '../../../shared/app-lifecycle/app-environment'
import { bundledManagedOmnidVersion } from './omnid-managed-auto-update'
import { availableManagedOmnidUpdate } from './omnid-managed-update-decision'

/** Read host records without repairing them. */
export async function getManagedOmnidRuntimeStatus(
  userDataPath: string,
  selector: string,
  signal?: AbortSignal
): Promise<OmnidManagedRuntimeStatus> {
  const { environment, deployment } = await requireManagedOmnidEnvironment(userDataPath, selector)
  const { status, record, serverTarget } = await runTargetLifecycle(
    deployment.sshTargetId,
    async () => {
      const context = await resolveLinkedOmnidContext(environment, deployment, signal)
      const record = context.activationRecord
      const transaction = await readOmnidActivationTransaction({
        conn: context.connection,
        host: context.host,
        remoteHome: context.remoteHome,
        signal
      })
      const status: OmnidManagedRuntimeStatus = {
        environmentId: environment.id,
        sshTargetId: context.target.id,
        activeVersion: record.active,
        activeAppVersion: record.active ? (record.activeAppVersion ?? null) : null,
        previousVersion: record.previous,
        activatedAt: record.activatedAt,
        rollbackAvailable: Boolean(record.previous && record.snapshot),
        recovery: transaction ? managedRecoveryStatus(transaction) : null,
        terminals: await collectManagedTerminalCensus(userDataPath, environment, record),
        migration: migrationStatus(userDataPath, environment.id),
        deferredUpdate: currentManagedOmnidUpdateDeferral(environment.id, record)
      }
      return { status, record, serverTarget: context.serverTarget }
    }
  )
  // Outside the host queue: hashing the local template must not hold up host actions.
  // A local template fault hides only the offer, never the host's status.
  const candidateVersion = await bundledManagedOmnidVersion(serverTarget).catch(() => null)
  return {
    ...status,
    availableUpdate: availableManagedOmnidUpdate({
      record,
      candidateVersion,
      appVersion: getAppEnvironment().getVersion(),
      deferredCandidateVersion: status.deferredUpdate?.candidateVersion ?? null
    })
  }
}

function managedRecoveryStatus(
  transaction: OmnidActivationTransaction
): NonNullable<OmnidManagedRuntimeStatus['recovery']> {
  switch (transaction.operation) {
    case 'activate':
      return {
        operation: transaction.operation,
        phase: transaction.phase,
        version: transaction.candidateVersion,
        startedAt: transaction.startedAt
      }
    case 'rollback':
      return {
        operation: transaction.operation,
        phase: transaction.phase,
        version: transaction.targetVersion,
        startedAt: transaction.startedAt
      }
    case 'decommission':
      return {
        operation: transaction.operation,
        phase: transaction.phase,
        version: transaction.activeVersion,
        startedAt: transaction.startedAt
      }
  }
}

function migrationStatus(
  userDataPath: string,
  environmentId: string
): OmnidManagedRuntimeStatus['migration'] {
  const migration = findIncompleteManagedOmnidMigration(userDataPath, environmentId)
  return migration
    ? { migrationId: migration.migrationId, phase: migration.phase, startedAt: migration.startedAt }
    : null
}
