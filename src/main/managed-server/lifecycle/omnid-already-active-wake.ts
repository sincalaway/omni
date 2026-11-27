import { OmnidCrashLoopError, wakeManagedOmnidUnlessCrashLooping } from './omnid-managed-crash-loop'
import { wakeStoppedManagedOmnid } from './omnid-managed-wake'
import type { OmnidSlotOptions } from '../activation/omnid-recovery-slot'

/** Already-active deploys launch nothing; wake that slot only on proven exit, including after reboot. Return whether it was started. */
export async function wakeAlreadyActiveOmnid(
  options: OmnidSlotOptions,
  /** SSH-managed hosts share the crash-loop brake with every other automatic wake. */
  managed?: { environmentId: string; hostLabel: string }
): Promise<boolean> {
  const wake = managed
    ? await wakeManagedOmnidUnlessCrashLooping(managed.environmentId, managed.hostLabel, options)
    : await wakeStoppedManagedOmnid(options)
  if (wake.outcome === 'crash-loop') {
    throw new OmnidCrashLoopError(wake.detail)
  }
  if (wake.outcome === 'recovery-refused') {
    throw new Error(wake.reason)
  }
  return wake.outcome === 'started'
}
