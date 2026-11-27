/** Adopt serving unrecorded omnid under the activation fence only when lock, readiness and installed build identify the same process. Never kill it without census; launching another loses the instance lock. Normal update admission handles version changes. */
import { OMNID_LOCK_FILE_NAME } from '../../omnid/instance-lock/omnid-instance-lock'
import {
  parseOmnidInstanceLockRecord,
  type OmnidLockRecord
} from '../../omnid/instance-lock/omnid-instance-lock-record'
import { compareOmnidProcessIdentity } from '../../omnid/instance-lock/omnid-process-start-time'
import type { OmnidActivationRecord } from '../../managed-server/activation/omnid-activation-record'
import {
  readOmnidActivationRecord,
  writeOmnidActivationRecord
} from '../../managed-server/activation/omnid-activation-record-store'
import { evaluateOmnidActivation } from '../../managed-server/activation/omnid-activation-gate'
import { withOmnidActivationLock } from '../../managed-server/activation/omnid-activation-lock'
import { sameOmnidActivationRecord } from '../../managed-server/activation/omnid-activation-transaction'
import { readOmnidActivationTransaction } from '../../managed-server/activation/omnid-activation-transaction-store'
import { readRemoteOmnidManagedStopTarget } from '../../managed-server/lifecycle/omnid-managed-remote-stop'
import {
  omnidSlotDir,
  resolveOmnidSlotIdentity,
  type OmnidSlotOptions
} from '../../managed-server/activation/omnid-recovery-slot'
import { OMNID_PID_FILENAME } from '../../managed-server/install/omnid-remote-host-support'
import {
  parseOmnidReadinessWaitOutput,
  readOmnidReadinessNowCommand
} from '../../managed-server/install/omnid-remote-readiness-wait'
import { readBoundedOmnidRemoteRecord } from '../../managed-server/install/omnid-remote-record-file'
import { execOmnidRemote } from '../../managed-server/install/omnid-remote-runtime-control'
import {
  OMNID_INSTALL_MODEL,
  remoteInstallDirName,
  remoteInstallVersionDirRegex
} from '../../managed-server/install/remote-install-model'
import { quotePosixShell } from '../../../shared/shell/launch/shell-argument-quoting'
import { joinRemotePath } from '../../ssh/remote-host/ssh-remote-platform'
import {
  readWslGuestIdentity,
  wslGuestOmnidIncarnation,
  type WslGuestIdentity
} from '../execution/wsl-guest-process-identity'
import type { WslOmnidInstanceLockRead } from './wsl-omnid-connect-state-snapshot'

const LOCK_RECORD_MAX_BYTES = 64 * 1024
const UNRECORDED_OMNID_CODE = 'wsl_omnid_unrecorded_instance_unverifiable'

export type WslOmnidAdoption =
  | { outcome: 'none' }
  | { outcome: 'adopted'; version: string; pid: number; record: OmnidActivationRecord }

export class WslOmnidUnrecordedInstanceError extends Error {
  readonly code = UNRECORDED_OMNID_CODE
  constructor(message: string) {
    super(message)
    this.name = 'WslOmnidUnrecordedInstanceError'
  }
}

type LockHolder = { pid: number; version: string }

async function readLiveLockHolder(
  slot: OmnidSlotOptions,
  preRead?: WslOmnidInstanceLockRead
): Promise<LockHolder | null> {
  const lockPath = joinRemotePath(slot.host, slot.userDataDir, OMNID_LOCK_FILE_NAME)
  const read =
    preRead ?? (await readBoundedOmnidRemoteRecord(slot, lockPath, LOCK_RECORD_MAX_BYTES))
  const lock = read.state === 'present' ? parseOmnidInstanceLockRecord(read.raw) : null
  // Desktop-role or malformed locks identify no omnid to adopt.
  if (!lock || lock.role === 'desktop') {
    return null
  }
  // Adopt only proven-live holders; otherwise let the host's instance lock arbitrate launch.
  // The snapshot's identity counts only if it was read for this same pid.
  const known =
    preRead?.state === 'present' && preRead.holder?.pid === lock.pid ? preRead.holder.guest : null
  return (await lockHolderLiveness(slot, lock, known)) === 'live'
    ? { pid: lock.pid, version: lock.version }
    : null
}

type LockHolderLiveness = 'live' | 'unverifiable' | 'exited'

/** A PID is no identity after a distro restart reuses it: the lock's boot id and start ticks are. */
async function lockHolderLiveness(
  slot: OmnidSlotOptions,
  lock: OmnidLockRecord,
  known: WslGuestIdentity | null = null
): Promise<LockHolderLiveness> {
  const guest = known ?? (await readWslGuestIdentity(slot.conn, lock.pid))
  if (!guest) {
    return 'unverifiable'
  }
  const incarnation = wslGuestOmnidIncarnation(guest)
  // The guest answered, and no process has that PID.
  if (!incarnation) {
    return 'exited'
  }
  // Compare boot IDs case-insensitively because readers normalize them.
  const recorded = lock.bootId ? { ...lock, bootId: lock.bootId.toLowerCase() } : lock
  const verdict = compareOmnidProcessIdentity(lock.pid, recorded, {
    incarnation: () => incarnation,
    // Ignore wall-clock starts: guest clocks jump after host sleep.
    startedAtMs: () => null,
    platform: 'linux'
  })
  return verdict === 'matches' ? 'live' : verdict === 'differs' ? 'exited' : 'unverifiable'
}

