import type { OmnidActivationLockControl } from './omnid-activation-lock'
import type { OmnidSnapshotVerdict } from './omnid-activation-transaction'
import { omnidStopFreedTheHost } from '../install/omnid-remote-process-control'
import { withoutAbortSignal } from '../install/omnid-remote-runtime-control'
import {
  launchOmnidSlot,
  stopOmnidSlot,
  OMNID_SLOT_STOP_WAIT_SECONDS,
  type OmnidSlotIdentity,
  type OmnidSlotOptions
} from './omnid-recovery-slot'
import { recoverOmnidIncumbent } from './omnid-incumbent-recovery'
import { errorMessage } from '../../../shared/errors/error-message'

/** Return null on proven exit; otherwise retain the fence when a delivered stop may still change the host. */
export async function stopTransactionIncumbent(
  options: OmnidSlotOptions,
  incumbent: OmnidSlotIdentity,
  lock: OmnidActivationLockControl
): Promise<{ reason: string; stopMayBeUnderway: boolean } | null> {
  const stopped = await stopOmnidSlot(options, incumbent.remoteDir, false)
  if (omnidStopFreedTheHost(stopped)) {
    return null
  }
  // Only a stop that may have been delivered can still change the host; otherwise nothing happened.
  const stopMayBeUnderway = stopped === 'still-running' || stopped === 'unconfirmed'
  if (stopMayBeUnderway) {
    lock.retain()
  }
  return {
    reason:
      `Could not verify that omnid ${incumbent.version} exited within ` +
      `${OMNID_SLOT_STOP_WAIT_SECONDS}s (${stopped}).`,
    stopMayBeUnderway
  }
}

export async function restartAfterSnapshotFailure(
  options: OmnidSlotOptions,
  incumbent: OmnidSlotIdentity,
  lock: OmnidActivationLockControl
): Promise<string> {
  try {
    await launchOmnidSlot(withoutAbortSignal(options), incumbent)
    lock.recovered()
    return `omnid ${incumbent.version} was restarted and is serving again.`
  } catch (error) {
    lock.retain()
    return `restarting omnid ${incumbent.version} failed: ${errorMessage(error)} This host requires recovery.`
  }
}

/** Restore changed state and incumbent only after both slots prove exit; refusal retains the fence. */
export async function putTransactionIncumbentBack(
  options: OmnidSlotOptions,
  lock: OmnidActivationLockControl,
  input: {
    transactionStartedAt: string
    launchedVersion: string | null
    incumbent: OmnidSlotIdentity | null
    restoreState: OmnidSnapshotVerdict | null
    launchedFromState?: OmnidSnapshotVerdict | null
  }
): Promise<string | null> {
  try {
    const recovery = await recoverOmnidIncumbent(withoutAbortSignal(options), {
      ...input,
      slotsProvenExited: true
    })
    if (recovery.outcome === 'refused') {
      lock.retain()
      return recovery.reason
    }
    lock.recovered()
    return null
  } catch (error) {
    lock.retain()
    return `Restoring the previous version failed: ${errorMessage(error)} This host requires recovery.`
  }
}

/** Stop the rejected candidate before safely restoring incumbent state. */
export async function restoreAfterRejectedCandidate(
  options: OmnidSlotOptions,
  lock: OmnidActivationLockControl,
  input: {
    launchedDir: string
    launchedVersion: string
    transactionStartedAt: string
    incumbent: OmnidSlotIdentity | null
    restoreState: OmnidSnapshotVerdict | null
    launchedFromState?: OmnidSnapshotVerdict | null
  }
): Promise<string> {
  const { launchedDir, ...restore } = input
  const stopped = await stopOmnidSlot(withoutAbortSignal(options), launchedDir, true).catch(
    (error: unknown) => `unverifiable: ${errorMessage(error)}`
  )
  if (stopped !== 'stopped' && stopped !== 'already-exited') {
    lock.retain()
    return (
      `omnid ${input.launchedVersion} could not be confirmed stopped (${stopped}), so nothing ` +
      'was restored over state it may still own. This host requires recovery.'
    )
  }
  const failure = await putTransactionIncumbentBack(options, lock, restore)
  return (
    failure ??
    (input.incumbent
      ? `omnid ${input.incumbent.version} was restarted and is serving again.`
      : 'No previous version was active, so this host is now serving nothing.')
  )
}
