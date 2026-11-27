/** Persist journal, fence, then profile flush before remote calls. Crashes may leave a non-authoritative stale journal; a fence without a journal requires destination evidence before release. */
import { randomUUID } from 'node:crypto'
import { getManagedOmnidFenceEnvironmentId } from '../../../shared/remote-runtime/ssh/managed-omnid-ssh-owner'
import type { OmnidMigrationBlocker } from '../../../shared/omnid-migration/omnid-migration-preflight'
import {
  OMNID_MIGRATION_SOURCE_CUTOVER_VERSION,
  type OmnidMigrationSourceCutover
} from '../../../shared/omnid-migration/omnid-migration-source-cutover'
import type { SshTarget } from '../../../shared/remote-runtime/ssh/ssh-types'
import { assertOmnidMigrationRequestFits } from '../../managed-server/migration/catalog/omnid-migration-request-budget'
import { createOmnidMigrationManifest } from '../../persistence/migrating-omnid-catalog/source/catalog/omnid-migration-manifest-export'
import {
  findOmnidMigrationSourceCutoverForTarget,
  removeOmnidMigrationSourceCutover,
  writeOmnidMigrationSourceCutover
} from '../../persistence/migrating-omnid-catalog/cutover-journals/omnid-migration-cutover-journal'
import {
  confirmOmnidMigrationTerminalsUnderFence,
  type OmnidMigrationTerminalVerdict
} from './omnid-migration-terminal-gate'
import type { SshTargetOmnidClaims } from '../targets/ssh-target-omnid-claims'
import {
  isBlockingOmnidMigrationBlocker,
  preflightOmnidMigrationExport,
  type OmnidMigrationPreflightStore
} from '../targets/ssh-target-omnid-preflight'
import { omnidMigrationRefusalReason } from '../../managed-server/migration/cutover/omnid-migration-refusal-reason'
import {
  preservesOmnidMigrationBridgedPanes,
  type OmnidMigrationPaneLeasePredicate
} from './omnid-migration-bridged-panes'

export const OMNID_MIGRATION_LEAVE_BEHIND_TERMINALS = 'omnid_migration_leave_behind_terminals'
export const OMNID_MIGRATION_LEAVE_BEHIND_TERMINALS_REASON =
  'Move anyway needs every terminal on this host closed first, and Omni could not confirm they all exited. Close them, or end them on the host, then connect again.'

export type OmnidMigrationFenceState =
  | { state: 'none' }
  | { state: 'fenced'; cutover: OmnidMigrationSourceCutover }
  /** Empty-host deploys record provisioning intent instead of a migration journal. */
  | { state: 'owned-by-deploy'; environmentId: string }
  /** Unexplained ownership requires recovery, never automatic release. */
  | { state: 'fenced-unverifiable'; environmentId: string }
  /** Stale journals grant no staging authority. */
  | { state: 'stale-journal'; cutover: OmnidMigrationSourceCutover }

/** Throws when the journal cannot be read: an unreadable record keeps the host fenced. */
export function resolveOmnidMigrationFence(
  userDataPath: string,
  target: SshTarget
): OmnidMigrationFenceState {
  const cutover = findOmnidMigrationSourceCutoverForTarget(userDataPath, target.id)
  const ownerEnvironmentId = getManagedOmnidFenceEnvironmentId(target)
  if (cutover) {
    return ownerEnvironmentId === cutover.destinationEnvironmentId &&
      target.generation === cutover.sshTargetGeneration
      ? { state: 'fenced', cutover }
      : { state: 'stale-journal', cutover }
  }
  if (!ownerEnvironmentId) {
    return { state: 'none' }
  }
  return target.omnidProvisioning
    ? { state: 'owned-by-deploy', environmentId: ownerEnvironmentId }
    : { state: 'fenced-unverifiable', environmentId: ownerEnvironmentId }
}

export type OmnidMigrationFenceResult =
  | { outcome: 'fenced'; cutover: OmnidMigrationSourceCutover; resumed: boolean }
  | {
      outcome: 'refused'
      verdict: 'live' | 'unverifiable'
      code: string
      reason: string
      blockers?: OmnidMigrationBlocker[]
    }