async function readSlotPid(slot: OmnidSlotOptions, version: string): Promise<number | null> {
  const pidFile = joinRemotePath(slot.host, omnidSlotDir(slot, version), OMNID_PID_FILENAME)
  const raw = await execOmnidRemote(slot, `cat ${quotePosixShell(pidFile)} 2>/dev/null || true`)
  const pid = Number.parseInt(raw.trim(), 10)
  return Number.isSafeInteger(pid) && pid > 0 ? pid : null
}

/** The holder's slot must publish readiness for this pid, from the build installed there. */
async function proveHolderServesItsSlot(slot: OmnidSlotOptions, holder: LockHolder): Promise<void> {
  const label = `An omnid (pid ${holder.pid}, ${holder.version}) is running in this distro but is not the recorded one`
  const dirName = remoteInstallDirName(OMNID_INSTALL_MODEL, holder.version)
  if (!remoteInstallVersionDirRegex(OMNID_INSTALL_MODEL).test(dirName)) {
    throw new WslOmnidUnrecordedInstanceError(`${label}, and its version is not a slot name.`)
  }
  const target = await readRemoteOmnidManagedStopTarget(slot, holder.version)
  if (target.state !== 'ready' || target.context.instance.pid !== holder.pid) {
    throw new WslOmnidUnrecordedInstanceError(
      `${label}, and it cannot be identified: ${target.state === 'refused' ? target.reason : 'its readiness names another process.'}`
    )
  }
  const identity = await resolveOmnidSlotIdentity(slot, holder.version)
  const readiness = parseOmnidReadinessWaitOutput(
    slot.host,
    await execOmnidRemote(slot, readOmnidReadinessNowCommand(slot.host, identity.remoteDir))
  )
  const verdict = evaluateOmnidActivation(
    readiness.state === 'ready' ? readiness.readiness : null,
    {
      buildHash: identity.buildHash,
      fullVersion: identity.version
    }
  )
  if (verdict.decision === 'reject') {
    throw new WslOmnidUnrecordedInstanceError(`${label}, and ${verdict.reason}`)
  }
}

function adoptedRecord(
  record: OmnidActivationRecord,
  version: string,
  now: Date
): OmnidActivationRecord {
  if (record.active === version) {
    return record
  }
  const { activeAppVersion, previousAppVersion: _previousAppVersion, ...rest } = record
  return {
    ...rest,
    active: version,
    previous: record.active ?? record.previous,
    ...(record.active && activeAppVersion ? { previousAppVersion: activeAppVersion } : {}),
    activatedAt: now.toISOString(),
    // Prelaunch snapshot belongs to another activation; rollback must not restore it.
    snapshot: null
  }
}

/** Adopt lock owners missing from record/pid file only with proof; otherwise refuse rather than launch into an occupied instance lock. */
export async function adoptUnrecordedWslOmnid(
  slot: OmnidSlotOptions,
  record: OmnidActivationRecord,
  now: () => Date = () => new Date(),
  /** This connect's snapshot of the lock; the fenced re-check below always reads the host. */
  preReadLock?: WslOmnidInstanceLockRead
): Promise<WslOmnidAdoption> {
  const holder = await readLiveLockHolder(slot, preReadLock)
  if (!holder) {
    return { outcome: 'none' }
  }
  if (
    record.active === holder.version &&
    (await readSlotPid(slot, holder.version)) === holder.pid
  ) {
    return { outcome: 'none' }
  }
  await proveHolderServesItsSlot(slot, holder)
  return withOmnidActivationLock(
    slot,
    async () => {
      const current = await readOmnidActivationRecord(slot)
      if (!sameOmnidActivationRecord(current, record)) {
        throw new WslOmnidUnrecordedInstanceError(
          'The activation record changed while an unrecorded omnid was being adopted. Retry.'
        )
      }
      if (await readOmnidActivationTransaction(slot)) {
        throw new WslOmnidUnrecordedInstanceError(
          'An interrupted activation is pending, so an unrecorded omnid cannot be adopted yet.'
        )
      }
      const again = await readLiveLockHolder(slot)
      if (again?.pid !== holder.pid || again.version !== holder.version) {
        throw new WslOmnidUnrecordedInstanceError(
          'The unrecorded omnid changed while it was being adopted. Retry.'
        )
      }
      const pidFile = joinRemotePath(
        slot.host,
        omnidSlotDir(slot, holder.version),
        OMNID_PID_FILENAME
      )
      await execOmnidRemote(
        slot,
        `(umask 077 && printf '%s\\n' ${String(holder.pid)} > ${quotePosixShell(pidFile)})`
      )
      const next = adoptedRecord(current, holder.version, now())
      if (next !== current) {
        await writeOmnidActivationRecord(slot, next)
      }
      return {
        outcome: 'adopted' as const,
        version: holder.version,
        pid: holder.pid,
        record: next
      }
    },
    () => {
      throw new WslOmnidUnrecordedInstanceError(
        'Another Omni is changing this distro’s server, so an unrecorded omnid cannot be adopted now.'
      )
    }
  )
}
