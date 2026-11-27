import { MAX_OMNID_MIGRATION_STAGED_CATALOGS } from '../../../shared/omnid-migration/omnid-migration-staged-catalog-validation'
import { OMNID_CATALOG_COMMIT_DOMAINS } from './catalog-commit/omnid-catalog-commit-domains'
import { OMNID_MIGRATION_MANIFEST_VERSION } from '../../../shared/omnid-migration/omnid-migration-manifest-validation'
import type {
  OmnidMigrationCatalogAbortResult,
  OmnidMigrationCatalogReference,
  OmnidMigrationCatalogReferenceAbortResult,
  OmnidMigrationCatalogState,
  OmnidMigrationImportReceipt,
  OmnidMigrationManifest
} from '../../../shared/omnid-migration/omnid-migration-manifest'
import type {
  OmnidMigrationSnapshotChunkRequest,
  OmnidMigrationSnapshotChunkResult
} from '../../../shared/omnid-migration/omnid-migration-scrollback'
import type {
  OmnidMigrationBlobChunkRequest,
  OmnidMigrationBlobChunkResult,
  OmnidMigrationBlobDescriptor
} from '../../../shared/omnid-migration/omnid-migration-blob-transfer'
import type { RepoLifecycleOperations } from '../loading-store/project-catalog/repo-lifecycle-operations'
import type { StoreRuntimeState } from '../loading-store/store-runtime-state'

import { scheduleSave } from '../loading-store/profile-writing/write-scheduling'
import type { WriteSchedulingOperations } from '../loading-store/profile-writing/write-scheduling'
import {
  applyPreparedOmnidMigrationCatalog,
  assertOmnidMigrationReceiptMatchesManifest,
  assertSameOmnidMigrationManifest,
  prepareOmnidMigrationCatalog,
  type PreparedOmnidMigrationCatalog
} from './catalog-commit/omnid-catalog-records'
import {
  expireOmnidMigrationStages,
  findOmnidMigrationImportReceipt,
  isLiveOmnidMigrationStage,
  recordOmnidMigrationCommitWriteGeneration,
  recordOmnidMigrationImportReceipt,
  type OmnidMigrationCommitGenerationRuntime
} from './catalog-commit/omnid-catalog-receipt-ledger'
import {
  abortOmnidMigrationSnapshots,
  assertOmnidMigrationSnapshotsReady,
  commitOmnidMigrationSnapshots,
  inspectOmnidMigrationSnapshotUploads,
  pruneOmnidMigrationSnapshotStaging,
  stageOmnidMigrationSnapshotChunk
} from './terminal-history/omnid-scrollback-snapshot-transfer'
import {
  abortOmnidMigrationBlobs,
  assertOmnidMigrationBlobSetMatches,
  assertOmnidMigrationBlobsReady,
  commitOmnidMigrationBlobs,
  inspectOmnidMigrationBlobUploads,
  pruneOmnidMigrationBlobStaging,
  stageOmnidMigrationBlobChunk
} from './blob-transfer/omnid-migration-blob-staging'
import { withStagedAutomationRunHistory } from './catalog-commit/omnid-staged-automation-run-history'
import { assertOmnidMigrationBlobContentsValid } from './blob-transfer/omnid-migration-blob-installers'
import {
  abortOmnidMigrationCatalogByReference,
  committedMigrations,
  stagedManifests
} from './catalog-commit/omnid-catalog-reference-abort'

type OmnidCatalogImportRuntime = OmnidMigrationCommitGenerationRuntime &
  Pick<StoreRuntimeState, 'state' | 'terminalScrollbackSnapshotStorage' | 'omnidMigrationBlobRoot'>

const omnidCatalogImportContext = Symbol('OmnidCatalogImportPersistence')
type OmnidCatalogImportContext = {
  runtime: OmnidCatalogImportRuntime
  repos: RepoLifecycleOperations
  scheduling: WriteSchedulingOperations
}

// Manifests arrive parsed; the RPC boundary verified the digest over the bytes as sent.

export class OmnidCatalogImportPersistence {
  readonly [omnidCatalogImportContext]: OmnidCatalogImportContext

  constructor(
    runtime: OmnidCatalogImportRuntime,
    repos: RepoLifecycleOperations,
    scheduling: WriteSchedulingOperations
  ) {
    this[omnidCatalogImportContext] = { runtime, repos, scheduling }
  }

