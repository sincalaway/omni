import { uptime } from 'node:os'
import type { OmnidUnexpectedExit } from '../../../shared/remote-runtime/omnid-lifecycle/omnid-unexpected-exit'
import type { OmnidLockRecord } from '../instance-lock/omnid-instance-lock-record'

/** A reclaimed omnid lock from this boot means that run died; without boot evidence a reboot cannot be ruled out. */
export function reclaimedUnexpectedExit(
  holder: OmnidLockRecord,
  self: Pick<OmnidLockRecord, 'bootId'>,
  // Linux reads the kernel boot time; elsewhere the OS uptime gives it.
  bootStartedAtMs: number = Date.now() - uptime() * 1000
): OmnidUnexpectedExit | null {
  const sameBoot =
    holder.bootId && self.bootId
      ? holder.bootId === self.bootId
      : Date.parse(holder.acquiredAt) >= bootStartedAtMs
  return holder.role !== 'desktop' && sameBoot
    ? { pid: holder.pid, version: holder.version, acquiredAt: holder.acquiredAt }
    : null
}

let previousUnexpectedExit: OmnidUnexpectedExit | null = null
let runFailed = false

/** A fatal stop keeps the instance lock, so the next start reports this run as unexpected. */
export function markOmnidRunFailed(): void {
  runFailed = true
}

export function omnidRunFailed(): boolean {
  return runFailed
}

/** Set once from the startup lock acquisition, before readiness publishes health. */
export function recordOmnidPreviousUnexpectedExit(exit: OmnidUnexpectedExit | null): void {
  previousUnexpectedExit = exit
}

export function omnidPreviousUnexpectedExit(): OmnidUnexpectedExit | null {
  return previousUnexpectedExit
}
