import {
  omnidMigrationAutomationRunHistoryBlob,
  withOmnidMigrationAutomationRunHistory
} from '../../../../shared/omnid-migration/omnid-migration-automation-run-history'
import type { OmnidMigrationManifest } from '../../../../shared/omnid-migration/omnid-migration-manifest'
import { readOmnidMigrationBlob } from '../blob-transfer/omnid-migration-blob-staging'

/** The manifest signs the history's digest, so its rows import with the catalog or not at all. */
export function withStagedAutomationRunHistory(
  manifest: OmnidMigrationManifest,
  blobRoot: string
): OmnidMigrationManifest {
  const ref = manifest.payload.dormantState?.automationRunHistory
  if (!ref) {
    return manifest
  }
  const descriptor = omnidMigrationAutomationRunHistoryBlob(ref)
  return withOmnidMigrationAutomationRunHistory(
    manifest,
    readOmnidMigrationBlob(manifest, blobRoot, descriptor).toString('utf8')
  )
}
