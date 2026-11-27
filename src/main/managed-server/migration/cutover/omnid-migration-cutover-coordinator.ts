/** Keep source authority until durable destination commit. Verify the fenced export before stage/commit; resolve lost replies by catalog reads and persist journal transitions before returning. Never release a committed destination. */
import type {
  OmnidMigrationCatalogAbortResult,
  OmnidMigrationCatalogReference,
  OmnidMigrationCatalogReferenceAbortResult,
  OmnidMigrationCatalogState,
  OmnidMigrationManifest
} from '../../../../shared/omnid-migration/omnid-migration-manifest'
import type {
  OmnidMigrationSnapshotChunkRequest,
  OmnidMigrationSnapshotChunkResult
} from '../../../../shared/omnid-migration/omnid-migration-scrollback'
import type {
  OmnidMigrationBlobChunkRequest,
  OmnidMigrationBlobChunkResult
} from '../../../../shared/omnid-migration/omnid-migration-blob-transfer'
import type {
  OmnidMigrationSourceCutover,
  OmnidMigrationSourceCutoverPhase
} from '../../../../shared/omnid-migration/omnid-migration-source-cutover'
import { resolveDurableOmnidCatalogMutation } from './omnid-catalog-durable-mutation'
import { OMNID_MIGRATION_DESTINATION_UNSUPPORTED } from '../catalog/omnid-migration-request'
import { omnidMigrationRequestFits } from '../catalog/omnid-migration-request-budget'
import {
  listOmnidMigrationSourceCutovers,
  writeOmnidMigrationSourceCutover
} from '../../../persistence/migrating-omnid-catalog/cutover-journals/omnid-migration-cutover-journal'
import type { OmnidMigrationSourceCutoverPort } from './omnid-migration-source'
import {
  transferOmnidMigrationSnapshots,
  type OmnidMigrationSnapshotSource
} from '../transfers/omnid-migration-snapshot-coordinator'
import {
  exportedOmnidMigrationBlobSource,
  transferOmnidMigrationBlobs
} from '../transfers/omnid-migration-blob-coordinator'
import type { OmnidMigrationExportedBlob } from '../../../persistence/migrating-omnid-catalog/source/catalog/omnid-migration-manifest-export'
import type { OmnidMigrationPreflightStore } from '../../../ssh/targets/ssh-target-omnid-preflight'
import { sshRelayMigrationCutoverPort } from '../../../ssh/migration-source/omnid-migration-ssh-relay-source'
import type { SshTargetOmnidClaims } from '../../../ssh/targets/ssh-target-omnid-claims'

export type OmnidMigrationDestinationCatalog = {
  readState: (manifest: OmnidMigrationManifest) => Promise<OmnidMigrationCatalogState>
  stage: (manifest: OmnidMigrationManifest) => Promise<OmnidMigrationCatalogState>
  commit: (manifest: OmnidMigrationManifest) => Promise<OmnidMigrationCatalogState>
  abort: (manifest: OmnidMigrationManifest) => Promise<OmnidMigrationCatalogAbortResult>
  /** Use identity-only abort when the journal's full manifest cannot fit a request. */
  abortByReference: (
    manifest: OmnidMigrationCatalogReference
  ) => Promise<OmnidMigrationCatalogReferenceAbortResult>
  stageChunk: (
    request: OmnidMigrationSnapshotChunkRequest
  ) => Promise<OmnidMigrationSnapshotChunkResult>
  /** Read fresh before blobs are sent: each blob kind needs its own capability. */
  readCapabilities: () => Promise<readonly string[]>
  stageBlobChunk: (
    request: OmnidMigrationBlobChunkRequest
  ) => Promise<OmnidMigrationBlobChunkResult>
}

export type OmnidMigrationCutoverContext = {
  userDataPath: string
  store: OmnidMigrationPreflightStore & OmnidMigrationSnapshotSource
  claims: SshTargetOmnidClaims
  destination: OmnidMigrationDestinationCatalog
  /** Rebuild copied stores for each check so concurrent edits remain visible. */
  freshSource?: () => OmnidMigrationPreflightStore
  /** The fenced source; defaults to the relay-era SSH target the journal names. */
  source?: OmnidMigrationSourceCutoverPort
  now?: () => Date
}

