import { parseOmnidMigrationSnapshotChunkResult } from '../../../../shared/omnid-migration/omnid-migration-scrollback'
import type {
  OmnidMigrationSnapshotChunkRequest,
  OmnidMigrationSnapshotChunkResult
} from '../../../../shared/omnid-migration/omnid-migration-scrollback'

import {
  findUnsupportedMigrationBlobKind,
  omnidMigrationBlobKindUnsupportedBlocker,
  parseOmnidMigrationBlobChunkResult
} from '../../../../shared/omnid-migration/omnid-migration-blob-transfer'

import type {
  OmnidMigrationBlobChunkRequest,
  OmnidMigrationBlobChunkResult
} from '../../../../shared/omnid-migration/omnid-migration-blob-transfer'

import { parsePairingCode } from '../../../../shared/remote-runtime/pairing/pairing'
import type { CatalogRequestOptions } from '../catalog/omnid-migration-request'
import { sendSupportedMigrationRequest } from '../catalog/omnid-migration-request'

export async function stageRemoteOmnidMigrationSnapshotChunk(
  pairingCode: string,
  request: OmnidMigrationSnapshotChunkRequest,
  options: CatalogRequestOptions = {}
): Promise<OmnidMigrationSnapshotChunkResult> {
  const pairing = parsePairingCode(pairingCode)
  if (!pairing) {
    throw new Error('omnid_migration_pairing_code_invalid')
  }
  const response = await sendSupportedMigrationRequest(
    pairing,
    'omnid.migration.stageSnapshotChunk',
    request,
    options
  )
  if (!response.ok) {
    throw new Error(`omnid_migration_snapshot_failed:${response.error.message}`)
  }
  return parseOmnidMigrationSnapshotChunkResult(response.result, request)
}

export async function stageRemoteOmnidMigrationBlobChunk(
  pairingCode: string,
  request: OmnidMigrationBlobChunkRequest,
  options: CatalogRequestOptions = {}
): Promise<OmnidMigrationBlobChunkResult> {
  const pairing = parsePairingCode(pairingCode)
  if (!pairing) {
    throw new Error('omnid_migration_pairing_code_invalid')
  }
  const response = await sendSupportedMigrationRequest(
    pairing,
    'omnid.migration.stageBlobChunk',
    request,
    options,
    false,
    null,
    // Recheck every request so a downgraded destination cannot stage an unsupported blob kind.
    (capabilities) => {
      const unsupported = findUnsupportedMigrationBlobKind([request.blob], capabilities)
      if (unsupported) {
        throw new Error(omnidMigrationBlobKindUnsupportedBlocker(unsupported))
      }
    }
  )
  if (!response.ok) {
    throw new Error(`omnid_migration_blob_failed:${response.error.message}`)
  }
  return parseOmnidMigrationBlobChunkResult(response.result, request)
}
