import { createHash } from 'node:crypto'
import {
  omnidMigrationManifestHashInput,
  serializeOmnidMigrationValue,
  type OmnidMigrationManifest
} from '../../../shared/omnid-migration/omnid-migration-manifest'

export function computeOmnidMigrationManifestSha256(
  manifest: Omit<OmnidMigrationManifest, 'manifestSha256'>
): string {
  return createHash('sha256').update(omnidMigrationManifestHashInput(manifest)).digest('hex')
}

/** Hash the received manifest: unknown fields from newer peers are part of its signature. */
export function assertOmnidMigrationManifestDigest(manifest: unknown): void {
  if (typeof manifest !== 'object' || manifest === null || Array.isArray(manifest)) {
    throw new Error('omnid_migration_manifest_invalid')
  }
  const unsigned = Object.fromEntries(
    Object.entries(manifest).filter(([key]) => key !== 'manifestSha256')
  )
  const digest = createHash('sha256').update(serializeOmnidMigrationValue(unsigned)).digest('hex')
  if (!('manifestSha256' in manifest) || digest !== manifest.manifestSha256) {
    throw new Error('omnid_migration_manifest_digest_mismatch')
  }
}