function cutoverSource(context: OmnidMigrationCutoverContext): OmnidMigrationSourceCutoverPort {
  return context.source ?? sshRelayMigrationCutoverPort(context)
}

export async function stageOmnidMigrationDestination(
  context: OmnidMigrationCutoverContext,
  migrationId: string
): Promise<OmnidMigrationSourceCutover> {
  let cutover = requireCutover(context.userDataPath, migrationId)
  if (cutover.phase === 'destination-committed' || cutover.phase === 'source-retired') {
    return cutover
  }
  const blobs = assertSourceUnchanged(context, cutover)
  const { destination } = context
  const read = await destination.readState(cutover.manifest)
  const state =
    read.state === 'committed'
      ? await confirmDurableCommit(destination, cutover.manifest)
      : await resolveDurableOmnidCatalogMutation(
          () => destination.stage(cutover.manifest),
          () => destination.readState(cutover.manifest),
          (observed) => observed.state !== 'absent'
        )
  cutover = recordObservedState(context, cutover, state)
  if (state.state === 'staged') {
    await transferOmnidMigrationSnapshots({
      source: context.store,
      manifest: cutover.manifest,
      state,
      destination: { readState: destination.readState, stageChunk: destination.stageChunk }
    })
    await transferOmnidMigrationBlobs({
      source: exportedOmnidMigrationBlobSource(blobs),
      manifest: cutover.manifest,
      blobs: blobs.map((blob) => blob.descriptor),
      destination: {
        readCapabilities: destination.readCapabilities,
        readState: destination.readState,
        stageChunk: destination.stageBlobChunk
      }
    })
  }
  return cutover
}

export async function commitOmnidMigrationDestination(
  context: OmnidMigrationCutoverContext,
  migrationId: string
): Promise<OmnidMigrationSourceCutover> {
  const staged = await stageOmnidMigrationDestination(context, migrationId)
  if (staged.phase !== 'destination-staged') {
    return staged
  }
  assertSourceUnchanged(context, staged)
  const { destination } = context
  // A lost commit reply may hide success; catalog read decides the next step.
  const state = await resolveDurableOmnidCatalogMutation(
    () => destination.commit(staged.manifest),
    () => destination.readState(staged.manifest),
    (observed) => observed.state === 'committed'
  )
  if (state.state !== 'committed') {
    throw new Error(`omnid_migration_commit_not_committed:${state.state}`)
  }
  return recordObservedState(context, staged, state)
}

export type OmnidMigrationAbortResult =
  | { outcome: 'released'; evidence: 'catalog-absent' | 'destination-unsupported' }
  | { outcome: 'refused'; code: string; reason: string }

/** Release only on proven destination absence; default drops journal/fence, while delta moves retain the fence. */
export async function abortOmnidMigrationCutover(
  context: OmnidMigrationCutoverContext,
  migrationId: string,
  release: (cutover: OmnidMigrationSourceCutover) => Promise<void> = (cutover) =>
    cutoverSource(context).releaseFence(cutover)
): Promise<OmnidMigrationAbortResult> {
  const cutover = requireCutover(context.userDataPath, migrationId)
  if (cutover.phase === 'destination-committed' || cutover.phase === 'source-retired') {
    return committedRefusal()
  }
  const { destination } = context
  // Older journals can hold oversized manifests; identity-only abort must still release them.
  if (!omnidMigrationRequestFits({ manifest: cutover.manifest })) {
    const aborted = await destination.abortByReference(cutover.manifest)
    if (aborted.state === 'committed') {
      return committedRefusal()
    }
    await release(cutover)
    return { outcome: 'released', evidence: 'catalog-absent' }
  }
  let state: OmnidMigrationCatalogState
  try {
    state = await destination.readState(cutover.manifest)
  } catch (error) {
    // Unsupported proves absence only before any stage could have landed.
    if (isDestinationUnsupported(error) && cutover.phase === 'source-fenced') {
      await release(cutover)
      return { outcome: 'released', evidence: 'destination-unsupported' }
    }
    throw error
  }
  if (state.state !== 'committed') {
    state = await abortWithRecovery(destination, cutover.manifest)
  }
  if (state.state === 'committed') {
    recordObservedState(context, cutover, await confirmDurableCommit(destination, cutover.manifest))
    return committedRefusal()
  }
  if (state.state !== 'absent') {
    throw new Error(`omnid_migration_abort_not_absent:${state.state}`)
  }
  await release(cutover)
  return { outcome: 'released', evidence: 'catalog-absent' }
}

