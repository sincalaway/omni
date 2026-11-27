// Offer "Move anyway" only when a consent-free preview shows it clears the blockers.
import type { StoreRuntimeState } from '../../../loading-store/store-runtime-state'
import { collectOmnidMigrationUntransferredDependencyCensus } from '../sessions/omnid-source-dependency-census'
import { collectOmnidMigrationSourceDormantState } from '../dormancy/omnid-source-dormant-state'
import type { OmnidMigrationDeltaView } from './omnid-source-delta-view'

export function createOmnidMigrationLeaveBehindView(
  runtime: Pick<StoreRuntimeState, 'state' | 'terminalScrollbackSnapshotStorage'>,
  targetId: string
): OmnidMigrationDeltaView {
  // Read-only collectors make a shallow copy sufficient.
  const state = {
    ...runtime.state,
    sshTargets: runtime.state.sshTargets.map((target) =>
      target.id === targetId
        ? { ...target, managedServerLeaveBehind: { confirmedAt: new Date(0).toISOString() } }
        : target
    )
  }
  const storage = runtime.terminalScrollbackSnapshotStorage
  return {
    getRepos: () => state.repos,
    getFolderWorkspaces: () => state.folderWorkspaces,
    getProjectGroups: () => state.projectGroups,
    collectOmnidMigrationSourceDormantState: (source, catalog, destinationEnvironmentId) =>
      collectOmnidMigrationSourceDormantState(
        state,
        source,
        catalog,
        storage,
        destinationEnvironmentId
      ).payload,
    inspectOmnidMigrationUntransferredDependencies: (manifest) =>
      collectOmnidMigrationUntransferredDependencyCensus(state, manifest, storage)
  }
}
