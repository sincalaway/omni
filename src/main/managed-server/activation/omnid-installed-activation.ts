/** Journal durably before mutation so interrupted deploys can finish or recover. Release the fence only once the host is provably settled on one slot. */
import { omnidRemoteBaseDir } from '../install/omnid-remote-windows-node'
import { randomUUID } from 'node:crypto'
import type { OmnidDeployOptions, OmnidDeployResult } from '../install/omnid-remote-deploy'
import { isUnconfirmedSshCommandTermination } from '../../ssh/remote-exec/remote-exec-command'
import { withActivatedVersion, type OmnidStateSnapshot } from './omnid-activation-record'
import {
  readOmnidActivationRecord,
  writeOmnidActivationRecord
} from './omnid-activation-record-store'
import { launchAndJudgeOmnidSlot } from './omnid-candidate-launch-verdict'
import { recountLostInProcessCount } from './omnid-update-plan'
import {
  asksCandidateForLiveDaemons,
  censusForLockedRecord,
  countedLockedRecord,
  omnidUpdatePlanner,
  type OmnidUpdatePlan
} from './omnid-activation-census'
import { runFencedStop } from './omnid-fenced-stop'
import { OMNID_LOG_FILENAME } from '../install/omnid-remote-host-support'
import { omnidSnapshotFailureReason } from '../host-state/omnid-state-snapshot-space'
import {
  OMNID_SNAPSHOT_SPACE_INSUFFICIENT_CODE,
  omnidSnapshotRoomRefusal,
  omnidSnapshotsRoot
} from '../host-state/omnid-snapshot-room'
import {
  captureOmnidStateSnapshotCommand,
  omnidSnapshotDirName,
  parseOmnidSnapshotCapture
} from '../host-state/omnid-state-snapshot'
import { joinRemotePath } from '../../ssh/remote-host/ssh-remote-platform'
import { computeLocalOmnidBuildHash } from '../install/omnid-local-build-hash'
import { preflightOmnidCandidate } from './omnid-candidate-preflight'
import type { OmnidActivationLockControl } from './omnid-activation-lock'
import type { OmnidActivateTransaction } from './omnid-activation-transaction'
import {
  createOmnidActivationTransaction,
  withOmnidActivationCandidateReady,
  withOmnidActivationIncumbentStopped,
  withOmnidActivationSnapshot
} from './omnid-activation-transaction-transitions'
import { writeOmnidActivationTransaction } from './omnid-activation-transaction-store'
import { execOmnidRemoteOr, withoutAbortSignal } from '../install/omnid-remote-runtime-control'
import { execOmnidStateMutationOr } from '../host-state/omnid-state-mutation-exec'
import {
  initialOmnidActivationAdmissionCommand,
  parseInitialOmnidActivationAdmission
} from './omnid-initial-activation-admission'
import {
  omnidSlotDir,
  resolveOmnidSlotIdentity,
  type OmnidSlotIdentity
} from './omnid-recovery-slot'
import { omnidSnapshotPath } from './omnid-incumbent-recovery'
import {
  restartAfterSnapshotFailure,
  restoreAfterRejectedCandidate,
  stopTransactionIncumbent
} from './omnid-transaction-incumbent'
import { withOmnidLogTail } from '../install/omnid-remote-log-tail'
import { omnidCandidateLaunchFailureCode } from '../../omnid/diagnostics/omnid-host-unavailable'
import { errorMessage } from '../../../shared/errors/error-message'

type Outcome = Extract<OmnidDeployResult, { outcome: 'installed-not-activated' }>

export const OMNID_ACTIVATION_POLICY_REFUSED_CODE = 'omnid_activation_policy_refused'

