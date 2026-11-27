// Export only additions from older builds by subtracting prior migrations from a profile copy.
import type {
  OmnidMigrationCatalogPayload,
  OmnidMigrationDormantStatePayload,
  OmnidMigrationManifest,
  OmnidMigrationManifestSource
} from '../../../../../shared/omnid-migration/omnid-migration-manifest'
import type { FolderWorkspace } from '../../../../../shared/folder-workspaces/folder-workspace-types'
import type { ProjectGroup } from '../../../../../shared/project/groups/project-group-types'
import type { Repo } from '../../../../../shared/repository/repo-types'
import type { StoreRuntimeState } from '../../../loading-store/store-runtime-state'
import { subtractOmnidSourceCatalogState } from './omnid-source-catalog-subtraction'
import {
  collectOmnidMigrationUntransferredDependencyCensus,
  type OmnidMigrationSourceDependencyCensus
} from '../sessions/omnid-source-dependency-census'
import { subtractOmnidMigrationSourceDormantState } from '../dormancy/omnid-source-dormant-subtraction'
import { collectOmnidMigrationSourceDormantState } from '../dormancy/omnid-source-dormant-state'
import { subtractOmnidMigrationScopeWorkspaceSession } from '../sessions/omnid-source-workspace-session-subtraction'

export type OmnidMigrationDeltaView = {
  getRepos: () => Repo[]
  getFolderWorkspaces: () => FolderWorkspace[]
  getProjectGroups: () => ProjectGroup[]
  collectOmnidMigrationSourceDormantState: (
    source: OmnidMigrationManifestSource,
    catalog: OmnidMigrationCatalogPayload,
    destinationEnvironmentId?: string
  ) => OmnidMigrationDormantStatePayload
  inspectOmnidMigrationUntransferredDependencies: (
    manifest: OmnidMigrationManifest
  ) => OmnidMigrationSourceDependencyCensus
}

/** moved includes today's edits to previously migrated rows. */
export function createOmnidMigrationDeltaView(
  runtime: Pick<StoreRuntimeState, 'state' | 'terminalScrollbackSnapshotStorage'>,
  moved: OmnidMigrationManifest
): OmnidMigrationDeltaView {
  const state = structuredClone(runtime.state)
  subtractOmnidSourceCatalogState(state, moved)
  subtractOmnidMigrationSourceDormantState(state, moved)
  // The server owns the moved projects' tabs now, even ones the older build left unmovable.
  subtractOmnidMigrationScopeWorkspaceSession(state, moved)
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
