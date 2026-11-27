/** Legacy SSH omits source.kind to preserve signed bytes/digests. Other kinds must set kind and omit sshTargetId:
 * older destinations strip unknown fields, then fail parsing instead of importing a non-SSH source as SSH. */
import type {
  OmnidMigrationLocalWslManifestSource,
  OmnidMigrationManifestSource,
  OmnidMigrationSshManifestSource
} from './omnid-migration-manifest'
import { OMNID_MIGRATION_LOCAL_WSL_SOURCE_RUNTIME_CAPABILITY } from '../remote-runtime/protocol/omnid-runtime-capabilities'

export const OMNID_MIGRATION_SSH_RELAY_SOURCE_KIND = 'ssh-relay' as const

/** Non-SSH kinds and the destination capability that proves a destination parses each one. */
export const OMNID_MIGRATION_SOURCE_KIND_CAPABILITIES = {
  'local-wsl': OMNID_MIGRATION_LOCAL_WSL_SOURCE_RUNTIME_CAPABILITY
} as const

export type OmnidMigrationNonSshSourceKind = keyof typeof OMNID_MIGRATION_SOURCE_KIND_CAPABILITIES
export type OmnidMigrationSourceKind =
  | typeof OMNID_MIGRATION_SSH_RELAY_SOURCE_KIND
  | OmnidMigrationNonSshSourceKind

export const OMNID_MIGRATION_SOURCE_KIND_UNKNOWN = 'omnid_migration_source_kind_unknown'

/** A manifest source as it travels: this build may not know every field a newer peer signed. */
export type OmnidMigrationWireSource = Readonly<Record<string, unknown>>

export function omnidMigrationManifestSourceKind(
  source: OmnidMigrationWireSource
): OmnidMigrationSourceKind {
  if (source.kind === undefined) {
    return OMNID_MIGRATION_SSH_RELAY_SOURCE_KIND
  }
  // An explicit 'ssh-relay' is refused too: SSH has exactly one encoding, so one digest.
  if (isNonSshSourceKind(source.kind)) {
    return source.kind
  }
  throw new Error(OMNID_MIGRATION_SOURCE_KIND_UNKNOWN)
}

function isNonSshSourceKind(kind: unknown): kind is OmnidMigrationNonSshSourceKind {
  return typeof kind === 'string' && Object.hasOwn(OMNID_MIGRATION_SOURCE_KIND_CAPABILITIES, kind)
}

/** The capability a destination must advertise before it may see this source; null for SSH. */
export function requiredOmnidMigrationSourceCapability(
  source: OmnidMigrationWireSource
): string | null {
  const kind = omnidMigrationManifestSourceKind(source)
  return kind === OMNID_MIGRATION_SSH_RELAY_SOURCE_KIND
    ? null
    : OMNID_MIGRATION_SOURCE_KIND_CAPABILITIES[kind]
}

export function isOmnidMigrationLocalWslSource(
  source: OmnidMigrationManifestSource
): source is OmnidMigrationLocalWslManifestSource {
  return 'kind' in source && source.kind === 'local-wsl'
}

/** For the SSH conversion's own steps: a WSL manifest reaching them is a bug, never a fallback. */
export function requireOmnidMigrationSshSource(
  source: OmnidMigrationManifestSource
): OmnidMigrationSshManifestSource {
  if (isOmnidMigrationLocalWslSource(source)) {
    throw new Error('omnid_migration_source_not_ssh')
  }
  return source
}