export async function activateInstalledOmnid(
  options: OmnidDeployOptions & { localOmnidDir: string },
  fullVersion: string,
  remoteDir: string,
  lock: OmnidActivationLockControl
): Promise<OmnidDeployResult> {
  const now = options.now ?? ((): Date => new Date())
  const notActivated = (
    code: string,
    reason: string,
    extra: { startCheckFailed?: true; forceable?: true } = {}
  ): Outcome => ({ outcome: 'installed-not-activated', fullVersion, code, reason, ...extra })
  const deferred = (defer: Extract<OmnidUpdatePlan, { action: 'defer' }>): Outcome =>
    notActivated(defer.code, defer.reason, defer.forceable ? { forceable: true } : {})
  const record = await readOmnidActivationRecord(options)
  const planFor = omnidUpdatePlanner(record, fullVersion, options.force)
  const census = censusForLockedRecord(options, record)
  let plan = planFor(census)
  if (plan.action === 'noop') {
    return { outcome: 'already-active', fullVersion }
  }
  const refusal = options.admitRecord?.(record, fullVersion)
  if (refusal) {
    return notActivated(OMNID_ACTIVATION_POLICY_REFUSED_CODE, refusal)
  }
  const asksCandidate = asksCandidateForLiveDaemons(census, options.force)
  if (
    plan.action === 'defer' &&
    !(asksCandidate && plan.code === 'omnid_update_daemon_protocol_unverifiable')
  ) {
    return deferred(plan)
  }
  const preflight = await preflightOmnidCandidate(
    { ...options, remoteInstallDir: remoteDir, fullVersion },
    asksCandidate
  )
  if ('failure' in preflight) {
    return notActivated(preflight.code, preflight.failure, { startCheckFailed: true })
  }
  const { hostDaemonProtocols } = preflight
  plan = planFor(census, hostDaemonProtocols)
  if (plan.action === 'defer') {
    return deferred(plan)
  }

  let incumbent: OmnidSlotIdentity | null = null
  if (record.active) {
    try {
      incumbent = await resolveOmnidSlotIdentity(options, record.active)
    } catch (error) {
      if (isUnconfirmedSshCommandTermination(error)) {
        throw error
      }
      return notActivated(
        'omnid_incumbent_identity_unverifiable',
        `The active omnid ${record.active} build identity could not be verified before ` +
          `stopping it: ${errorMessage(error)} Nothing was stopped.`
      )
    }
  } else {
    const admission = parseInitialOmnidActivationAdmission(
      await execOmnidRemoteOr(
        options,
        initialOmnidActivationAdmissionCommand(
          options.host,
          options.userDataDir,
          remoteDir,
          options.nodePath
        )
      )
    )
    if (admission.decision === 'defer') {
      return notActivated(admission.code, admission.reason)
    }
  }

  // Scan snapshot room before recount so slow scans cannot outdate stop admission.
  const roomless = await omnidSnapshotRoomRefusal(options, record, fullVersion)
  if (roomless) {
    return notActivated(OMNID_SNAPSHOT_SPACE_INSUFFICIENT_CODE, roomless)
  }

  const startedAt = now()
  let transaction: OmnidActivateTransaction = createOmnidActivationTransaction({
    transactionId: randomUUID(),
    candidateVersion: fullVersion,
    appVersion: options.appVersion,
    recordBefore: record,
    snapshotDirName: omnidSnapshotDirName(fullVersion, startedAt.getTime()),
    now: startedAt
  })
  const beginMutating = (): void => {
    lock.retainOnError()
    // After mutation starts, cancellation would strand a stopped host; finish or roll back.
    options = withoutAbortSignal(options)
  }
  if (incumbent) {
    // Recount immediately before stop; the initial census may predate a long upload.
    const fenced = await runFencedStop({
      recountCensus: () =>
        countedLockedRecord(options, record)
          ? options.recountCensus()
          : Promise.reject(new Error('not the incumbent this update counted')),
      releaseIncumbentAdmission: options.releaseIncumbentAdmission,
      now: () => now().getTime(),
      refuse: (recounted) => {
        const plan =
          recountLostInProcessCount(census, recounted) ?? planFor(recounted, hostDaemonProtocols)
        return plan.action === 'defer' ? deferred(plan) : null
      },
      prepare: () => writeOmnidActivationTransaction(options, transaction),
      stale: () =>
        notActivated(
          'omnid_update_terminal_census_unavailable',
          'The terminal count went stale before the current server could be stopped, so nothing ' +
            'was stopped. Omni will try the update again.'
        ),
      stop: () => {
        beginMutating()
        return stopTransactionIncumbent(options, incumbent, lock)
      },
      stopMayHaveBeenSent: (unstopped) => unstopped === null || unstopped.stopMayBeUnderway
    })
    if ('refused' in fenced) {
      return fenced.refused
    }
    if (fenced.stopped) {
      return notActivated(
        'omnid_outgoing_stop_incomplete',
        `${fenced.stopped.reason} No snapshot was taken and the candidate was not started. Omni ` +
          'requires matching runtime readiness before signaling an incumbent and confirmed exit ' +
          'before snapshotting.'
      )
    }
  } else {
    await writeOmnidActivationTransaction(options, transaction)
    beginMutating()
  }
  transaction = withOmnidActivationIncumbentStopped(transaction, now())
  await writeOmnidActivationTransaction(options, transaction)

  // Wait for confirmed exit before snapshotting; a live SQLite WAL is not a backup boundary.
  const snapshotDir = omnidSnapshotPath(options, transaction.snapshot.dirName)
  const captureOutput = await execOmnidStateMutationOr(
    options,
    captureOmnidStateSnapshotCommand(
      options.host,
      options.userDataDir,
      snapshotDir,
      omnidRemoteBaseDir(options.host, options.remoteHome),
      {
        snapshotsRoot: omnidSnapshotsRoot(options),
        keep: [transaction.snapshot.dirName, ...(record.snapshot ? [record.snapshot.dirName] : [])]
      }
    ),
    'FAILED'
  )
  const capture = parseOmnidSnapshotCapture(captureOutput)
  if (capture === 'failed') {
    const reason = omnidSnapshotFailureReason(captureOutput)
    const restarted = incumbent
      ? ` The incumbent was stopped before snapshotting; ${await restartAfterSnapshotFailure(options, incumbent, lock)}`
      : ''
    throw new Error(
      `Could not snapshot ${options.userDataDir} before activating ${fullVersion}` +
        `${reason ? `: ${reason}` : ''}. Omni's persisted state carries no schema version, so ` +
        'without a snapshot a rollback has no way back. Refusing to activate. Fix what stops ' +
        `the copy (often a full disk or quota on ${omnidRemoteBaseDir(options.host, options.remoteHome)}), ` +
        `then reconnect.${restarted}`
    )
  }
  const snapshot: OmnidStateSnapshot | null =
    capture === 'captured'
      ? {
          dirName: transaction.snapshot.dirName,
          takenBeforeVersion: fullVersion,
          readableByVersion: record.active,
          takenAt: startedAt.toISOString()
        }
      : null
  transaction = withOmnidActivationSnapshot(transaction, capture, now())
  await writeOmnidActivationTransaction(options, transaction)

  const { verdict, launchError } = await launchAndJudgeOmnidSlot(options, {
    remoteInstallDir: remoteDir,
    fullVersion,
    buildHash: computeLocalOmnidBuildHash(options.localOmnidDir)
  })
  if (verdict.decision === 'reject') {
    const [code, reason] =
      launchError === undefined
        ? [verdict.code, verdict.reason]
        : [
            omnidCandidateLaunchFailureCode(launchError),
            `The candidate failed while starting: ${errorMessage(launchError)}`
          ]
    const restored = await restoreAfterRejectedCandidate(options, lock, {
      launchedDir: omnidSlotDir(options, transaction.candidateVersion),
      launchedVersion: transaction.candidateVersion,
      transactionStartedAt: transaction.startedAt,
      incumbent,
      restoreState: transaction.snapshot
    })
    const located =
      `${reason} Candidate stderr is at ` +
      `${joinRemotePath(options.host, remoteDir, OMNID_LOG_FILENAME)}. ${restored}`
    return notActivated(code, await withOmnidLogTail(options, remoteDir, located), {
      startCheckFailed: true
    })
  }

  const recordAfter = withActivatedVersion(record, fullVersion, snapshot, now(), options.appVersion)
  transaction = withOmnidActivationCandidateReady(transaction, recordAfter, now())
  await writeOmnidActivationTransaction(options, transaction)
  await writeOmnidActivationRecord(options, recordAfter)
  return { outcome: 'installed-and-activated', fullVersion, verdict }
}
