import type { OmnidMigrationManifest } from '../../../../shared/omnid-migration/omnid-migration-manifest'
import {
  REMOTE_RUNTIME_MAX_INBOUND_REQUEST_JSON_BYTES,
  REMOTE_RUNTIME_REQUEST_ENVELOPE_RESERVE_BYTES
} from '../../../../shared/remote-runtime/remote-runtime-memory-limits'
import { describeOversizedOmnidMigrationPayload } from './omnid-migration-payload-capacity'

/** The largest catalog-request params that still fit the host's sealed inbound frame. */
export const OMNID_MIGRATION_REQUEST_PARAMS_BUDGET_BYTES =
  REMOTE_RUNTIME_MAX_INBOUND_REQUEST_JSON_BYTES - REMOTE_RUNTIME_REQUEST_ENVELOPE_RESERVE_BYTES

/** Reject oversized manifest requests before fencing: stage/state/full abort would all exceed the sealed frame and close its socket. */
export function assertOmnidMigrationRequestFits(params: {
  manifest: OmnidMigrationManifest
}): void {
  if (!omnidMigrationRequestFits(params)) {
    throw new Error(
      describeOversizedOmnidMigrationPayload(
        params.manifest.payload,
        OMNID_MIGRATION_REQUEST_PARAMS_BUDGET_BYTES
      )
    )
  }
}

export function omnidMigrationRequestFits(params: { manifest: OmnidMigrationManifest }): boolean {
  return (
    Buffer.byteLength(JSON.stringify(params), 'utf8') <= OMNID_MIGRATION_REQUEST_PARAMS_BUDGET_BYTES
  )
}
