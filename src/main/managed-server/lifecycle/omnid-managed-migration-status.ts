import {
  isRetainedOmnidMigrationSourceCutover,
  type OmnidMigrationSourceCutover
} from '../../../shared/omnid-migration/omnid-migration-source-cutover'
import {
  getOmnidSshDeployment,
  type KnownRuntimeEnvironment
} from '../../../shared/remote-runtime/host-catalog/runtime-environments'
import { listOmnidMigrationSourceCutovers } from '../../persistence/migrating-omnid-catalog/cutover-journals/omnid-migration-cutover-journal'

type OmnidManagedPendingMigration = {
  migrationId: string
  environmentId: string
  name: string
  sshTargetId: string
  phase: OmnidMigrationSourceCutover['phase']
  startedAt: string
}

/** Unreadable journals must not look like absent migrations. */
export function listPendingManagedOmnidMigrations(
  userDataPath: string
): OmnidManagedPendingMigration[] {
  return (
    listOmnidMigrationSourceCutovers(userDataPath)
      // Committed/retained journals preserve downgrade recovery, not pending migration work.
      .filter(
        (cutover) =>
          cutover.phase !== 'source-retired' && !isRetainedOmnidMigrationSourceCutover(cutover)
      )
      .map((cutover) => ({
        migrationId: cutover.migrationId,
        environmentId: cutover.destinationEnvironmentId,
        name: cutover.destinationName,
        sshTargetId: cutover.sshTargetId,
        phase: cutover.phase,
        startedAt: cutover.startedAt
      }))
  )
}

export function findIncompleteManagedOmnidMigration(
  userDataPath: string,
  environmentId: string
): OmnidManagedPendingMigration | null {
  return (
    listPendingManagedOmnidMigrations(userDataPath).find(
      (migration) => migration.environmentId === environmentId
    ) ?? null
  )
}

export function environmentMatchesManagedOmnidCutover(
  environment: KnownRuntimeEnvironment,
  cutover: OmnidMigrationSourceCutover
): boolean {
  const deployment = getOmnidSshDeployment(environment)
  return (
    environment.id === cutover.destinationEnvironmentId &&
    environment.name === cutover.destinationName &&
    deployment?.sshTargetId === cutover.sshTargetId &&
    deployment.sshTargetGeneration === cutover.sshTargetGeneration
  )
}