  stageOmnidMigrationCatalog(
    manifest: OmnidMigrationManifest,
    options: { now?: () => Date } = {}
  ): OmnidMigrationCatalogState {
    const context = this[omnidCatalogImportContext]
    const now = options.now ?? (() => new Date())
    if (expireOmnidMigrationStages(context.runtime.state, now().getTime())) {
      scheduleSave(context.scheduling, ['omnidMigrationStagedCatalogs'])
    }
    pruneOmnidMigrationSnapshotStaging(
      stagedManifests(context.runtime.state),
      context.runtime.terminalScrollbackSnapshotStorage
    )
    pruneOmnidMigrationBlobStaging(
      stagedManifests(context.runtime.state),
      committedMigrations(context.runtime.state),
      context.runtime.omnidMigrationBlobRoot
    )
    const current = migrationCatalogState(context.runtime, manifest)
    if (current.state === 'committed') {
      return current
    }
    prepareOmnidMigrationCatalog(manifest, context.runtime.state)
    if (current.state === 'staged') {
      return current
    }
    const staged = context.runtime.state.omnidMigrationStagedCatalogs ?? []
    if (staged.length >= MAX_OMNID_MIGRATION_STAGED_CATALOGS) {
      throw new Error('omnid_migration_staging_capacity_exceeded')
    }
    const stagedAt = now().toISOString()
    context.runtime.state.omnidMigrationStagedCatalogs = [
      ...staged,
      {
        version: OMNID_MIGRATION_MANIFEST_VERSION,
        manifest: structuredClone(manifest),
        stagedAt
      }
    ]
    scheduleSave(context.scheduling, ['omnidMigrationStagedCatalogs'])
    return stagedCatalogState(manifest, stagedAt, context.runtime)
  }

  stageOmnidMigrationSnapshotChunk(
    request: OmnidMigrationSnapshotChunkRequest
  ): OmnidMigrationSnapshotChunkResult {
    const context = this[omnidCatalogImportContext]
    return stageOmnidMigrationSnapshotChunk({
      stagedManifest:
        stagedManifests(context.runtime.state).find(
          (manifest) => manifest.migrationId === request.migrationId
        ) ?? null,
      storage: context.runtime.terminalScrollbackSnapshotStorage,
      request
    })
  }

  stageOmnidMigrationBlobChunk(
    request: OmnidMigrationBlobChunkRequest
  ): OmnidMigrationBlobChunkResult {
    const context = this[omnidCatalogImportContext]
    return stageOmnidMigrationBlobChunk({
      stagedManifest:
        stagedManifests(context.runtime.state).find(
          (manifest) => manifest.migrationId === request.migrationId
        ) ?? null,
      root: context.runtime.omnidMigrationBlobRoot,
      request
    })
  }

  /** Omitted expectedBlobs preserves older senders' commit behavior. */
  commitStagedOmnidMigrationCatalog(
    manifest: OmnidMigrationManifest,
    options: { now?: () => Date; expectedBlobs?: readonly OmnidMigrationBlobDescriptor[] } = {}
  ): OmnidMigrationCatalogState {
    const context = this[omnidCatalogImportContext]
    const current = migrationCatalogState(context.runtime, manifest)
    if (current.state === 'committed') {
      return current
    }
    if (current.state !== 'staged') {
      throw new Error('omnid_migration_catalog_not_staged')
    }
    const blobRoot = context.runtime.omnidMigrationBlobRoot
    assertOmnidMigrationSnapshotsReady(manifest, context.runtime.terminalScrollbackSnapshotStorage)
    if (options.expectedBlobs) {
      assertOmnidMigrationBlobSetMatches(manifest, blobRoot, options.expectedBlobs)
    }
    assertOmnidMigrationBlobsReady(manifest, blobRoot)
    assertOmnidMigrationBlobContentsValid(manifest, blobRoot)
    const prepared = prepareOmnidMigrationCatalog(
      withStagedAutomationRunHistory(manifest, blobRoot),
      context.runtime.state
    )
    commitOmnidMigrationSnapshots(manifest, context.runtime.terminalScrollbackSnapshotStorage)
    commitOmnidMigrationBlobs(manifest, blobRoot)
    const receipt = commitPreparedCatalog(context, manifest, prepared, options.now)
    const generationBefore = context.runtime.writeGeneration
    scheduleSave(context.scheduling, OMNID_CATALOG_COMMIT_DOMAINS)
    recordOmnidMigrationCommitWriteGeneration(context.runtime, manifest, generationBefore)
    return committedCatalogState(receipt)
  }

  abortStagedOmnidMigrationCatalog(
    manifest: OmnidMigrationManifest
  ): OmnidMigrationCatalogAbortResult {
    const context = this[omnidCatalogImportContext]
    const current = migrationCatalogState(context.runtime, manifest)
    if (current.state === 'committed' || current.state === 'absent') {
      return { ...current, aborted: false }
    }
    // Staged rows are dormant and unreferenced outside this stage.
    context.runtime.state.omnidMigrationStagedCatalogs = (
      context.runtime.state.omnidMigrationStagedCatalogs ?? []
    ).filter((entry) => entry.manifest.migrationId !== manifest.migrationId)
    abortOmnidMigrationSnapshots(manifest, context.runtime.terminalScrollbackSnapshotStorage)
    abortOmnidMigrationBlobs(manifest, context.runtime.omnidMigrationBlobRoot)
    scheduleSave(context.scheduling, ['omnidMigrationStagedCatalogs'])
    return { ...absentCatalogState(manifest), aborted: true }
  }

