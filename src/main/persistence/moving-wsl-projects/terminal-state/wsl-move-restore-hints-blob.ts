import { createHash } from 'node:crypto'

import {
  type OmnidMigrationBlobDescriptor,
  sameOmnidMigrationBlob
} from '../../../../shared/omnid-migration/omnid-migration-blob-transfer'
import {
  MAX_OMNID_MIGRATION_TERMINAL_RESTORE_HINTS_BYTES,
  OMNID_MIGRATION_TERMINAL_RESTORE_HINTS_KEY,
  OMNID_MIGRATION_TERMINAL_RESTORE_HINTS_VERSION,
  parseOmnidMigrationTerminalRestoreHintsDocument,
  type OmnidMigrationTerminalRestoreHint
} from '../../../../shared/omnid-migration/omnid-migration-terminal-restore-hints'
import type { OmnidMigrationBlobSource } from '../../../managed-server/migration/transfers/omnid-migration-blob-coordinator'

export type WslMoveRestoreHintsBlob = {
  descriptor: OmnidMigrationBlobDescriptor
  bytes: Buffer
  source: OmnidMigrationBlobSource
}

/** Omit the blob when there are no hints. */
export function buildWslMoveRestoreHintsBlob(
  hints: readonly OmnidMigrationTerminalRestoreHint[]
): WslMoveRestoreHintsBlob | null {
  if (hints.length === 0) {
    return null
  }
  // Validate before staging so malformed hints fail while the source still owns the move.
  const document = parseOmnidMigrationTerminalRestoreHintsDocument({
    version: OMNID_MIGRATION_TERMINAL_RESTORE_HINTS_VERSION,
    hints: hints.map((hint) => ({ paneKey: hint.paneKey, cwd: hint.cwd }))
  })
  const bytes = Buffer.from(JSON.stringify(document), 'utf8')
  if (bytes.length > MAX_OMNID_MIGRATION_TERMINAL_RESTORE_HINTS_BYTES) {
    throw new Error('omnid_migration_terminal_restore_hints_too_large')
  }
  const descriptor: OmnidMigrationBlobDescriptor = {
    blobKind: 'terminal-restore-hints',
    key: OMNID_MIGRATION_TERMINAL_RESTORE_HINTS_KEY,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    byteLength: bytes.length
  }
  return {
    descriptor,
    bytes,
    source: {
      readChunk: async (requested, offset, maxBytes) => {
        if (!sameOmnidMigrationBlob(requested, descriptor)) {
          throw new Error(`omnid_migration_source_blob_changed:${requested.blobKind}`)
        }
        return bytes.subarray(offset, offset + maxBytes)
      }
    }
  }
}
