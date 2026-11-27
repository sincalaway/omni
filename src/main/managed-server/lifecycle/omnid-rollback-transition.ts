import { omnidRemoteBaseDir } from '../install/omnid-remote-windows-node'
import { randomUUID } from 'node:crypto'
import type { OmnidRollbackOptions, OmnidRollbackResult } from '../install/omnid-remote-rollback'
import { isUnconfirmedSshCommandTermination } from '../../ssh/remote-exec/remote-exec-command'
import { withRolledBackVersion } from '../activation/omnid-activation-record'
import { writeOmnidActivationRecord } from '../activation/omnid-activation-record-store'
import { launchAndJudgeOmnidSlot } from '../activation/omnid-candidate-launch-verdict'
import { assessOmnidRollback } from './omnid-rollback-safety'
import { OMNID_LOG_FILENAME } from '../install/omnid-remote-host-support'
import {
  captureOmnidStateSnapshotCommand,
  omnidRollbackRescueDirName,
  parseOmnidSnapshotCapture,
  parseOmnidSnapshotPresence,
  parseOmnidSnapshotRestore,
  probeOmnidStateSnapshotCommand,
  restoreOmnidStateSnapshotCommand
} from '../host-state/omnid-state-snapshot'
import {
  newestStateMtimeCommand,
  parseNewestStateMtimeSeconds
} from '../host-state/omnid-state-newest-mtime'
import { joinRemotePath } from '../../ssh/remote-host/ssh-remote-platform'
import type { OmnidActivationLockControl } from '../activation/omnid-activation-lock'
import {
  rollbackStartingState,
  type OmnidRollbackTransaction
} from '../activation/omnid-activation-transaction'
import {
  createOmnidRollbackTransaction,
  withOmnidRollbackPhase,
  withOmnidRollbackRescue
} from '../activation/omnid-activation-transaction-transitions'
import { writeOmnidActivationTransaction } from '../activation/omnid-activation-transaction-store'
import { ROLLBACK_STALE_COUNT, rollbackRecountRefusal } from './omnid-rollback-admission'
import { runFencedStop } from '../activation/omnid-fenced-stop'
import { execOmnidRemoteOr, withoutAbortSignal } from '../install/omnid-remote-runtime-control'
import { execOmnidStateMutationOr } from '../host-state/omnid-state-mutation-exec'
import {
  omnidSlotDir,
  resolveOmnidSlotIdentity,
  type OmnidSlotIdentity
} from '../activation/omnid-recovery-slot'
import { omnidSnapshotPath } from '../activation/omnid-incumbent-recovery'
import {
  putTransactionIncumbentBack,
  restoreAfterRejectedCandidate
} from '../activation/omnid-transaction-incumbent'
import {
  readOmnidRollbackBarrierTarget,
  rollbackBarrierRefusal,
  stopIncumbentBehindTerminalBarrier
} from './omnid-rollback-terminal-barrier'
import { withOmnidLogTail } from '../install/omnid-remote-log-tail'
import { errorMessage } from '../../../shared/errors/error-message'

async function stateWritesSinceActivation(options: OmnidRollbackOptions): Promise<boolean | null> {
  const activatedAtSeconds = Math.floor(Date.parse(options.record.activatedAt ?? '') / 1000)
  if (!Number.isFinite(activatedAtSeconds)) {
    return null
  }
  const newest = parseNewestStateMtimeSeconds(
    await execOmnidRemoteOr(
      options,
      newestStateMtimeCommand(
        options.host,
        options.userDataDir,
        omnidRemoteBaseDir(options.host, options.remoteHome)
      )
    )
  )
  return newest === null ? null : newest >= activatedAtSeconds
}

