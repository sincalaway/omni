import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import type { OmnidMigrationManifest } from '../../../../shared/omnid-migration/omnid-migration-manifest'
import {
  decodeOmnidMigrationSnapshotChunk,
  type OmnidMigrationSnapshotChunkRequest,
  type OmnidMigrationSnapshotChunkResult,
  type OmnidMigrationSnapshotUploadState,
  type OmnidMigrationTerminalScrollbackSnapshot
} from '../../../../shared/omnid-migration/omnid-migration-scrollback'
import { syncDirectoryDurablySync } from '../../../filesystem/durable-file-write'
import {
  getTerminalScrollbackSnapshotPath,
  getTerminalScrollbackSnapshotRoot,
  type TerminalScrollbackSnapshotStorage
} from '../../../pty/scrollback/terminal-scrollback-snapshots'
import {
  appendOmnidMigrationStagedChunk,
  ensureOmnidMigrationDirectory,
  inspectOmnidMigrationFinalFile,
  linkOmnidMigrationStagedFile,
  omnidMigrationFileMatches,
  omnidMigrationStagedFileSize,
  omnidMigrationStagingDirectory,
  pruneOmnidMigrationStagingDirectories,
  removeOmnidMigrationStagingDirectory,
  requireStagedOmnidMigrationManifest
} from '../blob-transfer/omnid-migration-staged-file'

/** Only the staged manifest's snapshots may receive chunks; retried ranges must match. */
export function stageOmnidMigrationSnapshotChunk(args: {
  stagedManifest: OmnidMigrationManifest | null
  storage: TerminalScrollbackSnapshotStorage
  request: OmnidMigrationSnapshotChunkRequest
}): OmnidMigrationSnapshotChunkResult {
  const manifest = requireStagedOmnidMigrationManifest(
    args.stagedManifest,
    args.request,
    'omnid_migration_snapshot_catalog_not_staged'
  )
  const descriptor = requireDescriptor(manifest, args.request.ref)
  const bytes = decodeOmnidMigrationSnapshotChunk(args.request.bytesBase64)
  ensureOmnidMigrationDirectory(stagingDirectory(args.storage, manifest))
  const acknowledgedOffset = appendOmnidMigrationStagedChunk({
    channel: 'snapshot',
    path: stagedSnapshotPath(args.storage, manifest, descriptor),
    offset: args.request.offset,
    bytes,
    byteLength: descriptor.byteLength
  })
  return {
    migrationId: args.request.migrationId,
    manifestSha256: args.request.manifestSha256,
    ref: args.request.ref,
    acknowledgedOffset
  }
}

export function inspectOmnidMigrationSnapshotUploads(
  manifest: OmnidMigrationManifest,
  storage: TerminalScrollbackSnapshotStorage
): OmnidMigrationSnapshotUploadState[] | undefined {
  const snapshots = manifest.payload.dormantState?.terminalScrollbackSnapshots ?? []
  if (snapshots.length === 0) {
    return undefined
  }
  return snapshots.map((descriptor) => ({
    ...descriptor,
    receivedBytes:
      inspectFinalSnapshot(storage, descriptor) === 'matching'
        ? descriptor.byteLength
        : omnidMigrationStagedFileSize(
            stagedSnapshotPath(storage, manifest, descriptor),
            descriptor.byteLength
          )
  }))
}

export function assertOmnidMigrationSnapshotsReady(
  manifest: OmnidMigrationManifest,
  storage: TerminalScrollbackSnapshotStorage
): void {
  for (const upload of inspectOmnidMigrationSnapshotUploads(manifest, storage) ?? []) {
    const finalStatus = inspectFinalSnapshot(storage, upload)
    if (finalStatus === 'conflict') {
      throw new Error(`omnid_migration_snapshot_destination_conflict:${upload.ref}`)
    }
    if (upload.receivedBytes !== upload.byteLength) {
      throw new Error(`omnid_migration_snapshot_incomplete:${upload.ref}`)
    }
    const path =
      finalStatus === 'matching'
        ? getTerminalScrollbackSnapshotPath(upload.ref, storage)
        : stagedSnapshotPath(storage, manifest, upload)
    if (!path || !omnidMigrationFileMatches(path, upload)) {
      throw new Error(`omnid_migration_snapshot_digest_mismatch:${upload.ref}`)
    }
  }
}

export function commitOmnidMigrationSnapshots(
  manifest: OmnidMigrationManifest,
  storage: TerminalScrollbackSnapshotStorage
): void {
  const snapshots = manifest.payload.dormantState?.terminalScrollbackSnapshots ?? []
  assertOmnidMigrationSnapshotsReady(manifest, storage)
  const root = getTerminalScrollbackSnapshotRoot(storage)
  mkdirSync(root, { recursive: true, mode: 0o700 })
  for (const descriptor of snapshots) {
    const finalPath = getTerminalScrollbackSnapshotPath(descriptor.ref, storage)
    if (!finalPath) {
      throw new Error('omnid_migration_snapshot_ref_invalid')
    }
    linkOmnidMigrationStagedFile({
      stagedPath: stagedSnapshotPath(storage, manifest, descriptor),
      finalPath,
      expected: descriptor,
      conflictError: `omnid_migration_snapshot_destination_conflict:${descriptor.ref}`
    })
  }
  syncDirectoryDurablySync(root)
  removeOmnidMigrationStagingDirectory(root, manifest)
}

export function abortOmnidMigrationSnapshots(
  manifest: OmnidMigrationManifest,
  storage: TerminalScrollbackSnapshotStorage
): void {
  removeOmnidMigrationStagingDirectory(getTerminalScrollbackSnapshotRoot(storage), manifest)
}

export function pruneOmnidMigrationSnapshotStaging(
  stagedManifests: readonly OmnidMigrationManifest[],
  storage: TerminalScrollbackSnapshotStorage
): void {
  pruneOmnidMigrationStagingDirectories(getTerminalScrollbackSnapshotRoot(storage), stagedManifests)
}

function requireDescriptor(
  manifest: OmnidMigrationManifest,
  ref: string
): OmnidMigrationTerminalScrollbackSnapshot {
  const descriptor = manifest.payload.dormantState?.terminalScrollbackSnapshots?.find(
    (entry) => entry.ref === ref
  )
  if (!descriptor) {
    throw new Error('omnid_migration_snapshot_unknown')
  }
  return descriptor
}

function inspectFinalSnapshot(
  storage: TerminalScrollbackSnapshotStorage,
  descriptor: OmnidMigrationTerminalScrollbackSnapshot
): 'absent' | 'matching' | 'conflict' {
  return inspectOmnidMigrationFinalFile(
    getTerminalScrollbackSnapshotPath(descriptor.ref, storage),
    descriptor
  )
}

function stagingDirectory(
  storage: TerminalScrollbackSnapshotStorage,
  manifest: OmnidMigrationManifest
): string {
  return omnidMigrationStagingDirectory(getTerminalScrollbackSnapshotRoot(storage), manifest)
}

function stagedSnapshotPath(
  storage: TerminalScrollbackSnapshotStorage,
  manifest: OmnidMigrationManifest,
  descriptor: OmnidMigrationTerminalScrollbackSnapshot
): string {
  return join(stagingDirectory(storage, manifest), `${descriptor.ref}.${descriptor.sha256}.part`)
}
