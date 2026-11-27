// Export copies of relay-hosted SSH state without mutating source rows.
import {
  OMNID_MIGRATION_SCROLLBACK_CHUNK_BYTES,
  type OmnidMigrationTerminalScrollbackSnapshot
} from '../../../../../shared/omnid-migration/omnid-migration-scrollback'
import type {
  OmnidMigrationCatalogPayload,
  OmnidMigrationDormantStatePayload,
  OmnidMigrationManifest,
  OmnidMigrationManifestSource
} from '../../../../../shared/omnid-migration/omnid-migration-manifest'
import { assertOmnidMigrationManifestDigest } from '../../../../omnid/migration/omnid-migration-manifest-digest'
import type { StoreRuntimeState } from '../../../loading-store/store-runtime-state'
import {
  collectOmnidMigrationUntransferredDependencyCensus,
  type OmnidMigrationSourceDependencyCensus
} from '../sessions/omnid-source-dependency-census'
import {
  collectOmnidMigrationSourceDormantState,
  type OmnidMigrationSourceDormantInspection
} from '../dormancy/omnid-source-dormant-state'
import { readOmnidMigrationSourceScrollbackChunk } from '../scrollback/omnid-source-scrollback-state'
import {
  createOmnidMigrationDeltaView,
  type OmnidMigrationDeltaView
} from './omnid-source-delta-view'
import { syncOmnidMigrationScrollbackRetention } from '../scrollback/omnid-source-scrollback-retention'
import { createOmnidMigrationLeaveBehindView } from './omnid-source-leave-behind-view'
import {
  collectOmnidMigrationSourceDrafts,
  type OmnidMigrationSourceDrafts
} from '../worktrees/omnid-source-draft-rename'

type OmnidSourceExportRuntime = Pick<
  StoreRuntimeState,
  'state' | 'terminalScrollbackSnapshotStorage' | 'retainedScrollbackRefsByMigrationId'
>

const omnidSourceExportContext = Symbol('OmnidSourceExportPersistence')

export class OmnidSourceExportPersistence {
  readonly [omnidSourceExportContext]: OmnidSourceExportRuntime

  constructor(runtime: OmnidSourceExportRuntime) {
    this[omnidSourceExportContext] = runtime
  }

  collectOmnidMigrationSourceDormantState(
    source: OmnidMigrationManifestSource,
    catalog: OmnidMigrationCatalogPayload,
    destinationEnvironmentId?: string
  ): OmnidMigrationDormantStatePayload {
    const runtime = this[omnidSourceExportContext]
    return collectOmnidMigrationSourceDormantState(
      runtime.state,
      source,
      catalog,
      runtime.terminalScrollbackSnapshotStorage,
      destinationEnvironmentId
    ).payload
  }

  /** The export plus what it could not carry, for a move that must refuse rather than drop rows. */
  inspectOmnidMigrationSourceDormantState(
    source: OmnidMigrationManifestSource,
    catalog: OmnidMigrationCatalogPayload,
    destinationEnvironmentId?: string,
    daemonHistoryLeaf?: (tabId: string, leafId: string) => boolean
  ): OmnidMigrationSourceDormantInspection {
    const runtime = this[omnidSourceExportContext]
    return collectOmnidMigrationSourceDormantState(
      runtime.state,
      source,
      catalog,
      runtime.terminalScrollbackSnapshotStorage,
      destinationEnvironmentId,
      daemonHistoryLeaf
    )
  }

  collectOmnidMigrationSourceDrafts(manifest: OmnidMigrationManifest): OmnidMigrationSourceDrafts {
    return collectOmnidMigrationSourceDrafts(this[omnidSourceExportContext].state, manifest)
  }

  createOmnidMigrationDeltaView(moved: OmnidMigrationManifest): OmnidMigrationDeltaView {
    return createOmnidMigrationDeltaView(this[omnidSourceExportContext], moved)
  }

  /** Preview "Move anyway" without recording consent. */
  createOmnidMigrationLeaveBehindView(targetId: string): OmnidMigrationDeltaView {
    return createOmnidMigrationLeaveBehindView(this[omnidSourceExportContext], targetId)
  }

  inspectOmnidMigrationUntransferredDependencies(
    manifest: OmnidMigrationManifest
  ): OmnidMigrationSourceDependencyCensus {
    const runtime = this[omnidSourceExportContext]
    return collectOmnidMigrationUntransferredDependencyCensus(
      runtime.state,
      manifest,
      runtime.terminalScrollbackSnapshotStorage
    )
  }

  /** Retain unfinished migrations' snapshots even if their tabs close. */
  syncOmnidMigrationScrollbackRetention(pending: readonly OmnidMigrationManifest[]): void {
    syncOmnidMigrationScrollbackRetention(this[omnidSourceExportContext], pending)
  }

  /** Verify snapshot bytes against the signed manifest so changed buffers cannot be transferred. */
  readOmnidMigrationSourceSnapshotChunk(
    manifest: OmnidMigrationManifest,
    ref: string,
    offset: number
  ): { bytesBase64: string; totalBytes: number; eof: boolean } {
    assertOmnidMigrationManifestDigest(manifest)
    const descriptor: OmnidMigrationTerminalScrollbackSnapshot | undefined =
      manifest.payload.dormantState?.terminalScrollbackSnapshots?.find((entry) => entry.ref === ref)
    if (!descriptor) {
      throw new Error('omnid_migration_source_snapshot_unknown')
    }
    const runtime = this[omnidSourceExportContext]
    return readOmnidMigrationSourceScrollbackChunk({
      state: runtime.state,
      descriptor,
      retained: [...runtime.retainedScrollbackRefsByMigrationId.values()].some((refs) =>
        refs.has(ref)
      ),
      offset,
      length: OMNID_MIGRATION_SCROLLBACK_CHUNK_BYTES,
      storage: runtime.terminalScrollbackSnapshotStorage
    })
  }
}
