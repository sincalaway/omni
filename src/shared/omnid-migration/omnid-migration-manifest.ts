import type { FolderWorkspace } from '../folder-workspaces/folder-workspace-types'
import type { Automation } from '../automations/automation-definition'
import type { AutomationRun } from '../automations/history/automation-run'
import type { OmnidMigrationManifestVersion } from './omnid-migration-manifest-validation'
import type { ProjectGroup } from '../project/groups/project-group-types'
import type { Repo } from '../repository/repo-types'
import type { SparsePreset } from '../worktree/create-types'
import type { WorkspaceLineage, WorktreeLineage } from '../worktree/lineage-types'
import type { WorktreeMeta } from '../worktree/meta-types'
import type { RetiredNameRegistry } from '../worktree/naming/retired-name-registry'
import type { WorkspaceSessionState } from '../workspace-session/workspace-session-state-types'
import type { OmnidMigrationClientStatePayload } from './omnid-migration-client-state'
import type {
  OmnidMigrationSnapshotUploadState,
  OmnidMigrationTerminalScrollbackSnapshot
} from './omnid-migration-scrollback'
import type { OmnidMigrationBlobUploadState } from './omnid-migration-blob-transfer'

import { isRecord } from './omnid-migration-manifest-fields'

/** The relay-era SSH source: on the wire it never carries `kind` (see omnid-migration-source-kind). */
export type OmnidMigrationSshManifestSource = {
  sshTargetId: string
  sshTargetGeneration: number | null
  targetLabel: string
}

/** Explicit desktop WSL project scope prevents destination path inference; generation orders delta moves. */
export type OmnidMigrationLocalWslManifestSource = {
  kind: 'local-wsl'
  distro: string
  /** The distro's registry id, when known: a re-registered distro of the same name is another one. */
  distroGuid?: string
  scopeRepoIds: string[]
  scopeFolderWorkspaceIds: string[]
  generation: number
}

export type OmnidMigrationManifestSource =
  | OmnidMigrationSshManifestSource
  | OmnidMigrationLocalWslManifestSource

export type OmnidMigrationCatalogPayload = {
  repositories: Repo[]
  projectGroups: ProjectGroup[]
  folderWorkspaces: FolderWorkspace[]
  dormantState?: OmnidMigrationDormantStatePayload
}

export type OmnidMigrationDormantWorktreeMeta = {
  sourceKey: string
  worktreeId: string
  meta: WorktreeMeta
}

export type OmnidMigrationDormantWorktreeLineage = {
  sourceKey: string
  worktreeId: string
  lineage: WorktreeLineage
}

export type OmnidMigrationDormantWorkspaceLineage = {
  sourceKey: string
  childWorkspaceKey: string
  lineage: WorkspaceLineage
}

export type OmnidMigrationDormantRetiredNames = {
  repoId: string
  registry: RetiredNameRegistry
}

export type OmnidMigrationDormantRetirementNamespace = {
  sourceNamespaceKeys: string[]
  namespaceKey: string
  registry: RetiredNameRegistry
}

export type OmnidMigrationAutomationRunHistoryRef = {
  sha256: string
  byteLength: number
}

export type OmnidMigrationDormantStatePayload = {
  version: 1
  worktreeMeta: OmnidMigrationDormantWorktreeMeta[]
  worktreeLineage: OmnidMigrationDormantWorktreeLineage[]
  workspaceLineage: OmnidMigrationDormantWorkspaceLineage[]
  sparsePresets: SparsePreset[]
  retiredWorktreeNames: OmnidMigrationDormantRetiredNames[]
  retiredWorktreeNamespaces: OmnidMigrationDormantRetirementNamespace[]
  workspaceSession?: WorkspaceSessionState
  terminalScrollbackSnapshots?: OmnidMigrationTerminalScrollbackSnapshot[]
  automations?: Automation[]
  /** Inline runs, as older desktops send them; never alongside `automationRunHistory`. */
  automationRuns?: AutomationRun[]
  /** Digest of the runs sent as an `automation-run-history` blob, so history never bounds the manifest. */
  automationRunHistory?: OmnidMigrationAutomationRunHistoryRef
  /** Client-owned durable intent projected to the destination authority. */
  clientState?: OmnidMigrationClientStatePayload
}

export type OmnidMigrationManifest = {
  version: OmnidMigrationManifestVersion
  migrationId: string
  createdAt: string
  source: OmnidMigrationManifestSource
  payload: OmnidMigrationCatalogPayload
  /** Destination runtime identity used to re-key desktop routing after commit. */
  destinationEnvironmentId?: string
  manifestSha256: string
}

export type OmnidMigrationImportReceipt = {
  version: OmnidMigrationManifestVersion
  migrationId: string
  manifestSha256: string
  source: OmnidMigrationManifestSource
  importedAt: string
  repositoryIds: string[]
  projectGroupIds: string[]
  folderWorkspaceIds: string[]
}

export type OmnidMigrationStagedCatalog = {
  version: OmnidMigrationManifestVersion
  manifest: OmnidMigrationManifest
  stagedAt: string
}

export type OmnidMigrationCatalogState =
  | {
      state: 'absent'
      migrationId: string
      manifestSha256: string
    }
  | {
      state: 'staged'
      migrationId: string
      manifestSha256: string
      stagedAt: string
      snapshotUploads?: OmnidMigrationSnapshotUploadState[]
      /** Blobs staged so far; absent from hosts without the blob channel. */
      blobUploads?: OmnidMigrationBlobUploadState[]
    }
  | {
      state: 'committed'
      migrationId: string
      manifestSha256: string
      receipt: OmnidMigrationImportReceipt
    }

export type OmnidMigrationCatalogAbortResult = OmnidMigrationCatalogState & {
  aborted: boolean
  durableAbsent?: true
}

export type OmnidMigrationCatalogReference = Pick<
  OmnidMigrationManifest,
  'migrationId' | 'manifestSha256'
>

/** An abort by reference: no receipt, since an evicted one is rebuilt only from the manifest. */
export type OmnidMigrationCatalogReferenceAbortResult = OmnidMigrationCatalogReference & {
  state: 'absent' | 'committed'
  aborted: boolean
  durableAbsent?: true
  /** The receipt was flushed before this answer; older hosts never send it. */
  durableCommitted?: true
}

export function omnidMigrationManifestHashInput(
  manifest: Omit<OmnidMigrationManifest, 'manifestSha256'>
): string {
  return serializeOmnidMigrationValue(manifest)
}

export function serializeOmnidMigrationValue(value: unknown): string {
  return JSON.stringify(canonicalizeJsonValue(value))
}

function canonicalizeJsonValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalizeJsonValue)
  }
  if (!isRecord(value)) {
    return value
  }
  return Object.fromEntries(
    Object.entries(value)
      .filter(([, entry]) => entry !== undefined)
      .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
      .map(([key, entry]) => [key, canonicalizeJsonValue(entry)])
  )
}
