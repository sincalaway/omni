/** Expose fenced-source checks/release through the cutover port; conversion owns terminal assessment, export and fence acquisition. */
import type { OmnidMigrationSourceKind } from '../../../../shared/omnid-migration/omnid-migration-source-kind'
import type {
  OmnidMigrationCatalogPayload,
  OmnidMigrationManifest
} from '../../../../shared/omnid-migration/omnid-migration-manifest'
import type { OmnidMigrationSourceCutover } from '../../../../shared/omnid-migration/omnid-migration-source-cutover'
import type {
  OmnidMigrationExportedBlob,
  OmnidMigrationManifestExportOptions
} from '../../../persistence/migrating-omnid-catalog/source/catalog/omnid-migration-manifest-export'
import type {
  OmnidMigrationFenceResult,
  OmnidMigrationFenceState
} from '../../../ssh/migration-source/omnid-migration-source-fence'
import type { OmnidMigrationTerminalVerdict } from '../../../ssh/migration-source/omnid-migration-terminal-gate'

export type OmnidMigrationSourceCutoverPort = {
  /** Before every stage and commit; throws unless the fenced source still matches the journal.
   * Returns the bytes of the blobs its manifest names, which that match proves are the journaled ones. */
  verifyFence: (cutover: OmnidMigrationSourceCutover) => OmnidMigrationExportedBlob[]
  /** Drops the fence, then the journal; only on proof the destination holds nothing. */
  releaseFence: (cutover: OmnidMigrationSourceCutover) => Promise<void>
}

type OmnidMigrationFenceAcquireArgs = {
  destinationEnvironmentId: string
  destinationName: string
  terminalProof: OmnidMigrationTerminalVerdict
  now?: () => Date
  signal?: AbortSignal
}

export type OmnidMigrationSource = OmnidMigrationSourceCutoverPort & {
  readonly kind: OmnidMigrationSourceKind
  readonly journalKey: string
  collectCatalog: () => OmnidMigrationCatalogPayload
  /** Rewrite paths before signing; export must not mutate source. */
  exportManifest: (options?: OmnidMigrationManifestExportOptions) => OmnidMigrationManifest
  /** Before the fence. Loss of contact is `unverifiable`, never `exited`. */
  assessTerminals: () => Promise<OmnidMigrationTerminalVerdict>
  retireProvenExitedTerminals: (proof: OmnidMigrationTerminalVerdict) => void
  /** Throws when the journal cannot be read: an unreadable record keeps the source fenced. */
  resolveFence: () => OmnidMigrationFenceState
  /** Journal, then fence, then flush, then the terminal re-check under the fence. */
  acquireFence: (args: OmnidMigrationFenceAcquireArgs) => Promise<OmnidMigrationFenceResult>
}
