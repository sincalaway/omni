/** Registered destinations must abort/prove empty, then unregister before fence release so later starts cannot reclaim the host. Never-registered destinations held nothing. */
import { removeManagedOmnidEnvironment } from '../../../../shared/remote-runtime/host-store/runtime-environment-managed-omnid-store'
import { listEnvironments } from '../../../../shared/remote-runtime/host-store/runtime-environment-store'
import type { KnownRuntimeEnvironment } from '../../../../shared/remote-runtime/host-catalog/runtime-environments'
import { closeOmnidManagedTunnel } from '../../lifecycle/omnid-managed-tunnel'
import {
  abortOmnidMigrationCutover,
  type OmnidMigrationAbortResult,
  type OmnidMigrationCutoverContext,
  type OmnidMigrationDestinationCatalog
} from './omnid-migration-cutover-coordinator'
import { findOmnidMigrationSourceCutoverForTarget } from '../../../persistence/migrating-omnid-catalog/cutover-journals/omnid-migration-cutover-journal'
import {
  releaseOmnidMigrationFence,
  releaseUndeployedMigrationFence
} from '../../../ssh/migration-source/omnid-migration-source-fence'

export async function abandonOmnidConversion(args: {
  userDataPath: string
  store: OmnidMigrationCutoverContext['store']
  claims: OmnidMigrationCutoverContext['claims']
  targetId: string
  destinationFor: (environment: KnownRuntimeEnvironment) => OmnidMigrationDestinationCatalog
}): Promise<OmnidMigrationAbortResult | 'none'> {
  const cutover = findOmnidMigrationSourceCutoverForTarget(args.userDataPath, args.targetId)
  // Committed delta chains resolve only through the delta flow.
  if (!cutover || cutover.supersedesMigrationId) {
    return 'none'
  }
  const isRegistered = async (id: string): Promise<boolean> =>
    (await listEnvironments(args.userDataPath)).some((entry) => entry.id === id)
  const environment = (await listEnvironments(args.userDataPath)).find(
    (entry) => entry.id === cutover.destinationEnvironmentId
  )
  if (!environment) {
    await releaseUndeployedMigrationFence({ ...args, isDestinationRegistered: isRegistered })
    return 'none'
  }
  const context = { ...args, destination: args.destinationFor(environment) }
  return abortOmnidMigrationCutover(context, cutover.migrationId, async (aborted) => {
    await closeOmnidManagedTunnel(environment.id).catch(() => undefined)
    await removeManagedOmnidEnvironment(args.userDataPath, environment.id)
    await releaseOmnidMigrationFence(context, aborted)
  })
}