export async function rollbackOmnidLocked(
  options: OmnidRollbackOptions,
  lock: OmnidActivationLockControl
): Promise<OmnidRollbackResult> {
  const now = options.now ?? ((): Date => new Date())
  const snapshot = options.record.snapshot
  const presence = snapshot
    ? parseOmnidSnapshotPresence(
        await execOmnidRemoteOr(
          options,
          probeOmnidStateSnapshotCommand(
            options.host,
            omnidSnapshotPath(options, snapshot.dirName),
            omnidRemoteBaseDir(options.host, options.remoteHome)
          )
        )
      )
    : 'absent'
  const safety = assessOmnidRollback({
    record: options.record,
    snapshotPresent: presence === 'unverifiable' ? null : presence === 'present',
    census: options.census,
    targetDaemonProtocol: options.targetDaemonProtocol,
    stateWritesSinceActivation: await stateWritesSinceActivation(options)
  })
  if (safety.safety === 'unsafe') {
    return { outcome: 'refused', code: safety.code, reason: safety.reason }
  }
  if (!snapshot || !options.record.active) {
    return {
      outcome: 'refused',
      code: 'omnid_rollback_no_active',
      reason: 'No omnid version is active on this host, so there is nothing to roll back from.'
    }
  }
  let incumbent: OmnidSlotIdentity
  try {
    incumbent = await resolveOmnidSlotIdentity(options, options.record.active)
  } catch (error) {
    if (isUnconfirmedSshCommandTermination(error)) {
      throw error
    }
    return {
      outcome: 'refused',
      code: 'omnid_rollback_active_identity_unverifiable',
      reason: `The active omnid identity could not be verified: ${errorMessage(error)} Nothing was changed.`
    }
  }

  const barrierTarget = await readOmnidRollbackBarrierTarget(options, incumbent.version)
  if (barrierTarget.state === 'refused') {
    return { outcome: 'refused', code: barrierTarget.code, reason: barrierTarget.reason }
  }
  const startedAt = now()
  let transaction: OmnidRollbackTransaction = createOmnidRollbackTransaction({
    transactionId: randomUUID(),
    incumbentVersion: incumbent.version,
    targetVersion: safety.target,
    recordBefore: options.record,
    recordAfter: withRolledBackVersion(options.record, startedAt),
    rescueDirName: omnidRollbackRescueDirName(incumbent.version, startedAt.getTime()),
    now: startedAt
  })
  const fenced = await runFencedStop({
    recountCensus: options.recountCensus,
    releaseIncumbentAdmission: options.releaseIncumbentAdmission,
    now: () => now().getTime(),
    refuse: rollbackRecountRefusal,
    prepare: () => writeOmnidActivationTransaction(options, transaction),
    stale: () => ROLLBACK_STALE_COUNT,
    stop: async () => {
      lock.retainOnError()
      // Cancellation after mutation could strand a stopped host; finish or recover instead.
      options = withoutAbortSignal(options)
      // Pre-lock census can go stale; the fenced stop supplies the terminal-safety proof.
      return stopIncumbentBehindTerminalBarrier(
        options,
        transaction.transactionId,
        barrierTarget.context
      )
    },
    // Withdrawn stops leave the incumbent serving and needing admission reopened.
    stopMayHaveBeenSent: (barrier) => barrier.state !== 'withdrawn'
  })
  if ('refused' in fenced) {
    return fenced.refused
  }
  const blocked = rollbackBarrierRefusal(fenced.stopped)
  if (blocked) {
    if (blocked.retainFence) {
      lock.retain()
    }
    const recovered = blocked.restartIncumbent
      ? ` ${await putIncumbentBack(options, lock, transaction, incumbent)}`
      : ''
    return { outcome: blocked.outcome, code: blocked.code, reason: blocked.reason + recovered }
  }
  transaction = withOmnidRollbackPhase(transaction, 'incumbent-stopped', now())
  await writeOmnidActivationTransaction(options, transaction)

  const rescue = parseOmnidSnapshotCapture(
    await execOmnidStateMutationOr(
      options,
      captureOmnidStateSnapshotCommand(
        options.host,
        options.userDataDir,
        omnidSnapshotPath(options, transaction.rescue.dirName),
        omnidRemoteBaseDir(options.host, options.remoteHome)
      )
    )
  )
  if (rescue === 'failed') {
    const recovered = await putIncumbentBack(options, lock, transaction, incumbent)
    return {
      outcome: 'failed',
      code: 'omnid_rollback_rescue_snapshot_failed',
      reason:
        'The current state could not be preserved in a rescue snapshot, so the data root was ' +
        `not replaced. ${recovered}`
    }
  }
  transaction = withOmnidRollbackRescue(transaction, rescue, now())
  await writeOmnidActivationTransaction(options, transaction)

  // Restore before launching: older builds must never load newer state.
  const restored = parseOmnidSnapshotRestore(
    await execOmnidStateMutationOr(
      options,
      restoreOmnidStateSnapshotCommand(
        options.host,
        options.userDataDir,
        omnidSnapshotPath(options, snapshot.dirName),
        omnidRemoteBaseDir(options.host, options.remoteHome)
      )
    )
  )
  if (restored !== 'restored') {
    const recovered = await putIncumbentBack(options, lock, transaction, incumbent)
    return {
      outcome: 'failed',
      code: 'omnid_rollback_restore_failed',
      reason: `The pre-activation snapshot could not be restored (${restored}). ${recovered}`
    }
  }
  transaction = withOmnidRollbackPhase(transaction, 'rollback-state-restored', now())
  await writeOmnidActivationTransaction(options, transaction)

  const targetDir = omnidSlotDir(options, safety.target)
  const { verdict, launchError } = await launchAndJudgeOmnidSlot(options, {
    remoteInstallDir: targetDir,
    fullVersion: safety.target,
    buildHash: options.targetBuildHash
  })
  if (verdict.decision === 'reject') {
    const reason =
      launchError === undefined
        ? verdict.reason
        : `It failed while starting: ${errorMessage(launchError)}`
    const recovered = await restoreAfterRejectedCandidate(options, lock, {
      launchedDir: targetDir,
      launchedVersion: safety.target,
      transactionStartedAt: transaction.startedAt,
      incumbent,
      restoreState: rescueVerdict(transaction),
      launchedFromState: rollbackStartingState(transaction)
    })
    return {
      outcome: 'failed',
      code: launchError === undefined ? verdict.code : 'omnid_rollback_target_launch_failed',
      reason: await withOmnidLogTail(
        options,
        targetDir,
        `The rollback target ${safety.target} did not come up healthy: ${reason} ${recovered} ` +
          `Its stderr is at ${joinRemotePath(options.host, targetDir, OMNID_LOG_FILENAME)}.`
      )
    }
  }

  // Until target readiness is proven, active must still identify the recoverable incumbent.
  transaction = withOmnidRollbackPhase(transaction, 'target-ready', now())
  await writeOmnidActivationTransaction(options, transaction)
  await writeOmnidActivationRecord(options, transaction.recordAfter)
  return {
    outcome: 'rolled-back',
    target: safety.target,
    discarded: safety.safety === 'lossy' ? safety.discards : [],
    verdict
  }
}

type RestoreState = Parameters<typeof putTransactionIncumbentBack>[2]['restoreState']

function rescueVerdict(transaction: OmnidRollbackTransaction): RestoreState {
  return transaction.rescue.state === 'pending' ? null : transaction.rescue
}

async function putIncumbentBack(
  options: OmnidRollbackOptions,
  lock: OmnidActivationLockControl,
  transaction: OmnidRollbackTransaction,
  incumbent: OmnidSlotIdentity
): Promise<string> {
  const failure = await putTransactionIncumbentBack(options, lock, {
    transactionStartedAt: transaction.startedAt,
    launchedVersion: null,
    incumbent,
    restoreState: rescueVerdict(transaction)
  })
  return failure ?? `omnid ${incumbent.version} was restored and is serving again.`
}
