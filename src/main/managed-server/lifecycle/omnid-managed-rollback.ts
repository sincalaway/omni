import {
  redactRuntimeEnvironment,
  type KnownRuntimeEnvironment
} from '../../../shared/remote-runtime/host-catalog/runtime-environments'

import type { OmnidManagedRollbackResult } from '../../../shared/remote-runtime/omnid-lifecycle/omnid-managed-runtime'
import { probeActiveOmnidReadiness } from '../activation/omnid-active-readiness'
import { CURRENT_OMNID_DAEMON_PROTOCOL } from '../activation/omnid-daemon-protocol-crossing'
import {
  managedOmnidInstallDir,
  managedOmnidSlot,
  resolveLinkedOmnidContext
} from './omnid-managed-runtime-context'

import { readRemoteOmnidBuildHash } from '../install/omnid-remote-build-hash'
import { rollbackOmnid } from '../install/omnid-remote-rollback'
import { collectManagedTerminalCensus } from './omnid-terminal-census-client'
import { updateTerminalCounts } from '../activation/omnid-fenced-stop'
import { findIncompleteManagedOmnidMigration } from './omnid-managed-migration-status'
import { latestOmnidMigrationInto } from '../../persistence/migrating-omnid-catalog/cutover-journals/omnid-migration-rollback-mark'
import { refreshMaintainedOmnidPairing } from './omnid-maintenance-pairing-refresh'

import {
  type LifecycleArgs,
  withManagedOmnidLifecycle,
  followLaunchedServerPort
} from './omnid-managed-lifecycle'

export async function rollbackManagedOmnidEnvironment(
  userDataPath: string,
  args: LifecycleArgs
): Promise<OmnidManagedRollbackResult> {
  return await withManagedOmnidLifecycle(
    userDataPath,
    args.selector,
    async ({ environment, deployment }) => {
      const context = await resolveLinkedOmnidContext(environment, deployment, args.signal)
      const record = context.activationRecord
      const target = record.previous
      if (!target) {
        return {
          outcome: 'refused',
          code: 'omnid_rollback_no_target',
          reason: 'This server has no previous version to roll back to.'
        }
      }
      const crossing = migrationRollbackRefusal(userDataPath, environment, record.activatedAt)
      if (crossing) {
        return crossing
      }
      const slot = managedOmnidSlot(context, deployment.remotePort, args.signal)
      const targetDir = managedOmnidInstallDir(context, target)
      const targetBuildHash = await readRemoteOmnidBuildHash(slot, targetDir)
      const { countFirst, ...recount } = updateTerminalCounts((options) =>
        collectManagedTerminalCensus(userDataPath, environment, record, undefined, options)
      )
      // Recount under lock before rollback stop; this initial census closes no admission.
      const census = await countFirst()
      // Require idle because this client cannot prove the older build's daemon protocol attaches to live terminals.
      if (census.liveSessions !== 0) {
        return {
          outcome: 'refused',
          code:
            census.liveSessions === null
              ? 'omnid_rollback_census_unavailable'
              : 'omnid_rollback_terminals_running',
          reason:
            census.liveSessions === null
              ? 'The server did not answer how many terminals it runs. Retry when it answers.'
              : 'Close the terminals running on this server before rolling it back.'
        }
      }
      const result = await rollbackOmnid({
        ...slot,
        record,
        census,
        ...recount,
        targetBuildHash,
        targetDaemonProtocol: CURRENT_OMNID_DAEMON_PROTOCOL
      })
      if (result.outcome !== 'rolled-back') {
        return result
      }
      const readiness = await probeActiveOmnidReadiness(
        { ...slot, remoteInstallDir: targetDir },
        { buildHash: targetBuildHash, fullVersion: result.target }
      )
      const updated = await refreshMaintainedOmnidPairing(userDataPath, environment.id, readiness)
      await followLaunchedServerPort(userDataPath, environment.id)
      return {
        outcome: 'rolled-back',
        environment: redactRuntimeEnvironment(updated),
        activeVersion: result.target,
        discarded: result.discarded
      }
    }
  )
}

/** A post-activation migration is absent from the rollback snapshot; restoring it would discard imported state. */
function migrationRollbackRefusal(
  userDataPath: string,
  environment: KnownRuntimeEnvironment,
  activatedAt: string | null
): OmnidManagedRollbackResult | null {
  if (findIncompleteManagedOmnidMigration(userDataPath, environment.id)) {
    return {
      outcome: 'refused',
      code: 'omnid_rollback_migration_in_progress',
      reason: 'A migration into this server is still running. Finish it before rolling back.'
    }
  }
  const migratedAt = latestOmnidMigrationInto(userDataPath, environment)
  if (migratedAt && (activatedAt === null || Date.parse(activatedAt) < Date.parse(migratedAt))) {
    return {
      outcome: 'refused',
      code: 'omnid_rollback_crosses_migration',
      reason:
        "The previous version's state predates the projects migrated onto this server; " +
        'rolling back would lose them. Deploy forward instead.'
    }
  }
  return null
}
