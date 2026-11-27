/** Journal only additions made after conversion to the same server; retain the full journal chain and source rows. Stage conflicts leave the changed mark and source intact; uncertain outcomes keep the journal for resume. */
import {
  OMNID_MIGRATION_SOURCE_CUTOVER_VERSION,
  type OmnidMigrationSourceCutover
} from '../../../../shared/omnid-migration/omnid-migration-source-cutover'
import type { OmnidDeltaMoveResult } from '../../../../shared/remote-runtime/omnid-lifecycle/omnid-managed-runtime'
import { recordManagedOmnidMigration } from '../../../../shared/remote-runtime/host-store/runtime-environment-managed-omnid-store'
import type { KnownRuntimeEnvironment } from '../../../../shared/remote-runtime/host-catalog/runtime-environments'
import type { SshTarget } from '../../../../shared/remote-runtime/ssh/ssh-types'
import type { Store } from '../../../persistence/loading-store/store'
import {
  abortOmnidMigrationCutover,
  commitOmnidMigrationDestination,
  type OmnidMigrationCutoverContext,
  type OmnidMigrationDestinationCatalog
} from './omnid-migration-cutover-coordinator'
import {
  findOmnidMigrationSourceCutoverForTarget,
  listOmnidMigrationCutoverChainForTarget,
  removeOmnidMigrationSourceCutover,
  writeOmnidMigrationSourceCutover
} from '../../../persistence/migrating-omnid-catalog/cutover-journals/omnid-migration-cutover-journal'
import {
  committedOmnidMigrationChain,
  omnidDeltaSourceStore,
  planOmnidDeltaMove,
  unfinishedOmnidDelta,
  type OmnidDeltaMovePlan
} from './omnid-migration-delta-plan'
import { assertOmnidMigrationRequestFits } from '../catalog/omnid-migration-request-budget'
import { retainOmnidMigrationSource } from '../../../persistence/migrating-omnid-catalog/retained-source/omnid-migration-source-retention'
import {
  assessOmnidMigrationTerminals,
  type OmnidMigrationTerminalVerdict,
  retireProvenExitedLeases,
  type CensusHostRelayTerminals
} from '../../../ssh/migration-source/omnid-migration-terminal-gate'
import {
  currentOmnidSourceFingerprint,
  omnidCatalogFingerprint,
  unmovedOmnidSourceRows,
  withKeptOmnidSourceRows
} from '../../../persistence/migrating-omnid-catalog/retained-source/omnid-retained-source'
import { collectOmnidMigrationSourceCatalog } from '../../../persistence/migrating-omnid-catalog/source/catalog/omnid-source-catalog'
import type { SshTargetOmnidClaims } from '../../../ssh/targets/ssh-target-omnid-claims'
import { omnidMigrationRefusalReason } from './omnid-migration-refusal-reason'
import { errorMessage } from '../../../../shared/errors/error-message'

type OmnidDeltaMoveArgs = {
  userDataPath: string
  store: Store
  claims: SshTargetOmnidClaims
  target: SshTarget
  environment: KnownRuntimeEnvironment
  /** Build the destination after opening its tunnel: re-pairing during open can replace commit credentials. */
  connectDestination: () => Promise<OmnidMigrationDestinationCatalog>
  /** Host census proves exit or identifies terminals preserved by the legacy bridge. */
  censusHost?: CensusHostRelayTerminals | null
  /** Serialize journal-through-commit with all other lifecycle changes to this host. */
  runTargetLifecycle: <T>(targetId: string, operation: () => Promise<T>) => Promise<T>
  now?: () => Date
}

