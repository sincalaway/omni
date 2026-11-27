import { parseOmnidMigrationCatalogReferenceAbortResult } from '../../../../shared/omnid-migration/omnid-migration-catalog-state'
import type {
  OmnidMigrationCatalogReference,
  OmnidMigrationCatalogReferenceAbortResult
} from '../../../../shared/omnid-migration/omnid-migration-manifest'
import { OMNID_MIGRATION_CATALOG_ABORT_BY_REFERENCE_RUNTIME_CAPABILITY } from '../../../../shared/remote-runtime/protocol/omnid-runtime-capabilities'
import { parsePairingCode } from '../../../../shared/remote-runtime/pairing/pairing'
import type { RuntimeRpcResponse } from '../../../../shared/remote-runtime/rpc/runtime-rpc-envelope'
import {
  OMNID_MIGRATION_DESTINATION_UNSUPPORTED,
  sendSupportedMigrationRequest,
  type CatalogRequestOptions
} from './omnid-migration-request'

/** Unlike migration-unsupported, this refusal cannot prove no earlier stage exists. */
export const OMNID_MIGRATION_DESTINATION_ABORT_BY_REFERENCE_UNSUPPORTED =
  'omnid_migration_destination_abort_by_reference_unsupported:Update Omni on this host to cancel this move.'

/** Abort by manifest identity when the full request cannot fit the sealed frame. */
export async function abortRemoteOmnidMigrationCatalogByReference(
  pairingCode: string,
  manifest: OmnidMigrationCatalogReference,
  options: CatalogRequestOptions = {}
): Promise<OmnidMigrationCatalogReferenceAbortResult> {
  const pairing = parsePairingCode(pairingCode)
  if (!pairing) {
    throw new Error('omnid_migration_pairing_code_invalid')
  }
  let supportsReference = false
  let response: RuntimeRpcResponse<unknown>
  try {
    response = await sendSupportedMigrationRequest(
      pairing,
      'omnid.migration.abortCatalogByReference',
      { migrationId: manifest.migrationId, manifestSha256: manifest.manifestSha256 },
      options,
      false,
      null,
      (capabilities) => {
        supportsReference = capabilities.includes(
          OMNID_MIGRATION_CATALOG_ABORT_BY_REFERENCE_RUNTIME_CAPABILITY
        )
        if (!supportsReference) {
          throw new Error(OMNID_MIGRATION_DESTINATION_ABORT_BY_REFERENCE_UNSUPPORTED)
        }
      }
    )
  } catch (error) {
    // A missing method on a host that advertised it proves nothing about what it staged.
    if (
      supportsReference &&
      error instanceof Error &&
      error.message === OMNID_MIGRATION_DESTINATION_UNSUPPORTED
    ) {
      throw new Error(OMNID_MIGRATION_DESTINATION_ABORT_BY_REFERENCE_UNSUPPORTED)
    }
    throw error
  }
  if (!response.ok) {
    throw new Error(`omnid_migration_abort_failed:${response.error.message}`)
  }
  return parseOmnidMigrationCatalogReferenceAbortResult(response.result, manifest)
}
