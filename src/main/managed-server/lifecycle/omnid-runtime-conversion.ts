// Resume journaled migrations after lost contact; source rows stay authoritative until proven commit.
// Retain source rows afterwards for downgrade compatibility.
import { randomUUID } from 'node:crypto'
import type { OmnidManagedConversionResult } from '../../../shared/remote-runtime/omnid-lifecycle/omnid-managed-runtime'
import type { OmnidMigrationSourceCutover } from '../../../shared/omnid-migration/omnid-migration-source-cutover'
import { recordManagedOmnidMigration } from '../../../shared/remote-runtime/host-store/runtime-environment-managed-omnid-store'
import { listEnvironments } from '../../../shared/remote-runtime/host-store/runtime-environment-store'
import {
  getOmnidSshDeployment,
  redactRuntimeEnvironment,
  type KnownRuntimeEnvironment
} from '../../../shared/remote-runtime/host-catalog/runtime-environments'
import { runTargetLifecycle } from '../../ipc/ssh/ssh-target-lifecycle-queue'
import { environmentMatchesManagedOmnidCutover } from './omnid-managed-migration-status'
import { requireManagedOmnidInfrastructure } from './omnid-managed-runtime-context'
import { ensureOmnidManagedTunnel } from './omnid-managed-tunnel'
import {
  commitOmnidMigrationDestination,
  type OmnidMigrationDestinationCatalog
} from '../migration/cutover/omnid-migration-cutover-coordinator'
import {
  findOmnidMigrationSourceCutoverForTarget,
  removeOmnidMigrationJournalsForDestination
} from '../../persistence/migrating-omnid-catalog/cutover-journals/omnid-migration-cutover-journal'
import type { SshTarget } from '../../../shared/remote-runtime/ssh/ssh-types'
import type { CensusHostRelayTerminals } from '../../ssh/migration-source/omnid-migration-terminal-gate'
import { createManagedOmnidEnvironment } from './omnid-runtime-deployment'
import { createSshRelayMigrationSource } from '../../ssh/migration-source/omnid-migration-ssh-relay-source'
import {
  leaveBehindClearsOmnidMigrationBlockers,
  onlyLeavableOmnidMigrationBlockers
} from '../../ssh/targets/ssh-target-omnid-preflight'
import { OMNID_MIGRATION_LEAVE_BEHIND_TERMINALS_REASON } from '../../ssh/migration-source/omnid-migration-source-fence'
import type { OmnidMigrationPaneLeasePredicate } from '../../ssh/migration-source/omnid-migration-bridged-panes'
import { retainOmnidMigrationSource } from '../../persistence/migrating-omnid-catalog/retained-source/omnid-migration-source-retention'
import {
  enableMovedOmnidAutomations,
  type EnableServerAutomation
} from '../../persistence/migrating-omnid-catalog/retained-source/omnid-migration-moved-automations'
import {
  linkedOmnidMigrationCutoverPort,
  linkedOmnidMigrationProjects,
  linkServerHeldRepositories
} from '../migration/linking/omnid-migration-repository-link'
import type { OmnidServerRepository } from '../migration/linking/omnid-server-repositories'
import type { OmnidServerFolderCatalog } from '../migration/linking/omnid-server-folder-workspaces'

export type OmnidManagedConversionArgs = {
  sshTargetId: string
  name: string
  censusHost?: ((target: SshTarget) => ReturnType<CensusHostRelayTerminals>) | null
  isBridgedPaneLease?: OmnidMigrationPaneLeasePredicate
  destinationFor: (environment: KnownRuntimeEnvironment) => OmnidMigrationDestinationCatalog
  /** Link matching host paths to existing server projects. */
  serverRepositoriesFor?: (environment: KnownRuntimeEnvironment) => Promise<OmnidServerRepository[]>
  /** Link folder workspaces already present from earlier moves. */
  serverFolderCatalogFor?: (
    environment: KnownRuntimeEnvironment
  ) => Promise<OmnidServerFolderCatalog>
  releaseDirectSession?: (sshTargetId: string) => Promise<void>
  /** Re-enables moved automations that ran on this desktop. */
  serverAutomationEnablerFor?: (environment: KnownRuntimeEnvironment) => EnableServerAutomation
  now?: () => Date
  signal?: AbortSignal
}