export async function runOmnidDeltaMove(args: OmnidDeltaMoveArgs): Promise<OmnidDeltaMoveResult> {
  const { userDataPath, store, target } = args
  const now = args.now ?? (() => new Date())
  const plan = planOmnidDeltaMove(userDataPath, store, target, { now })
  // Capture baseline with the manifest before awaiting so both describe the same source.
  const planned = currentOmnidSourceFingerprint(store, target)
  if (!plan.resumes && plan.added.length === 0) {
    return refuse('omnid_delta_nothing_new', 'An older build added nothing new to move.')
  }
  if (plan.blockers.length > 0) {
    return {
      ...refuse('omnid_migration_preflight_blocked', omnidMigrationRefusalReason(plan.blockers)),
      blockers: plan.blockers
    }
  }
  if (!plan.resumes) {
    // Reject before journaling or an unsendable delta could pin the fence permanently.
    assertOmnidMigrationRequestFits({ manifest: plan.manifest })
  }
  const terminals = await assessOmnidMigrationTerminals(store, target.id, args.censusHost)
  if (terminals.verdict !== 'exited' && terminals.verdict !== 'bridged') {
    return refuse('omnid_migration_terminals', terminals.reason)
  }
  const settled: SettledTerminals = terminals
  retireProvenExitedLeases(store, target.id, terminals)
  return args.runTargetLifecycle(target.id, async () => {
    // Another move may have journaled or finished while waiting for the lifecycle lock.
    const changedAt = store.getSshTarget(target.id)?.omnidFence?.sourceChangedAt
    const head = findOmnidMigrationSourceCutoverForTarget(userDataPath, target.id)
    if (!changedAt || head?.migrationId !== (plan.resumes ?? plan.head).migrationId) {
      return refuse('omnid_delta_superseded', 'Another move of this host ran first.')
    }
    // Source remains writable before fencing; edits during census must not silently become the manifest's baseline.
    if (!plan.resumes && planned !== currentOmnidSourceFingerprint(store, target)) {
      return refuse(
        'omnid_delta_source_changed',
        'This host changed while the move was starting. Try the move again.'
      )
    }
    const cutover = plan.resumes ?? journalDelta(args, plan, planned, settled, now)
    return commitDelta(args, plan, cutover, changedAt, now)
  })
}

type SettledTerminals = Extract<OmnidMigrationTerminalVerdict, { verdict: 'exited' | 'bridged' }>

function journalDelta(
  args: OmnidDeltaMoveArgs,
  plan: OmnidDeltaMovePlan,
  planned: string,
  terminals: SettledTerminals,
  now: () => Date
): OmnidMigrationSourceCutover {
  const timestamp = now().toISOString()
  const cutover: OmnidMigrationSourceCutover = {
    version: OMNID_MIGRATION_SOURCE_CUTOVER_VERSION,
    migrationId: plan.manifest.migrationId,
    phase: 'source-fenced',
    startedAt: timestamp,
    updatedAt: timestamp,
    destinationEnvironmentId: plan.environmentId,
    destinationName: plan.head.destinationName,
    sshTargetId: args.target.id,
    sshTargetGeneration: plan.head.sshTargetGeneration,
    manifestSha256: plan.manifest.manifestSha256,
    provenPtyIds: terminals.verdict === 'exited' ? terminals.provenPtyIds : [],
    // COMPAT(legacy-relay-bridge): a move leaves relay terminals running for the bridge too.
    ...(terminals.verdict === 'bridged' ? { bridgedPtyIds: terminals.bridgedPtyIds } : {}),
    supersedesMigrationId: plan.head.migrationId,
    // Retained rows must match the whole source captured with this manifest.
    sourceBaselineFingerprint: planned,
    manifest: plan.manifest
  }
  writeOmnidMigrationSourceCutover(args.userDataPath, cutover)
  return cutover
}

