/** Retry live fences later, clear abandoned bare fences, and require recovery for interrupted journaled state. */
import {
  omnidActivationFenceExists,
  withStaleOmnidActivationRecoveryLock,
  type OmnidActivationLockOptions
} from './omnid-activation-lock'
import { readOmnidActivationTransaction } from './omnid-activation-transaction-store'
import { omnidActivationFenceLockDir } from './omnid-activation-transaction'
import { isRelayInstallLockStale } from '../install/remote-install-lock'
import { findExitedOwnLockToken } from './omnid-exited-own-lock'
import { omnidRemoteBaseDir } from '../install/omnid-remote-windows-node'

export const OMNID_ACTIVATION_FENCE_BUSY_CODE = 'omnid_activation_fence_busy'
const OMNID_ACTIVATION_RECOVERY_REQUIRED_CODE = 'omnid_activation_recovery_required'

type OmnidActivationFenceRefusal = {
  code: string
  reason: string
  /** Bare stale fence cleared; the caller may retry immediately. */
  cleared?: true
}

export async function omnidActivationFenceRefusal(
  options: OmnidActivationLockOptions,
  attempt: string
): Promise<OmnidActivationFenceRefusal> {
  const lockDir = omnidActivationFenceLockDir(options.host, options.remoteHome)
  const journal = (await readOmnidActivationTransaction(options).catch(() => null)) !== null
  const baseDir = omnidRemoteBaseDir(options.host, options.remoteHome)
  const stale =
    (await findExitedOwnLockToken(options, lockDir, { baseDir, guardsStateMutation: true })) !==
      null || (await isRelayInstallLockStale(options.conn, lockDir, options.host))
  if (stale && !journal && (await clearAbandonedFence(options))) {
    return {
      code: OMNID_ACTIVATION_FENCE_BUSY_CODE,
      reason: `An abandoned fence held this host and was cleared; the ${attempt} is retried.`,
      cleared: true
    }
  }
  const stuck = stale || (journal && !(await omnidActivationFenceExists(options).catch(() => true)))
  return stuck
    ? {
        code: OMNID_ACTIVATION_RECOVERY_REQUIRED_CODE,
        reason: `An interrupted update or stop holds this host, so the ${attempt} did not start. Recover it first.`
      }
    : {
        code: OMNID_ACTIVATION_FENCE_BUSY_CODE,
        reason: `Another run is changing this host’s Omni server, so the ${attempt} did not start. It is retried on a later connect.`
      }
}

/** Drop a stale fence only after rechecking under takeover that no journal appeared. */
async function clearAbandonedFence(options: OmnidActivationLockOptions): Promise<boolean> {
  try {
    return await withStaleOmnidActivationRecoveryLock(options, async (lock) => {
      if (await readOmnidActivationTransaction(options)) {
        lock.retain()
        return false
      }
      return true
    })
  } catch {
    // Failed takeover leaves the fence intact for normal refusal classification.
    return false
  }
}