export async function convertSshTargetToManagedOmnid(
  userDataPath: string,
  args: OmnidManagedConversionArgs
): Promise<OmnidManagedConversionResult> {
  const fenced = await fenceOrResume(userDataPath, args)
  if ('outcome' in fenced) {
    return fenced
  }
  const deployed = await createManagedOmnidEnvironment(userDataPath, {
    name: fenced.destinationName,
    sshTargetId: fenced.sshTargetId,
    migration: true,
    signal: args.signal
  })
  if (deployed.outcome === 'deferred') {
    return deployed // Retain fence and journal for a later resume.
  }
  const environment = (await listEnvironments(userDataPath)).find(
    (entry) => entry.id === fenced.destinationEnvironmentId
  )
  if (!environment || !environmentMatchesManagedOmnidCutover(environment, fenced)) {
    throw new Error('omnid_migration_destination_environment_mismatch')
  }
  // Record before commit so crashes cannot allow rollback across migrated state.
  await recordManagedOmnidMigration(
    userDataPath,
    environment.id,
    (args.now ?? (() => new Date()))().toISOString()
  )
  // Tunnel repair may replace pairing credentials; use its returned environment for every request.
  const marked = await ensureOmnidManagedTunnel(userDataPath, environment.id)
  const { claims, targetStore } = requireManagedOmnidInfrastructure()
  const store = targetStore.getOmnidMigrationSource()
  const destination = args.destinationFor(marked)
  const serverRepositoriesFor = args.serverRepositoriesFor
  const serverFolderCatalogFor = args.serverFolderCatalogFor
  let linked: Pick<
    OmnidMigrationSourceCutover,
    'linkedRepositoryIds' | 'linkedFolderWorkspaceIds'
  > = {}
  const committed = await runTargetLifecycle(fenced.sshTargetId, async () => {
    const journaled = requireJournaledCutover(userDataPath, fenced)
    const cutover = serverRepositoriesFor
      ? await linkServerHeldRepositories({
          userDataPath,
          store,
          claims,
          cutover: journaled,
          destination,
          serverRepositories: () => serverRepositoriesFor(marked),
          ...(serverFolderCatalogFor
            ? { serverFolderCatalog: () => serverFolderCatalogFor(marked) }
            : {}),
          now: args.now
        })
      : journaled
    linked = cutover
    return commitOmnidMigrationDestination(
      {
        userDataPath,
        store,
        claims,
        source: linkedOmnidMigrationCutoverPort({ userDataPath, store, claims, cutover }),
        destination,
        now: args.now
      },
      cutover.migrationId
    )
  })
  if (committed.phase !== 'destination-committed' && committed.phase !== 'source-retired') {
    throw new Error(`omnid_migration_commit_not_proven:${committed.phase}`)
  }
  let automationsLeftDisabled = 0
  if (committed.phase === 'destination-committed') {
    await retainOmnidMigrationSource(userDataPath, committed.migrationId, store, args.now)
    if (args.serverAutomationEnablerFor) {
      automationsLeftDisabled = await enableMovedOmnidAutomations(
        userDataPath,
        committed.migrationId,
        args.serverAutomationEnablerFor(marked)
      ).catch((error: unknown) => {
        console.warn('[ssh] Could not re-enable moved automations:', error)
        return 0
      })
    }
  }
  const linkedProjects = linkedOmnidMigrationProjects(store, linked)
  return {
    outcome: 'converted',
    environment: redactRuntimeEnvironment(marked),
    migrationId: committed.migrationId,
    ...(linkedProjects.length > 0 ? { linkedProjects } : {}),
    ...(automationsLeftDisabled > 0 ? { automationsLeftDisabled } : {})
  }
}

async function fenceOrResume(
  userDataPath: string,
  args: OmnidManagedConversionArgs
): Promise<
  OmnidMigrationSourceCutover | Extract<OmnidManagedConversionResult, { outcome: 'refused' }>
