// Omnid exit does not prove terminal exit: the terminal daemon can outlive the server.
import { OMNID_FENCE_OWNER_FILENAME } from '../activation/omnid-activation-fence-scope'
import type { ServeReadiness } from '../../server/serve-readiness'
import { readOmnidActivationRecord } from '../activation/omnid-activation-record-store'
import { randomUUID } from 'node:crypto'
import {
  omnidActivationFenceExists,
  releaseOmnidActivationFence,
  withOmnidActivationLock
} from '../activation/omnid-activation-lock'
import { omnidLivenessProvenExited } from '../install/omnid-remote-launch'
import { readBoundedOmnidRemoteRecord } from '../install/omnid-remote-record-file'
import { omnidActivationFenceLockDir } from '../activation/omnid-activation-transaction'
import { joinRemotePath } from '../../ssh/remote-host/ssh-remote-platform'

import { readOmnidActivationTransaction } from '../activation/omnid-activation-transaction-store'
import {
  OMNID_RECOVERY_UNVERIFIABLE_CODE,
  recoverInterruptedOmnidActivation
} from '../activation/omnid-activation-recovery'
import {
  ensureOmnidSlotServing,
  omnidSlotDir,
  resolveOmnidSlotIdentity,
  slotLiveness,
  type OmnidSlotOptions
} from '../activation/omnid-recovery-slot'

type OmnidManagedWake =
  | { outcome: 'serving' | 'not-activated' | 'unverifiable' }
  /** A recovery launch that failed is still a failed run. */
  | { outcome: 'fenced'; launchFailure?: Error }
  | { outcome: 'started'; readiness: ServeReadiness }
  | { outcome: 'recovery-refused'; reason: string; launchFailure?: Error }

/** Proven stopped, but the caller's gate refused a new launch; only gated wakes can see it. */
type OmnidManagedGatedWake = OmnidManagedWake | { outcome: 'launch-refused' }

/** Start only proven-stopped active slots; leave live or unverifiable processes alone. */
export function wakeStoppedManagedOmnid(
  options: OmnidSlotOptions,
  onStarting?: () => void
): Promise<OmnidManagedWake>
/** `mayLaunch` is checked under the fence, at the launch decision itself. */
export function wakeStoppedManagedOmnid(
  options: OmnidSlotOptions,
  onStarting: (() => void) | undefined,
  mayLaunch: () => boolean
): Promise<OmnidManagedGatedWake>
export function wakeStoppedManagedOmnid(
  options: OmnidSlotOptions,
  onStarting: () => void = () => {},
  mayLaunch: () => boolean = () => true
): Promise<OmnidManagedGatedWake> {
  return serializedWake(options, (host) => wakeAfterPrior(options, host, onStarting, mayLaunch))
}

/**
 * WSL's same-version connect: one fence both confirms `expectActive` is still the active slot
 * and starts it if proven stopped. 'replan' means another version is active now; 'fenced' that
 * the fence was busy. Either way the caller takes the full deploy and wake.
 */
export function wakeExpectedOmnidUnderOneFence(
  options: OmnidSlotOptions,
  expectActive: string
): Promise<OmnidManagedWake | { outcome: 'replan' }> {
  return serializedWake(options, async (host) => {
    // An earlier wake's dropped fence is reclaimed only by the full wake, which knows its token.
    if (interruptedWakes.has(host)) {
      return { outcome: 'fenced' }
    }
    // Record ownership before acquisition, as the wake does: a dropped reply leaves a fence only it can reclaim.
    const token = randomUUID()
    interruptedWakes.set(host, token)
    const result = await withOmnidActivationLock(
      options,
      async (): Promise<OmnidManagedWake | { outcome: 'replan' }> => {
        if ((await readOmnidActivationRecord(options)).active !== expectActive) {
          return { outcome: 'replan' }
        }
        const liveness = await slotLiveness(options, omnidSlotDir(options, expectActive))
        if (!omnidLivenessProvenExited(liveness)) {
          return { outcome: liveness === 'LIVE' ? 'serving' : 'unverifiable' }
        }
        const identity = await resolveOmnidSlotIdentity(options, expectActive)
        return { outcome: 'started', readiness: await ensureOmnidSlotServing(options, identity) }
      },
      (): OmnidManagedWake => ({ outcome: 'fenced' }),
      token
    )
    if (interruptedWakes.get(host) === token) {
      interruptedWakes.delete(host)
    }
    return result
  })
}

function serializedWake<T>(
  options: OmnidSlotOptions,
  run: (host: string) => Promise<T>
): Promise<T> {
  const host = wakeHostKey(options)
  // Serialize per host before remote work so reconnect cannot race an earlier wake's unexplained fence.
  const prior = runningWakes.get(host)
  const wake = (async (): Promise<T> => {
    await prior?.catch(() => {})
    return run(host)
  })()
  runningWakes.set(host, wake)
  void wake
    .catch(() => {})
    .finally(() => {
      if (runningWakes.get(host) === wake) {
        runningWakes.delete(host)
      }
    })
  return wake
}

