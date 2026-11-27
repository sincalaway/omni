/** Finished automation runs travel as one blob; the signed manifest carries only its digest, so run
 * history never bounds the manifest. Format changes require a new capability. */
import type { AutomationRun } from '../automations/history/automation-run'
import type { OmnidMigrationBlobDescriptor } from './omnid-migration-blob-transfer'
import {
  serializeOmnidMigrationValue,
  type OmnidMigrationAutomationRunHistoryRef,
  type OmnidMigrationManifest
} from './omnid-migration-manifest'
import { parseOmnidMigrationCatalogPayload } from './omnid-migration-manifest-validation'
import { requiredRecord } from './omnid-migration-dormant-value-validation'

const OMNID_MIGRATION_AUTOMATION_RUN_HISTORY_VERSION = 1

/** Canonical, so a re-export of an unchanged source reproduces the journaled digest. */
export function serializeOmnidMigrationAutomationRunHistory(
  runs: readonly AutomationRun[]
): string {
  return serializeOmnidMigrationValue({
    version: OMNID_MIGRATION_AUTOMATION_RUN_HISTORY_VERSION,
    runs
  })
}

export function omnidMigrationAutomationRunHistoryBlob(
  ref: OmnidMigrationAutomationRunHistoryRef
): OmnidMigrationBlobDescriptor {
  return { blobKind: 'automation-run-history', key: 'migration', ...ref }
}

/** Blobs the manifest itself names; its commit is refused until they are staged. */
export function omnidMigrationManifestBlobs(
  manifest: Pick<OmnidMigrationManifest, 'payload'>
): OmnidMigrationBlobDescriptor[] {
  const ref = manifest.payload.dormantState?.automationRunHistory
  return ref ? [omnidMigrationAutomationRunHistoryBlob(ref)] : []
}

/** The manifest with its runs inline, validated against its own catalog as inline runs would be. */
export function withOmnidMigrationAutomationRunHistory<
  T extends Pick<OmnidMigrationManifest, 'payload'>
>(manifest: T, text: string): T {
  let document: unknown
  try {
    document = JSON.parse(text)
  } catch {
    throw new Error('omnid_migration_automation_run_history_invalid')
  }
  const record = requiredRecord(document, 'omnid_migration_automation_run_history_invalid')
  if (record.version !== OMNID_MIGRATION_AUTOMATION_RUN_HISTORY_VERSION) {
    throw new Error('omnid_migration_automation_run_history_version_unsupported')
  }
  const { automationRunHistory: _ref, ...dormantState } = manifest.payload.dormantState ?? {}
  return {
    ...manifest,
    payload: parseOmnidMigrationCatalogPayload({
      ...manifest.payload,
      dormantState: { ...dormantState, automationRuns: record.runs }
    })
  }
}
