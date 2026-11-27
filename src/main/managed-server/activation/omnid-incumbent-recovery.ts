/** Restore changed state only after proven slot exit and operator consent: a launched RPC server may have created terminals the stopped host cannot census, making the snapshot stale. Use the same rule for failure and crash recovery. */
import { execOmnidStateMutation } from '../host-state/omnid-state-mutation-exec'
import { omnidRemoteBaseDir } from '../install/omnid-remote-windows-node'
import type { ServeReadiness } from '../../server/serve-readiness'
import { RELAY_REMOTE_DIR } from '../install/remote-install-root'
import { OMNID_STATE_SNAPSHOT_DIR } from './omnid-activation-record'
import type { OmnidSnapshotVerdict } from './omnid-activation-transaction'
import {
  clearOmnidStateSnapshotMembersCommand,
  compareOmnidStateSnapshotCommand,
  omnidSnapshotIsUnchanged,
  parseOmnidSnapshotRestore,
  restoreOmnidStateSnapshotCommand
} from '../host-state/omnid-state-snapshot'
import { execOmnidRemote } from '../install/omnid-remote-runtime-control'
import {
  ensureOmnidSlotServing,
  launchOmnidSlot,
  quiesceInterruptedOmnidSlot,
  type OmnidSlotIdentity,
  type OmnidSlotOptions
} from './omnid-recovery-slot'
import { joinRemotePath } from '../../ssh/remote-host/ssh-remote-platform'
import { OMNID_RECOVERY_CHANGED_STATE_CODE } from '../../../shared/remote-runtime/omnid-lifecycle/omnid-managed-runtime'

export type OmnidIncumbentRecoveryOptions = OmnidSlotOptions & {
  /** The operator accepted restoring the snapshot over state a launched build changed. */
  acceptChangedState?: boolean
}

type OmnidIncumbentRecovery =
  | { outcome: 'restored'; readiness: ServeReadiness | null }
  | { outcome: 'refused'; verdict: 'live' | 'unverifiable'; code: string; reason: string }

export function omnidSnapshotPath(options: OmnidSlotOptions, dirName: string): string {
  return joinRemotePath(
    options.host,
    options.remoteHome,
    RELAY_REMOTE_DIR,
    OMNID_STATE_SNAPSHOT_DIR,
    dirName
  )
}

/** Unverifiable steps throw so the caller retains the fence. */
export async function recoverOmnidIncumbent(
  options: OmnidIncumbentRecoveryOptions,
  input: {
    transactionStartedAt: string
    launchedVersion: string | null
    incumbent: OmnidSlotIdentity | null
    restoreState: OmnidSnapshotVerdict | null
    /** Rollback may restore a different snapshot from the launched slot's starting state. */
    launchedFromState?: OmnidSnapshotVerdict | null
    /** This run itself proved both slots exited, so no fresh liveness probe is needed. */
    slotsProvenExited?: boolean
  }
): Promise<OmnidIncumbentRecovery> {
  const quiescence =
    input.slotsProvenExited || !input.restoreState
      ? 'exited'
      : await quiesceInterruptedOmnidSlot(options, input.launchedVersion, input.incumbent)
  // With no incumbent there is no older reader to protect; the record names nothing to serve.
  if (quiescence === 'exited' && input.restoreState && input.incumbent) {
    const decision = input.launchedVersion
      ? await decideChangedStateRestore(options, input.launchedFromState ?? input.restoreState)
      : 'restore'
    if (decision !== 'restore' && decision !== 'unchanged') {
      return decision
    }
    // A launched slot that left its starting state untouched still sits on a root to replace.
    if (decision === 'restore' || input.launchedFromState) {
      await restoreState(options, input.restoreState)
    }
  }
  if (!input.incumbent) {
    return { outcome: 'restored', readiness: null }
  }
  return {
    outcome: 'restored',
    readiness: input.slotsProvenExited
      ? await launchOmnidSlot(options, input.incumbent)
      : await ensureOmnidSlotServing(options, input.incumbent)
  }
}

async function decideChangedStateRestore(
  options: OmnidIncumbentRecoveryOptions,
  state: OmnidSnapshotVerdict
): Promise<'unchanged' | 'restore' | Extract<OmnidIncumbentRecovery, { outcome: 'refused' }>> {
  if (state.state === 'captured') {
    const snapshotDir = omnidSnapshotPath(options, state.dirName)
    // A lost read-only comparison can conservatively mean changed.
    const comparison = await execOmnidRemote(
      options,
      compareOmnidStateSnapshotCommand(
        options.host,
        options.userDataDir,
        snapshotDir,
        omnidRemoteBaseDir(options.host, options.remoteHome)
      )
    ).catch(() => '')
    if (omnidSnapshotIsUnchanged(comparison)) {
      return 'unchanged'
    }
  }
  if (options.acceptChangedState) {
    return 'restore'
  }
  const retained =
    state.state === 'captured' ? ` at ${omnidSnapshotPath(options, state.dirName)}` : ''
  return {
    outcome: 'refused',
    verdict: 'unverifiable',
    code: OMNID_RECOVERY_CHANGED_STATE_CODE,
    reason:
      'The launched build is stopped, but it changed profile state (or the change could not be ' +
      'checked), so the previous build was not restarted against it and this host serves ' +
      'nothing. Recover to restore the prelaunch snapshot' +
      `${retained} and restart the previous build; terminals the launched build started keep ` +
      'running but drop out of the restored state.'
  }
}

async function restoreState(options: OmnidSlotOptions, state: OmnidSnapshotVerdict): Promise<void> {
  if (state.state === 'pending') {
    throw new Error('The interrupted transaction has no durable snapshot verdict.')
  }
  const command =
    state.state === 'captured'
      ? restoreOmnidStateSnapshotCommand(
          options.host,
          options.userDataDir,
          omnidSnapshotPath(options, state.dirName),
          omnidRemoteBaseDir(options.host, options.remoteHome)
        )
      : clearOmnidStateSnapshotMembersCommand(
          options.host,
          options.userDataDir,
          omnidRemoteBaseDir(options.host, options.remoteHome)
        )
  const restored = parseOmnidSnapshotRestore(await execOmnidStateMutation(options, command))
  if (restored !== 'restored') {
    throw new Error(`The prelaunch state could not be restored (${restored}).`)
  }
}
