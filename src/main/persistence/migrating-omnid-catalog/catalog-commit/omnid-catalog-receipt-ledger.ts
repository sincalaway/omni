// Commit receipts remain authoritative indefinitely; abandoned stages expire.
import { MAX_OMNID_MIGRATION_IMPORT_RECEIPTS } from '../../../../shared/omnid-migration/omnid-migration-manifest-validation'
import type {
  OmnidMigrationImportReceipt,
  OmnidMigrationManifest
} from '../../../../shared/omnid-migration/omnid-migration-manifest'
import { MAX_OMNID_MIGRATION_EVICTED_RECEIPTS } from '../../../../shared/omnid-migration/omnid-migration-evicted-receipts'
import type { PersistedState } from '../../../../shared/omni-profiles/persisted-state-types'
import type { StoreRuntimeState } from '../../loading-store/store-runtime-state'
import {
  omnidMigrationStagingKey,
  type OmnidMigrationRequestIdentity
} from '../blob-transfer/omnid-migration-staged-file'

// Allow a week for clients that went offline mid-move.
export const OMNID_MIGRATION_STAGE_TTL_MS = 7 * 24 * 60 * 60 * 1000

export function findOmnidMigrationImportReceipt(
  state: PersistedState,
  manifest: OmnidMigrationManifest
): OmnidMigrationImportReceipt | undefined {
  const receipt = state.omnidMigrationImportReceipts?.find(
    (entry) => entry.migrationId === manifest.migrationId
  )
  if (receipt) {
    return receipt
  }
  const evicted = state.omnidMigrationEvictedReceipts?.find(
    (entry) => entry.migrationId === manifest.migrationId
  )
  // Rebuild the remaining receipt fields from the manifest.
  return evicted
    ? {
        version: manifest.version,
        migrationId: evicted.migrationId,
        manifestSha256: evicted.manifestSha256,
        source: structuredClone(manifest.source),
        importedAt: evicted.importedAt,
        repositoryIds: manifest.payload.repositories.map((repo) => repo.id),
        projectGroupIds: manifest.payload.projectGroups.map((group) => group.id),
        folderWorkspaceIds: manifest.payload.folderWorkspaces.map((workspace) => workspace.id)
      }
    : undefined
}

/** Compact evicted receipts without losing proof of commit. */
export function recordOmnidMigrationImportReceipt(
  state: PersistedState,
  receipt: OmnidMigrationImportReceipt
): void {
  const receipts = [...(state.omnidMigrationImportReceipts ?? []), receipt]
  const overflow = receipts.length - MAX_OMNID_MIGRATION_IMPORT_RECEIPTS
  if (overflow > 0) {
    state.omnidMigrationEvictedReceipts = [
      ...(state.omnidMigrationEvictedReceipts ?? []),
      ...receipts.slice(0, overflow).map(({ migrationId, manifestSha256, importedAt }) => ({
        migrationId,
        manifestSha256,
        importedAt
      }))
    ].slice(-MAX_OMNID_MIGRATION_EVICTED_RECEIPTS)
  }
  state.omnidMigrationImportReceipts = receipts.slice(-MAX_OMNID_MIGRATION_IMPORT_RECEIPTS)
}

export function isLiveOmnidMigrationStage(stagedAt: string, now: number): boolean {
  return now - Date.parse(stagedAt) < OMNID_MIGRATION_STAGE_TTL_MS
}

export function expireOmnidMigrationStages(state: PersistedState, now: number): boolean {
  const staged = state.omnidMigrationStagedCatalogs ?? []
  const live = staged.filter((entry) => isLiveOmnidMigrationStage(entry.stagedAt, now))
  if (live.length === staged.length) {
    return false
  }
  state.omnidMigrationStagedCatalogs = live
  return true
}

export type OmnidMigrationCommitGenerationRuntime = Pick<
  StoreRuntimeState,
  'writeGeneration' | 'lastDurableWriteGeneration' | 'omnidMigrationCommitWriteGenerations'
>

/** Call right after the commit's `scheduleSave`; `generationBefore` is read just before it. */
export function recordOmnidMigrationCommitWriteGeneration(
  runtime: OmnidMigrationCommitGenerationRuntime,
  migration: OmnidMigrationRequestIdentity,
  generationBefore: number
): void {
  // Suppressed saves never advance generation; only a disk-loaded receipt can prove durability.
  runtime.omnidMigrationCommitWriteGenerations.set(
    omnidMigrationStagingKey(migration),
    runtime.writeGeneration > generationBefore ? runtime.writeGeneration : Number.POSITIVE_INFINITY
  )
}

/** Require disk durability before consuming blobs a restart might need to retry. */
export function isOmnidMigrationCommitDurable(
  runtime: OmnidMigrationCommitGenerationRuntime,
  migration: OmnidMigrationRequestIdentity
): boolean {
  const key = omnidMigrationStagingKey(migration)
  const required = runtime.omnidMigrationCommitWriteGenerations.get(key)
  if (required === undefined) {
    return true
  }
  if (runtime.lastDurableWriteGeneration < required) {
    return false
  }
  runtime.omnidMigrationCommitWriteGenerations.delete(key)
  return true
}