  /** Use the stored manifest when the source cannot send one. */
  abortStagedOmnidMigrationCatalogByReference(
    reference: OmnidMigrationCatalogReference
  ): OmnidMigrationCatalogReferenceAbortResult {
    return abortOmnidMigrationCatalogByReference(
      this[omnidCatalogImportContext].runtime.state,
      reference,
      (manifest) => this.abortStagedOmnidMigrationCatalog(manifest)
    )
  }

  getOmnidMigrationCatalogState(manifest: OmnidMigrationManifest): OmnidMigrationCatalogState {
    const context = this[omnidCatalogImportContext]
    return migrationCatalogState(context.runtime, manifest)
  }

  hasStagedOmnidMigrationCatalog(now: number = Date.now()): boolean {
    return (this[omnidCatalogImportContext].runtime.state.omnidMigrationStagedCatalogs ?? []).some(
      (entry) => isLiveOmnidMigrationStage(entry.stagedAt, now)
    )
  }
}

function commitPreparedCatalog(
  context: OmnidCatalogImportContext,
  manifest: OmnidMigrationManifest,
  prepared: PreparedOmnidMigrationCatalog,
  now?: () => Date
): OmnidMigrationImportReceipt {
  applyPreparedOmnidMigrationCatalog(prepared, context.runtime.state, context.repos)
  const receipt: OmnidMigrationImportReceipt = {
    version: OMNID_MIGRATION_MANIFEST_VERSION,
    migrationId: manifest.migrationId,
    manifestSha256: manifest.manifestSha256,
    source: structuredClone(manifest.source),
    importedAt: (now ?? (() => new Date()))().toISOString(),
    repositoryIds: prepared.repositories.map((repo) => repo.id),
    projectGroupIds: prepared.projectGroups.map((group) => group.id),
    folderWorkspaceIds: prepared.folderWorkspaces.map((workspace) => workspace.id)
  }
  context.runtime.state.omnidMigrationStagedCatalogs = (
    context.runtime.state.omnidMigrationStagedCatalogs ?? []
  ).filter((entry) => entry.manifest.migrationId !== manifest.migrationId)
  recordOmnidMigrationImportReceipt(context.runtime.state, receipt)
  return receipt
}

function migrationCatalogState(
  runtime: OmnidCatalogImportRuntime,
  manifest: OmnidMigrationManifest
): OmnidMigrationCatalogState {
  const { state } = runtime
  const receipt = findOmnidMigrationImportReceipt(state, manifest)
  if (receipt) {
    assertCommittedReceipt(receipt, manifest)
    return committedCatalogState(receipt)
  }
  const staged = state.omnidMigrationStagedCatalogs?.find(
    (entry) => entry.manifest.migrationId === manifest.migrationId
  )
  if (!staged) {
    return absentCatalogState(manifest)
  }
  assertSameOmnidMigrationManifest(staged.manifest, manifest)
  return stagedCatalogState(manifest, staged.stagedAt, runtime)
}

// A committed receipt stays authoritative even after live rows and snapshots change.
function assertCommittedReceipt(
  receipt: OmnidMigrationImportReceipt,
  manifest: OmnidMigrationManifest
): void {
  if (receipt.manifestSha256 !== manifest.manifestSha256) {
    throw new Error('omnid_migration_id_reused_with_different_manifest')
  }
  assertOmnidMigrationReceiptMatchesManifest(receipt, manifest)
}

function absentCatalogState(manifest: OmnidMigrationManifest): OmnidMigrationCatalogState {
  return {
    state: 'absent',
    migrationId: manifest.migrationId,
    manifestSha256: manifest.manifestSha256
  }
}

function stagedCatalogState(
  manifest: OmnidMigrationManifest,
  stagedAt: string,
  runtime: OmnidCatalogImportRuntime
): OmnidMigrationCatalogState {
  const snapshotUploads = inspectOmnidMigrationSnapshotUploads(
    manifest,
    runtime.terminalScrollbackSnapshotStorage
  )
  // Omit absent uploads to preserve older hosts' response shape.
  const blobUploads = inspectOmnidMigrationBlobUploads(manifest, runtime.omnidMigrationBlobRoot)
  return {
    state: 'staged',
    migrationId: manifest.migrationId,
    manifestSha256: manifest.manifestSha256,
    stagedAt,
    ...(snapshotUploads ? { snapshotUploads } : {}),
    ...(blobUploads ? { blobUploads } : {})
  }
}

function committedCatalogState(receipt: OmnidMigrationImportReceipt): OmnidMigrationCatalogState {
  return {
    state: 'committed',
    migrationId: receipt.migrationId,
    manifestSha256: receipt.manifestSha256,
    receipt: structuredClone(receipt)
  }
}
