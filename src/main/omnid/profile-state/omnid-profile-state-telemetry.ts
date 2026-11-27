import type { ProfileStateStorageClassification } from '../../persistence/profile-state/database/profile-state-storage-classification'

/** Exclude paths, profile IDs and serialized state from fleet telemetry. */
export type OmnidProfileStateAuthoritySelection = {
  backend: 'sqlite'
  classification: ProfileStateStorageClassification
  authority_mode: 'sqlite-established'
  runtime: 'omnid'
  migrated: boolean
}

type OmnidProfileStateTelemetrySink = (line: string) => void

export function formatOmnidProfileStateAuthoritySelected(
  selection: OmnidProfileStateAuthoritySelection
): string {
  // Select fields explicitly so structural typing cannot leak extra runtime data.
  return `[omnid-telemetry] ${JSON.stringify({
    event: 'profile_state_authority_selected',
    backend: selection.backend,
    classification: selection.classification,
    authority_mode: selection.authority_mode,
    runtime: selection.runtime,
    migrated: selection.migrated
  })}`
}

/** Use stderr without desktop dependencies; telemetry failures must not block serving. */
export function emitOmnidProfileStateAuthoritySelected(
  selection: OmnidProfileStateAuthoritySelection,
  sink: OmnidProfileStateTelemetrySink = (line) => console.error(line)
): void {
  try {
    sink(formatOmnidProfileStateAuthoritySelected(selection))
  } catch {}
}