async function commitDelta(
  args: OmnidDeltaMoveArgs,
  plan: OmnidDeltaMovePlan,
  cutover: OmnidMigrationSourceCutover,
  changedAt: string,
  now: () => Date
): Promise<OmnidDeltaMoveResult> {
  const { userDataPath, store, target } = args
  // Clear the changed mark and freeze source for the move.
  store.updateSshTarget(target.id, { omnidFence: { environmentId: plan.environmentId } })
  await args.claims.flush()
  // Record before any new/resumed commit so rollback cannot cross the migration.
  await recordManagedOmnidMigration(userDataPath, plan.environmentId, now().toISOString())
  let destination: OmnidMigrationDestinationCatalog
  try {
    destination = await args.connectDestination()
  } catch (error) {
    // No request reached the server; keep the journal for later resume.
    await restoreChangedMark(args, cutover, changedAt)
    throw error
  }
  const context: OmnidMigrationCutoverContext = {
    userDataPath,
    store: plan.source,
    freshSource: () => omnidDeltaSourceStore(store, target, plan.moved, cutover.manifest),
    claims: args.claims,
    destination,
    now
  }
  try {
    const committed = await commitOmnidMigrationDestination(context, cutover.migrationId)
    if (committed.phase !== 'destination-committed' && committed.phase !== 'source-retired') {
      throw new Error(`omnid_migration_commit_not_proven:${committed.phase}`)
    }
  } catch (error) {
    const released = await releaseUncommittedDelta(args, context, cutover, changedAt)
    if (released === 'released') {
      return refuse('omnid_delta_refused_by_server', errorMessage(error))
    }
    if (released === 'kept') {
      throw error
    }
  }
  await retainOmnidMigrationSource(userDataPath, cutover.migrationId, store, now)
  return { outcome: 'moved', migrationId: cutover.migrationId }
}

/** Release only on proven destination absence; otherwise retain journal for resume. Restore the host's changed mark either way. */
async function releaseUncommittedDelta(
  args: OmnidDeltaMoveArgs,
  context: OmnidMigrationCutoverContext,
  cutover: OmnidMigrationSourceCutover,
  changedAt: string
): Promise<'released' | 'committed' | 'kept'> {
  const restoreMark = (): Promise<void> => restoreChangedMark(args, cutover, changedAt)
  try {
    const result = await abortOmnidMigrationCutover(context, cutover.migrationId, async () => {
      // Restore the mark first so a crash during journal removal leaves a resumable marked host.
      await restoreMark()
      removeOmnidMigrationSourceCutover(args.userDataPath, cutover.migrationId)
    })
    return result.outcome === 'released' ? 'released' : 'committed'
  } catch {
    await restoreMark()
    return 'kept'
  }
}

async function restoreChangedMark(
  args: Pick<OmnidDeltaMoveArgs, 'store' | 'claims'>,
  cutover: OmnidMigrationSourceCutover,
  changedAt: string
): Promise<void> {
  args.store.updateSshTarget(cutover.sshTargetId, {
    omnidFence: { environmentId: cutover.destinationEnvironmentId, sourceChangedAt: changedAt }
  })
  await args.claims.flush()
}

/** Keep older-build changes only in retained profile rows. */
export async function keepOmnidServerVersion(args: {
  userDataPath: string
  store: Store
  claims: SshTargetOmnidClaims
  target: SshTarget
}): Promise<void> {
  const environmentId = args.target.omnidFence?.environmentId
  const chain = listOmnidMigrationCutoverChainForTarget(args.userDataPath, args.target.id)
  if (unfinishedOmnidDelta(chain)) {
    // Unfinished moves may already have copied rows; only commit/abort can decide.
    throw new Error('omnid_delta_move_unfinished')
  }
  const head = committedOmnidMigrationChain(chain).at(-1)
  if (!environmentId || !args.target.omnidFence?.sourceChangedAt || !head) {
    throw new Error('omnid_delta_not_changed')
  }
  const current = collectOmnidMigrationSourceCatalog(args.store, args.target)
  const unmoved = unmovedOmnidSourceRows(current, committedOmnidMigrationChain(chain))
  writeOmnidMigrationSourceCutover(args.userDataPath, {
    ...withKeptOmnidSourceRows(head, unmoved),
    // Explicit reconcile accepts the current retained source as the new baseline.
    sourceBaselineFingerprint: omnidCatalogFingerprint(current)
  })
  args.store.updateSshTarget(args.target.id, { omnidFence: { environmentId } })
  await args.claims.flush()
}

function refuse(
  code: string,
  reason: string
): Extract<OmnidDeltaMoveResult, { outcome: 'refused' }> {
  return { outcome: 'refused', code, reason }
}
