/** Check every blob kind against destination capabilities before uploading. Resume from staged offsets and confirm lost acknowledgements by re-reading state; never assume delivery or silently omit unsupported data. */
import {
  OMNID_MIGRATION_BLOB_CHUNK_BYTES,
  type OmnidMigrationBlobChunkRequest,
  type OmnidMigrationBlobChunkResult,
  type OmnidMigrationBlobDescriptor,
  assertOmnidMigrationBlobSet,
  findUnsupportedMigrationBlobKind,
  omnidMigrationBlobIdentity,
  omnidMigrationBlobKindUnsupportedBlocker,
  sameOmnidMigrationBlob
} from '../../../../shared/omnid-migration/omnid-migration-blob-transfer'
import type {
  OmnidMigrationCatalogState,
  OmnidMigrationManifest
} from '../../../../shared/omnid-migration/omnid-migration-manifest'

export type OmnidMigrationBlobSource = {
  /** Return the descriptor's exact hashed bytes at offset, up to maxBytes. */
  readChunk: (
    descriptor: OmnidMigrationBlobDescriptor,
    offset: number,
    maxBytes: number
  ) => Promise<Buffer>
}

export type OmnidMigrationBlobDestination = {
  readCapabilities: () => Promise<readonly string[]>
  readState: (manifest: OmnidMigrationManifest) => Promise<OmnidMigrationCatalogState>
  stageChunk: (request: OmnidMigrationBlobChunkRequest) => Promise<OmnidMigrationBlobChunkResult>
}

/** Serve exported bytes, refusing any descriptor they were not exported as. */
export function exportedOmnidMigrationBlobSource(
  blobs: readonly { descriptor: OmnidMigrationBlobDescriptor; bytes: Buffer }[]
): OmnidMigrationBlobSource {
  return {
    readChunk: async (descriptor, offset, maxBytes) => {
      const blob = blobs.find((entry) => sameOmnidMigrationBlob(entry.descriptor, descriptor))
      if (!blob) {
        throw new Error(`omnid_migration_source_blob_changed:${descriptor.blobKind}`)
      }
      return blob.bytes.subarray(offset, offset + maxBytes)
    }
  }
}

type OmnidMigrationBlobTransfer = {
  source: OmnidMigrationBlobSource
  manifest: OmnidMigrationManifest
  blobs: readonly OmnidMigrationBlobDescriptor[]
  destination: OmnidMigrationBlobDestination
}

type StagedCatalogState = Extract<OmnidMigrationCatalogState, { state: 'staged' }>

export async function transferOmnidMigrationBlobs(
  transfer: OmnidMigrationBlobTransfer
): Promise<void> {
  if (transfer.blobs.length === 0) {
    return
  }
  assertOmnidMigrationBlobSet(transfer.blobs)
  const unsupported = findUnsupportedMigrationBlobKind(
    transfer.blobs,
    await transfer.destination.readCapabilities()
  )
  if (unsupported) {
    throw new Error(omnidMigrationBlobKindUnsupportedBlocker(unsupported))
  }
  const offsets = receivedOffsets(transfer, await readStagedState(transfer))
  for (const blob of transfer.blobs) {
    let offset = offsets.get(omnidMigrationBlobIdentity(blob)) ?? 0
    while (offset < blob.byteLength) {
      const bytes = await transfer.source.readChunk(
        blob,
        offset,
        Math.min(OMNID_MIGRATION_BLOB_CHUNK_BYTES, blob.byteLength - offset)
      )
      if (
        bytes.length === 0 ||
        bytes.length > OMNID_MIGRATION_BLOB_CHUNK_BYTES ||
        offset + bytes.length > blob.byteLength
      ) {
        throw new Error(`omnid_migration_source_blob_changed:${blob.blobKind}`)
      }
      const request: OmnidMigrationBlobChunkRequest = {
        migrationId: transfer.manifest.migrationId,
        manifestSha256: transfer.manifest.manifestSha256,
        blob: { ...blob },
        offset,
        bytesBase64: bytes.toString('base64')
      }
      offset = await stageChunkWithRecovery(transfer, request, offset + bytes.length)
    }
  }
  assertAllReceived(transfer, await readStagedState(transfer))
}

async function readStagedState(transfer: OmnidMigrationBlobTransfer): Promise<StagedCatalogState> {
  const state = await transfer.destination.readState(transfer.manifest)
  if (state.state !== 'staged') {
    throw new Error('omnid_migration_blob_catalog_not_staged')
  }
  return state
}

function receivedOffsets(
  transfer: OmnidMigrationBlobTransfer,
  state: StagedCatalogState
): Map<string, number> {
  const wanted = new Map(transfer.blobs.map((blob) => [omnidMigrationBlobIdentity(blob), blob]))
  const offsets = new Map<string, number>()
  for (const upload of state.blobUploads ?? []) {
    const blob = wanted.get(omnidMigrationBlobIdentity(upload))
    // A reused key with different bytes is another capture; restaging would mix them.
    if (!blob || !sameOmnidMigrationBlob(blob, upload)) {
      throw new Error(`omnid_migration_blob_descriptor_conflict:${upload.blobKind}`)
    }
    offsets.set(omnidMigrationBlobIdentity(upload), upload.receivedBytes)
  }
  return offsets
}

function assertAllReceived(transfer: OmnidMigrationBlobTransfer, state: StagedCatalogState): void {
  const received = receivedOffsets(transfer, state)
  for (const blob of transfer.blobs) {
    if (received.get(omnidMigrationBlobIdentity(blob)) !== blob.byteLength) {
      throw new Error(`omnid_migration_blob_transfer_incomplete:${blob.blobKind}`)
    }
  }
}

async function stageChunkWithRecovery(
  transfer: OmnidMigrationBlobTransfer,
  request: OmnidMigrationBlobChunkRequest,
  expectedOffset: number
): Promise<number> {
  try {
    const result = await transfer.destination.stageChunk(request)
    if (result.receivedBytes !== expectedOffset) {
      throw new Error('omnid_migration_blob_ack_invalid')
    }
    return result.receivedBytes
  } catch (error) {
    try {
      const observed = await transfer.destination.readState(transfer.manifest)
      const received =
        observed.state === 'staged'
          ? observed.blobUploads?.find(
              (entry) =>
                omnidMigrationBlobIdentity(entry) === omnidMigrationBlobIdentity(request.blob)
            )?.receivedBytes
          : undefined
      if (received === expectedOffset) {
        return received
      }
    } catch {
      // Unverifiable chunks retain the original failure.
    }
    throw error
  }
}