export async function fenceOmnidMigrationSource(args: {
  userDataPath: string
  store: OmnidMigrationPreflightStore
  claims: SshTargetOmnidClaims
  targetId: string
  destinationEnvironmentId: string
  destinationName: string
  terminalProof: OmnidMigrationTerminalVerdict
  isBridgedPaneLease?: OmnidMigrationPaneLeasePredicate
  now?: () => Date
  signal?: AbortSignal
}): Promise<OmnidMigrationFenceResult> {
  const target = args.store.getSshTarget(args.targetId)
  if (!target) {
    return refuse('unverifiable', 'omnid_migration_target_not_found', 'The SSH host is gone.')
  }
  const existing = resolveOmnidMigrationFence(args.userDataPath, target)
  if (existing.state === 'fenced') {
    return existing.cutover.destinationEnvironmentId === args.destinationEnvironmentId
      ? { outcome: 'fenced', cutover: existing.cutover, resumed: true }
      : refuse('live', 'omnid_migration_in_progress', 'Another migration holds this SSH host.')
  }
  if (existing.state !== 'none') {
    return refuse(
      'unverifiable',
      `omnid_migration_${existing.state.replaceAll('-', '_')}`,
      fenceStateReason(existing)
    )
  }
  const proof = args.terminalProof
  if (proof.verdict !== 'exited' && proof.verdict !== 'bridged') {
    return refuse(proof.verdict, 'omnid_migration_terminals', proof.reason)
  }
  const preflight = preflightOmnidMigrationExport(
    args.store,
    target.id,
    undefined,
    proof.verdict === 'bridged' ? proof.bridgedPtyIds : []
  )
  if (!preflight.claimable) {
    return {
      ...refuse(
        // Only a proven blocker reads live; one that is merely unanswered stays unverifiable.
        preflight.blockers
          .filter(isBlockingOmnidMigrationBlocker)
          .every((blocker) => blocker.category === 'live-or-unverifiable')
          ? 'unverifiable'
          : 'live',
        'omnid_migration_preflight_blocked',
        omnidMigrationRefusalReason(preflight.blockers)
      ),
      blockers: preflight.blockers
    }
  }
  const generation = args.claims.ensureGeneration(target.id)
  const now = (args.now ?? (() => new Date()))().toISOString()
  const manifest = createOmnidMigrationManifest(
    args.store,
    { ...target, generation },
    { migrationId: randomUUID(), destinationEnvironmentId: args.destinationEnvironmentId }
  )
  if (
    proof.verdict === 'bridged' &&
    target.managedServerLeaveBehind &&
    !preservesOmnidMigrationBridgedPanes(
      manifest.payload,
      args.store.getSshRemotePtyLeases(target.id),
      proof.bridgedPtyIds,
      args.isBridgedPaneLease
    )
  ) {
    return refuse(
      proof.relayVerdict,
      OMNID_MIGRATION_LEAVE_BEHIND_TERMINALS,
      OMNID_MIGRATION_LEAVE_BEHIND_TERMINALS_REASON
    )
  }
  // Reject before journaling so an unsendable manifest cannot pin the fence.
  assertOmnidMigrationRequestFits({ manifest })
  const cutover: OmnidMigrationSourceCutover = {
    version: OMNID_MIGRATION_SOURCE_CUTOVER_VERSION,
    migrationId: manifest.migrationId,
    phase: 'source-fenced',
    startedAt: now,
    updatedAt: now,
    destinationEnvironmentId: args.destinationEnvironmentId,
    destinationName: args.destinationName,
    sshTargetId: target.id,
    sshTargetGeneration: generation,
    manifestSha256: manifest.manifestSha256,
    provenPtyIds: proof.verdict === 'exited' ? proof.provenPtyIds : [],
    ...(proof.verdict === 'bridged' ? { bridgedPtyIds: proof.bridgedPtyIds } : {}),
    // Capture before commit; this journaled export is the evidence of what the destination receives.
    manifest
  }
  writeOmnidMigrationSourceCutover(args.userDataPath, cutover)
  args.claims.fenceForMigration(target.id, args.destinationEnvironmentId, generation)
  await args.claims.flush(args.signal)
  // Recheck under fence for terminals started after the original proof.
  const underFence = confirmOmnidMigrationTerminalsUnderFence(
    args.store,
    target.id,
    args.terminalProof
  )
  if (underFence.verdict !== 'exited' && underFence.verdict !== 'bridged') {
    await releaseUnstagedFence(args, cutover)
    return refuse(underFence.verdict, 'omnid_migration_terminals', underFence.reason)
  }
  return { outcome: 'fenced', cutover, resumed: false }
}

type FenceReleaseArgs = { userDataPath: string; claims: SshTargetOmnidClaims; signal?: AbortSignal }

async function releaseUnstagedFence(
  args: FenceReleaseArgs,
  cutover: OmnidMigrationSourceCutover
): Promise<void> {
  if (cutover.phase !== 'source-fenced') {
    throw new Error('omnid_migration_fence_release_after_stage')
  }
  await releaseOmnidMigrationFence(args, cutover)
}

/** Drop owner before journal so an interrupted release leaves a harmless stale journal, never unexplained ownership. */
export async function releaseOmnidMigrationFence(
  args: FenceReleaseArgs,
  cutover: OmnidMigrationSourceCutover
): Promise<void> {
  args.claims.release(cutover.sshTargetId, cutover.destinationEnvironmentId)
  await args.claims.flush(args.signal)
  removeOmnidMigrationSourceCutover(args.userDataPath, cutover.migrationId)
}

/** Unregistered destinations could stage nothing; registered destinations must prove durable abort instead. */
export async function releaseUndeployedMigrationFence(args: {
  userDataPath: string
  claims: SshTargetOmnidClaims
  targetId: string
  isDestinationRegistered: (environmentId: string) => boolean | Promise<boolean>
  signal?: AbortSignal
}): Promise<'released' | 'none'> {
  const cutover = findOmnidMigrationSourceCutoverForTarget(args.userDataPath, args.targetId)
  if (!cutover) {
    return 'none'
  }
  if (await args.isDestinationRegistered(cutover.destinationEnvironmentId)) {
    throw new Error('omnid_migration_destination_registered')
  }
  await releaseUnstagedFence(args, cutover)
  return 'released'
}

function fenceStateReason(state: OmnidMigrationFenceState): string {
  switch (state.state) {
    case 'owned-by-deploy':
      return 'Omni already runs on this SSH host.'
    case 'fenced-unverifiable':
      return 'This SSH host is held for a migration whose record is missing. Recover it from this host’s Omni server first.'
    case 'stale-journal':
      return 'A migration record names this SSH host but its fence is gone. Resolve that migration first.'
    case 'fenced':
    case 'none':
      return 'This SSH host is not in a state a migration can start from.'
  }
}

function refuse(
  verdict: 'live' | 'unverifiable',
  code: string,
  reason: string
): Extract<OmnidMigrationFenceResult, { outcome: 'refused' }> {
  return { outcome: 'refused', verdict, code, reason }
}
