// The manifest omits blobs; descriptor filenames make staged uploads resumable after restart.
import { readFileSync, readdirSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import {
  OMNID_MIGRATION_BLOB_KINDS,
  assertOmnidMigrationBlobSet,
  decodeOmnidMigrationBlobChunk,
  omnidMigrationBlobIdentity,
  parseOmnidMigrationBlobDescriptor,
  sameOmnidMigrationBlob,
  type OmnidMigrationBlobChunkRequest,
  type OmnidMigrationBlobChunkResult,
  type OmnidMigrationBlobDescriptor,
  type OmnidMigrationBlobKind,
  type OmnidMigrationBlobUploadState
} from '../../../../shared/omnid-migration/omnid-migration-blob-transfer'
import type { OmnidMigrationManifest } from '../../../../shared/omnid-migration/omnid-migration-manifest'
import { syncDirectoryDurablySync } from '../../../filesystem/durable-file-write'
import {
  appendOmnidMigrationStagedChunk,
  ensureOmnidMigrationDirectory,
  inspectOmnidMigrationFinalFile,
  linkOmnidMigrationStagedFile,
  omnidMigrationFileMatches,
  omnidMigrationStagedFileSize,
  omnidMigrationStagingDirectory,
  omnidMigrationStagingKey,
  pruneOmnidMigrationKeyedDirectories,
  pruneOmnidMigrationStagingDirectories,
  removeOmnidMigrationStagingDirectory,
  requireStagedOmnidMigrationManifest,
  type OmnidMigrationRequestIdentity
} from './omnid-migration-staged-file'

const RECEIVED_DIRECTORY = 'received'
const STAGED_BLOB_NAME = /^([^.]+)\.([a-f0-9]{64})\.([1-9][0-9]*)\.part$/

type OmnidMigrationBlobName = Pick<OmnidMigrationBlobDescriptor, 'blobKind' | 'key'>

type ReceivedBlobPathResolver = (
  root: string,
  manifest: OmnidMigrationRequestIdentity,
  descriptor: OmnidMigrationBlobName
) => string

const receivedDirectoryPath: ReceivedBlobPathResolver = (root, manifest, descriptor) =>
  join(receivedBlobsDirectory(root, manifest), descriptor.blobKind, descriptor.key)

const RECEIVED_BLOB_DESTINATIONS: Record<OmnidMigrationBlobKind, ReceivedBlobPathResolver> = {
  'terminal-restore-hints': receivedDirectoryPath,
  'shell-history': receivedDirectoryPath,
  'agent-session-records': receivedDirectoryPath,
  'terminal-history': receivedDirectoryPath,
  'automation-run-history': receivedDirectoryPath
}

export function getOmnidMigrationReceivedBlobPath(
  root: string,
  manifest: OmnidMigrationRequestIdentity,
  descriptor: OmnidMigrationBlobName
): string {
  return RECEIVED_BLOB_DESTINATIONS[descriptor.blobKind](root, manifest, descriptor)
}

export function listOmnidMigrationReceivedBlobNames(
  root: string,
  manifest: OmnidMigrationRequestIdentity,
  blobKind: OmnidMigrationBlobKind
): string[] {
  return readDirectory(join(receivedBlobsDirectory(root, manifest), blobKind))
}

export type OmnidMigrationBlobChunkStaging = {
  stagedManifest: OmnidMigrationManifest | null
  root: string
  request: OmnidMigrationBlobChunkRequest
}

export function stageOmnidMigrationBlobChunk(
  args: OmnidMigrationBlobChunkStaging
): OmnidMigrationBlobChunkResult {
  const manifest = requireStagedOmnidMigrationManifest(
    args.stagedManifest,
    args.request,
    'omnid_migration_blob_catalog_not_staged'
  )
  const descriptor = parseOmnidMigrationBlobDescriptor(args.request.blob)
  const bytes = decodeOmnidMigrationBlobChunk(args.request.bytesBase64)
  const staged = stagedBlobDescriptors(args.root, manifest)
  const existing = staged.find(
    (entry) => omnidMigrationBlobIdentity(entry) === omnidMigrationBlobIdentity(descriptor)
  )
  if (existing && !sameOmnidMigrationBlob(existing, descriptor)) {
    // Replacing staged bytes requires abort and restage.
    throw new Error(`omnid_migration_blob_descriptor_conflict:${descriptor.blobKind}`)
  }
  if (!existing) {
    assertOmnidMigrationBlobSet([...staged, descriptor])
  }
  const path = stagedBlobPath(args.root, manifest, descriptor)
  ensureOmnidMigrationDirectory(dirname(path))
  const receivedBytes = appendOmnidMigrationStagedChunk({
    channel: 'blob',
    path,
    offset: args.request.offset,
    bytes,
    byteLength: descriptor.byteLength
  })
  return {
    migrationId: args.request.migrationId,
    manifestSha256: args.request.manifestSha256,
    blobKind: descriptor.blobKind,
    key: descriptor.key,
    receivedBytes
  }
}

export function inspectOmnidMigrationBlobUploads(
  manifest: OmnidMigrationManifest,
  root: string
): OmnidMigrationBlobUploadState[] | undefined {
  const uploads = stagedBlobDescriptors(root, manifest).map((descriptor) => ({
    ...descriptor,
    receivedBytes:
      inspectReceivedBlob(root, manifest, descriptor) === 'matching'
        ? descriptor.byteLength
        : omnidMigrationStagedFileSize(
            stagedBlobPath(root, manifest, descriptor),
            descriptor.byteLength
          )
  }))
  return uploads.length > 0 ? uploads : undefined
}

export function assertOmnidMigrationBlobsReady(
  manifest: OmnidMigrationManifest,
  root: string
): void {
  for (const upload of inspectOmnidMigrationBlobUploads(manifest, root) ?? []) {
    const label = `${upload.blobKind}:${upload.key}`
    const finalStatus = inspectReceivedBlob(root, manifest, upload)
    if (finalStatus === 'conflict') {
      throw new Error(`omnid_migration_blob_destination_conflict:${label}`)
    }
    if (upload.receivedBytes !== upload.byteLength) {
      throw new Error(`omnid_migration_blob_incomplete:${label}`)
    }
    if (
      finalStatus !== 'matching' &&
      !omnidMigrationFileMatches(stagedBlobPath(root, manifest, upload), upload)
    ) {
      throw new Error(`omnid_migration_blob_digest_mismatch:${label}`)
    }
  }
}

/** Verified staged files; call after assertOmnidMigrationBlobsReady in the same synchronous turn. */
export function stagedOmnidMigrationBlobFiles(
  manifest: OmnidMigrationManifest,
  root: string
): { descriptor: OmnidMigrationBlobDescriptor; path: string }[] {
  return stagedBlobDescriptors(root, manifest).map((descriptor) => ({
    descriptor,
    path: stagedBlobPath(root, manifest, descriptor)
  }))
}

/** A blob's verified bytes, staged or already moved to received by an earlier commit attempt. */
export function readOmnidMigrationBlob(
  manifest: OmnidMigrationManifest,
  root: string,
  descriptor: OmnidMigrationBlobDescriptor
): Buffer {
  for (const path of [
    stagedBlobPath(root, manifest, descriptor),
    getOmnidMigrationReceivedBlobPath(root, manifest, descriptor)
  ]) {
    if (omnidMigrationFileMatches(path, descriptor)) {
      return readFileSync(path)
    }
  }
  throw new Error(`omnid_migration_blob_incomplete:${descriptor.blobKind}:${descriptor.key}`)
}

/** Reject missing or extra blobs, including leftovers from another capture. */
export function assertOmnidMigrationBlobSetMatches(
  manifest: OmnidMigrationManifest,
  root: string,
  expected: readonly OmnidMigrationBlobDescriptor[]
): void {
  assertOmnidMigrationBlobSet(expected)
  const wanted = new Map(expected.map((entry) => [omnidMigrationBlobIdentity(entry), entry]))
  const staged = stagedBlobDescriptors(root, manifest)
  const stagedIds = new Set(staged.map(omnidMigrationBlobIdentity))
  for (const descriptor of staged) {
    const match = wanted.get(omnidMigrationBlobIdentity(descriptor))
    if (!match || !sameOmnidMigrationBlob(match, descriptor)) {
      throw blobSetMismatch(descriptor)
    }
  }
  for (const identity of receivedBlobIdentities(root, manifest)) {
    if (!wanted.has(identity)) {
      throw new Error('omnid_migration_blob_set_mismatch')
    }
  }
  for (const descriptor of expected) {
    // Previous commit attempts may have moved these bytes to received.
    if (
      !stagedIds.has(omnidMigrationBlobIdentity(descriptor)) &&
      inspectReceivedBlob(root, manifest, descriptor) !== 'matching'
    ) {
      throw blobSetMismatch(descriptor)
    }
  }
}

/** Call assertOmnidMigrationBlobsReady in the same synchronous turn so no chunk can change verified bytes. */
export function commitOmnidMigrationBlobs(manifest: OmnidMigrationManifest, root: string): void {
  const directories = new Set<string>()
  for (const descriptor of stagedBlobDescriptors(root, manifest)) {
    const finalPath = getOmnidMigrationReceivedBlobPath(root, manifest, descriptor)
    ensureOmnidMigrationDirectory(dirname(finalPath))
    linkOmnidMigrationStagedFile({
      stagedPath: stagedBlobPath(root, manifest, descriptor),
      finalPath,
      expected: descriptor,
      conflictError: `omnid_migration_blob_destination_conflict:${descriptor.blobKind}:${descriptor.key}`
    })
    directories.add(dirname(finalPath))
  }
  for (const directory of directories) {
    syncDirectoryDurablySync(directory)
  }
  removeOmnidMigrationStagingDirectory(root, manifest)
}

/** Also remove blobs moved by a commit that never landed. */
export function abortOmnidMigrationBlobs(manifest: OmnidMigrationManifest, root: string): void {
  removeOmnidMigrationStagingDirectory(root, manifest)
  rmSync(receivedBlobsDirectory(root, manifest), { recursive: true, force: true })
}

export function pruneOmnidMigrationBlobStaging(
  stagedManifests: readonly OmnidMigrationManifest[],
  committedMigrations: readonly OmnidMigrationRequestIdentity[],
  root: string
): void {
  pruneOmnidMigrationStagingDirectories(root, stagedManifests)
  pruneOmnidMigrationKeyedDirectories(join(root, RECEIVED_DIRECTORY), [
    ...stagedManifests,
    ...committedMigrations
  ])
}

function blobSetMismatch(descriptor: OmnidMigrationBlobDescriptor): Error {
  return new Error(`omnid_migration_blob_set_mismatch:${descriptor.blobKind}:${descriptor.key}`)
}

function receivedBlobIdentities(root: string, manifest: OmnidMigrationManifest): string[] {
  const received = receivedBlobsDirectory(root, manifest)
  return OMNID_MIGRATION_BLOB_KINDS.flatMap((blobKind) =>
    readDirectory(join(received, blobKind)).map((key) =>
      omnidMigrationBlobIdentity({ blobKind, key })
    )
  )
}

function stagedBlobDescriptors(
  root: string,
  manifest: OmnidMigrationManifest
): OmnidMigrationBlobDescriptor[] {
  const staging = omnidMigrationStagingDirectory(root, manifest)
  const descriptors: OmnidMigrationBlobDescriptor[] = []
  for (const blobKind of OMNID_MIGRATION_BLOB_KINDS) {
    for (const name of readDirectory(join(staging, blobKind))) {
      const match = STAGED_BLOB_NAME.exec(name)
      if (!match) {
        continue
      }
      try {
        descriptors.push(
          parseOmnidMigrationBlobDescriptor({
            blobKind,
            key: match[1],
            sha256: match[2],
            byteLength: Number(match[3])
          })
        )
      } catch {
        // Foreign names cannot belong to the staged set.
      }
    }
  }
  return descriptors
}

function readDirectory(path: string): string[] {
  try {
    return readdirSync(path).sort()
  } catch {
    return []
  }
}

function inspectReceivedBlob(
  root: string,
  manifest: OmnidMigrationManifest,
  descriptor: OmnidMigrationBlobDescriptor
): 'absent' | 'matching' | 'conflict' {
  return inspectOmnidMigrationFinalFile(
    getOmnidMigrationReceivedBlobPath(root, manifest, descriptor),
    descriptor
  )
}

function receivedBlobsDirectory(root: string, manifest: OmnidMigrationRequestIdentity): string {
  return join(root, RECEIVED_DIRECTORY, omnidMigrationStagingKey(manifest))
}

function stagedBlobPath(
  root: string,
  manifest: OmnidMigrationManifest,
  descriptor: OmnidMigrationBlobDescriptor
): string {
  return join(
    omnidMigrationStagingDirectory(root, manifest),
    descriptor.blobKind,
    `${descriptor.key}.${descriptor.sha256}.${descriptor.byteLength}.part`
  )
}