/** Committed reads may be unflushed memory; require the idempotent commit acknowledgement to prove durability. */
export async function confirmDurableCommit(
  destination: OmnidMigrationDestinationCatalog,
  manifest: OmnidMigrationManifest
): Promise<OmnidMigrationCatalogState> {
  const state = await destination.commit(manifest)
  if (state.state !== 'committed') {
    throw new Error(`omnid_migration_commit_not_committed:${state.state}`)
  }
  return state
}

function assertSourceUnchanged(
  context: OmnidMigrationCutoverContext,
  cutover: OmnidMigrationSourceCutover
): OmnidMigrationExportedBlob[] {
  return cutoverSource(context).verifyFence(cutover)
}

/** Persist observed state before returning. */
function recordObservedState(
  context: OmnidMigrationCutoverContext,
  cutover: OmnidMigrationSourceCutover,
  state: OmnidMigrationCatalogState
): OmnidMigrationSourceCutover {
  if (state.state === 'absent') {
    throw new Error('omnid_migration_destination_catalog_absent')
  }
  if (
    state.migrationId !== cutover.migrationId ||
    state.manifestSha256 !== cutover.manifestSha256
  ) {
    throw new Error('omnid_migration_destination_state_mismatch')
  }
  if (
    state.state === 'committed' &&
    (state.receipt.migrationId !== cutover.migrationId ||
      state.receipt.manifestSha256 !== cutover.manifestSha256)
  ) {
    throw new Error('omnid_migration_destination_receipt_mismatch')
  }
  const phase: OmnidMigrationSourceCutoverPhase =
    state.state === 'committed' ? 'destination-committed' : 'destination-staged'
  if (phase === cutover.phase) {
    return cutover
  }
  if (cutover.phase === 'destination-committed' || cutover.phase === 'source-retired') {
    // Never regress a proven commit.
    return cutover
  }
  const next: OmnidMigrationSourceCutover = {
    ...cutover,
    phase,
    updatedAt: (context.now ?? (() => new Date()))().toISOString()
  }
  writeOmnidMigrationSourceCutover(context.userDataPath, next)
  return next
}

/** Aborts staging; a failed abort is decided by a re-read, never assumed. */
export async function abortWithRecovery(
  destination: OmnidMigrationDestinationCatalog,
  manifest: OmnidMigrationManifest
): Promise<OmnidMigrationCatalogState> {
  try {
    return await destination.abort(manifest)
  } catch (abortError) {
    try {
      const observed = await destination.readState(manifest)
      if (observed.state === 'committed') {
        return observed
      }
      if (observed.state === 'absent') {
        // Absent reads may predate flush; repeat abort to prove durable absence.
        return await destination.abort(manifest)
      }
    } catch {
      // Keep the original failure and fence while abort remains unverifiable.
    }
    throw abortError
  }
}

function requireCutover(userDataPath: string, migrationId: string): OmnidMigrationSourceCutover {
  const cutover = listOmnidMigrationSourceCutovers(userDataPath).find(
    (entry) => entry.migrationId === migrationId
  )
  if (!cutover) {
    throw new Error('omnid_migration_source_cutover_not_found')
  }
  return cutover
}

function committedRefusal(): OmnidMigrationAbortResult {
  return {
    outcome: 'refused',
    code: 'omnid_migration_committed_source_cannot_be_released',
    reason: 'This host’s Omni server already holds this migration; it can only move forward.'
  }
}

function isDestinationUnsupported(error: unknown): boolean {
  return error instanceof Error && error.message === OMNID_MIGRATION_DESTINATION_UNSUPPORTED
}
