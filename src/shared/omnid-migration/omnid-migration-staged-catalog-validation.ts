import type { OmnidMigrationStagedCatalog } from './omnid-migration-manifest'
import {
  OMNID_MIGRATION_MANIFEST_VERSION,
  parseOmnidMigrationManifest
} from './omnid-migration-manifest-validation'
import { isRecord } from './omnid-migration-manifest-fields'

export const MAX_OMNID_MIGRATION_STAGED_CATALOGS = 4

export function normalizeOmnidMigrationStagedCatalogs(
  value: unknown
): OmnidMigrationStagedCatalog[] {
  if (!Array.isArray(value)) {
    return []
  }
  const staged: OmnidMigrationStagedCatalog[] = []
  const seen = new Set<string>()
  for (let index = value.length - 1; index >= 0; index--) {
    try {
      const entry = parseStagedCatalog(value[index])
      if (!seen.has(entry.manifest.migrationId)) {
        seen.add(entry.manifest.migrationId)
        staged.push(entry)
        if (staged.length === MAX_OMNID_MIGRATION_STAGED_CATALOGS) {
          break
        }
      }
    } catch {
      // Invalid staging cannot prove fencing; drop it fail-closed.
    }
  }
  // Keep the migration journal runnable in the documented Node 18 rollback slot.
  return staged.reduceRight<OmnidMigrationStagedCatalog[]>((reversed, entry) => {
    reversed.push(entry)
    return reversed
  }, [])
}

function parseStagedCatalog(value: unknown): OmnidMigrationStagedCatalog {
  if (!isRecord(value) || value.version !== OMNID_MIGRATION_MANIFEST_VERSION) {
    throw new Error('omnid_migration_staged_catalog_invalid')
  }
  const stagedAt = typeof value.stagedAt === 'string' ? value.stagedAt : ''
  if (!Number.isFinite(Date.parse(stagedAt))) {
    throw new Error('omnid_migration_staged_at_invalid')
  }
  return {
    version: OMNID_MIGRATION_MANIFEST_VERSION,
    manifest: parseOmnidMigrationManifest(value.manifest),
    stagedAt
  }
}