async function wakeAfterPrior(
  options: OmnidSlotOptions,
  host: string,
  onStarting: () => void,
  mayLaunch: () => boolean
): Promise<OmnidManagedGatedWake> {
  const before = await readOmnidActivationRecord(options)
  if (!before.active) {
    return { outcome: 'not-activated' }
  }
  const liveness = await slotLiveness(options, omnidSlotDir(options, before.active))
  if (!omnidLivenessProvenExited(liveness)) {
    await forgetSettledInterruptedWake(options, host, liveness === 'LIVE')
    return { outcome: liveness === 'LIVE' ? 'serving' : 'unverifiable' }
  }
  if (!(await omnidActivationFenceExists(options))) {
    interruptedWakes.delete(host)
  } else if (!(await releaseOwnInterruptedWakeFence(options, host))) {
    // Recovery can relaunch the slot, so a refused launch skips it too.
    if (!mayLaunch()) {
      return { outcome: 'launch-refused' }
    }
    const recovered = await recoverAbandonedFence(options, onStarting)
    if (recovered) {
      return recovered
    }
  }
  // Record ownership before acquisition: dropped replies can leave fences only this token can reclaim.
  const token = randomUUID()
  interruptedWakes.set(host, token)
  const result = await withOmnidActivationLock(
    options,
    async (): Promise<OmnidManagedGatedWake> => {
      // Other clients may change the active slot; reread under the fence.
      const active = (await readOmnidActivationRecord(options)).active
      if (!active) {
        return { outcome: 'not-activated' }
      }
      if (!mayLaunch()) {
        return { outcome: 'launch-refused' }
      }
      const identity = await resolveOmnidSlotIdentity(options, active)
      onStarting()
      return { outcome: 'started', readiness: await ensureOmnidSlotServing(options, identity) }
    },
    (): OmnidManagedWake => ({ outcome: 'fenced' }),
    token
  )
  if (interruptedWakes.get(host) === token) {
    interruptedWakes.delete(host)
  }
  return result
}

/** Recover abandoned journals under stale, previous-boot or proven-exited fences; busy runs retain ownership. */
async function recoverAbandonedFence(
  options: OmnidSlotOptions,
  onStarting: () => void
): Promise<OmnidManagedWake | null> {
  const recovery = await recoverInterruptedOmnidActivation(options)
  switch (recovery.outcome) {
    case 'none':
      return null
    case 'pending':
      return { outcome: 'fenced' }
    case 'refused': {
      // A failed launch inside recovery is still a failed run.
      const failure = recovery.launchFailure ? { launchFailure: recovery.launchFailure } : {}
      // Retry unverifiable recovery at the next fence check, as with a busy owner.
      return recovery.code === OMNID_RECOVERY_UNVERIFIABLE_CODE
        ? { outcome: 'fenced', ...failure }
        : { outcome: 'recovery-refused', reason: recovery.reason, ...failure }
    }
    case 'recovered':
      if (!recovery.readiness) {
        return { outcome: 'not-activated' }
      }
      onStarting()
      return { outcome: 'started', readiness: recovery.readiness }
  }
}

const runningWakes = new Map<string, Promise<unknown>>()

const interruptedWakes = new Map<string, string>()

function wakeOwnerPath(options: OmnidSlotOptions): string {
  return joinRemotePath(
    options.host,
    omnidActivationFenceLockDir(options.host, options.remoteHome),
    OMNID_FENCE_OWNER_FILENAME
  )
}

function wakeHostKey(options: OmnidSlotOptions): string {
  return `${options.conn.getTarget().id}\0${options.remoteHome}`
}

/**
 * A serving slot skips the fence branch that clears an interrupted wake's token, which would
 * keep the one-fence wake off until restart. Forget it once its fence is gone or another owner's;
 * an unanswered probe proves neither, so the token stays. A fence still ours whose dropped launch
 * did start the slot (proven LIVE, no journal) is released, or deploys would wait for it to age out.
 */
async function forgetSettledInterruptedWake(
  options: OmnidSlotOptions,
  host: string,
  slotLive: boolean
): Promise<void> {
  const token = interruptedWakes.get(host)
  if (!token) {
    return
  }
  try {
    const owner = (await omnidActivationFenceExists(options))
      ? await readBoundedOmnidRemoteRecord(options, wakeOwnerPath(options), 64)
      : null
    const ours = owner?.state === 'present' && owner.raw.trim() === token
    if (ours && slotLive && !(await readOmnidActivationTransaction(options))) {
      // The release command re-proves the owner token on the host before removing anything.
      await releaseOmnidActivationFence(options, token)
    } else if (ours || owner?.state === 'absent') {
      return
    }
    if (interruptedWakes.get(host) === token) {
      interruptedWakes.delete(host)
    }
  } catch {
    // Unverifiable: keep the token for the next wake.
  }
}

/** Reclaim only this client's journal-free interrupted fence after proving slot exit. */
async function releaseOwnInterruptedWakeFence(
  options: OmnidSlotOptions,
  host: string
): Promise<boolean> {
  const token = interruptedWakes.get(host)
  if (!token || (await readOmnidActivationTransaction(options))) {
    return false
  }
  // A new owner may not have written its token yet; absence cannot prove this fence ours.
  const owner = await readBoundedOmnidRemoteRecord(options, wakeOwnerPath(options), 64)
  if (owner.state !== 'present' || owner.raw.trim() !== token) {
    interruptedWakes.delete(host)
    return false
  }
  await releaseOmnidActivationFence(options, token)
  interruptedWakes.delete(host)
  return true
}