> {
  const { claims, targetStore } = requireManagedOmnidInfrastructure()
  const target = targetStore.getTarget(args.sshTargetId)
  if (!target) {
    return refuse('unverifiable', 'omnid_migration_target_not_found', 'The SSH host is gone.')
  }
  const store = targetStore.getOmnidMigrationSource()
  const censusHost = args.censusHost
  const source = createSshRelayMigrationSource({
    userDataPath,
    store,
    claims,
    target,
    censusHost: censusHost ? () => censusHost(target) : null,
    isBridgedPaneLease: args.isBridgedPaneLease
  })
  const existing = source.resolveFence()
  if (existing.state === 'fenced') {
    return existing.cutover
  }
  const stale = existing.state === 'stale-journal' ? existing.cutover : null
  if (stale && !(await isRegistered(userDataPath, stale.destinationEnvironmentId))) {
    removeOmnidMigrationJournalsForDestination(
      userDataPath,
      target.id,
      stale.destinationEnvironmentId
    )
  }
  const converted = (await listEnvironments(userDataPath)).some(
    (environment) => getOmnidSshDeployment(environment)?.sshTargetId === target.id
  )
  if (converted) {
    return refuse('live', 'omnid_migration_already_managed', 'Omni already runs on this SSH host.')
  }
  // Source fencing rechecks leases after acquisition.
  const terminalProof = await source.assessTerminals()
  if (terminalProof.verdict === 'live' || terminalProof.verdict === 'unverifiable') {
    return refuse(terminalProof.verdict, 'omnid_migration_terminals', terminalProof.reason)
  }
  source.retireProvenExitedTerminals(terminalProof)
  await args.releaseDirectSession?.(target.id)
  const result = await runTargetLifecycle(target.id, () =>
    source.acquireFence({
      destinationEnvironmentId: randomUUID(),
      destinationName: args.name,
      terminalProof,
      now: args.now,
      signal: args.signal
    })
  )
  if (result.outcome === 'fenced') {
    return result.cutover
  }
  if (result.blockers?.length) {
    // Surface blocked state in logs because connect shows only the summary reason.
    console.warn(
      '[ssh] Conversion refused by:',
      JSON.stringify(
        result.blockers.map((blocker) =>
          'dependencies' in blocker
            ? { code: blocker.code, dependencies: blocker.dependencies }
            : { code: blocker.code }
        )
      )
    )
  }
  const leavable =
    result.blockers &&
    onlyLeavableOmnidMigrationBlockers(result.blockers) &&
    !target.managedServerLeaveBehind
  const canLeaveBehind =
    leavable &&
    leaveBehindClearsOmnidMigrationBlockers(
      store,
      target.id,
      terminalProof.verdict === 'bridged' ? terminalProof.bridgedPtyIds : [],
      args.isBridgedPaneLease
    )
  if (leavable && terminalProof.verdict !== 'exited' && !canLeaveBehind) {
    // Leaving tabs behind would strand terminals still served by the legacy bridge.
    return refuse(
      result.verdict,
      result.code,
      `${result.reason} ${OMNID_MIGRATION_LEAVE_BEHIND_TERMINALS_REASON}`
    )
  }
  return {
    ...refuse(result.verdict, result.code, result.reason),
    // Preview confirmation to avoid offering an export the confirmed path would refuse.
    ...(canLeaveBehind ? { canLeaveBehind: true } : {})
  }
}

function requireJournaledCutover(
  userDataPath: string,
  fenced: OmnidMigrationSourceCutover
): OmnidMigrationSourceCutover {
  const journaled = findOmnidMigrationSourceCutoverForTarget(userDataPath, fenced.sshTargetId)
  if (journaled?.migrationId !== fenced.migrationId) {
    throw new Error('omnid_migration_source_fence_lost')
  }
  return journaled
}

async function isRegistered(userDataPath: string, environmentId: string): Promise<boolean> {
  return (await listEnvironments(userDataPath)).some(
    (environment) => environment.id === environmentId
  )
}

function refuse(
  verdict: 'live' | 'unverifiable',
  code: string,
  reason: string
): Extract<OmnidManagedConversionResult, { outcome: 'refused' }> {
  return { outcome: 'refused', verdict, code, reason }
}
