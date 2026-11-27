/** Persist journals in owner-only profile sidecars: older profile schemas drop unknown fields but retain fences, so an in-profile journal could vanish on downgrade. Unreadable journals fail closed. */
import {
  MAX_OMNID_MIGRATION_SOURCE_CUTOVERS,
  isRetainedOmnidMigrationSourceCutover,
  parseOmnidMigrationSourceCutover,
  type OmnidMigrationSourceCutover
} from '../../../../shared/omnid-migration/omnid-migration-source-cutover'
import {
  createMigrationJournalDirectory,
  orderMigrationJournalChain
} from './migration-journal-directory'

class OmnidMigrationCutoverJournalUnreadableError extends Error {
  constructor(detail: string) {
    super(`The migration journal cannot be read, so the SSH host stays fenced: ${detail}`)
    this.name = 'OmnidMigrationCutoverJournalUnreadableError'
  }
}

type JournalChangeListener = (userDataPath: string) => void
let journalChangeListener: JournalChangeListener | null = null

export function setOmnidMigrationJournalChangeListener(
  listener: JournalChangeListener | null
): void {
  journalChangeListener = listener
}

const journals = createMigrationJournalDirectory({
  directoryName: 'omnid-migration-cutovers',
  // A manifest carries catalog rows and dormant session state, never scrollback bytes.
  maxFileBytes: 16 * 1024 * 1024,
  parse: parseOmnidMigrationSourceCutover,
  unreadable: (detail) => new OmnidMigrationCutoverJournalUnreadableError(detail),
  onChange: (userDataPath) => journalChangeListener?.(userDataPath)
})

export function omnidMigrationCutoverJournalDirectory(userDataPath: string): string {
  return journals.directory(userDataPath)
}

/** Never skip an unreadable or untrusted journal. */
export function listOmnidMigrationSourceCutovers(
  userDataPath: string
): OmnidMigrationSourceCutover[] {
  return journals.list(userDataPath)
}

export function findOmnidMigrationSourceCutoverForTarget(
  userDataPath: string,
  sshTargetId: string
): OmnidMigrationSourceCutover | null {
  const chain = listOmnidMigrationCutoverChainForTarget(userDataPath, sshTargetId)
  return chain.at(-1) ?? null
}

/** Oldest first; throws unless the target's journals form one chain of delta moves. */
export function listOmnidMigrationCutoverChainForTarget(
  userDataPath: string,
  sshTargetId: string
): OmnidMigrationSourceCutover[] {
  const matches = listOmnidMigrationSourceCutovers(userDataPath).filter(
    (cutover) => cutover.sshTargetId === sshTargetId
  )
  return orderMigrationJournalChain(
    matches,
    (detail) => new OmnidMigrationCutoverJournalUnreadableError(detail),
    `SSH target ${sshTargetId}`
  )
}

/** Flush before returning so later fence writes always have a durable journal. */
export function writeOmnidMigrationSourceCutover(
  userDataPath: string,
  cutover: OmnidMigrationSourceCutover
): void {
  const parsed = parseOmnidMigrationSourceCutover(cutover)
  const existing = listOmnidMigrationSourceCutovers(userDataPath)
  // Finished retained cutovers can wait two releases; only in-flight journals count toward the bound.
  const inFlight = existing.filter(
    (entry) => entry.phase !== 'source-retired' && !isRetainedOmnidMigrationSourceCutover(entry)
  )
  if (
    !existing.some((entry) => entry.migrationId === parsed.migrationId) &&
    inFlight.length >= MAX_OMNID_MIGRATION_SOURCE_CUTOVERS
  ) {
    throw new Error('omnid_migration_cutover_capacity_exceeded')
  }
  journals.write(userDataPath, parsed)
}

export function removeOmnidMigrationSourceCutover(userDataPath: string, migrationId: string): void {
  journals.remove(userDataPath, migrationId)
}

export function removeOmnidMigrationJournalsForDestination(
  userDataPath: string,
  sshTargetId: string,
  environmentId: string
): void {
  for (const cutover of listOmnidMigrationSourceCutovers(userDataPath)) {
    if (cutover.sshTargetId === sshTargetId && cutover.destinationEnvironmentId === environmentId) {
      removeOmnidMigrationSourceCutover(userDataPath, cutover.migrationId)
    }
  }
}
