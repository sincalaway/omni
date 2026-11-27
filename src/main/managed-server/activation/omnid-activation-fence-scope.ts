// Resumed stale holders must prove their generation on-host before every step, preventing writes or release under a successor's fence.
import { AsyncLocalStorage } from 'node:async_hooks'
import { quotePosixShell } from '../../../shared/shell/launch/shell-argument-quoting'
import { isSshCommandExitError } from '../../ssh/remote-exec/remote-exec-command'

export const OMNID_FENCE_OWNER_FILENAME = '.omni-fence-owner'
export const OMNID_FENCE_LOST_MARKER = '__OMNID_FENCE_LOST__'
/** EX_TEMPFAIL: this superseded generation cannot retry its step. */
export const OMNID_FENCE_LOST_EXIT = 75

export type OmnidFence = { lockDir: string; token: string }

const scope = new AsyncLocalStorage<OmnidFence>()

export function runWithOmnidFence<T>(fence: OmnidFence, run: () => Promise<T>): Promise<T> {
  return scope.run(fence, run)
}

export function currentOmnidFence(): OmnidFence | null {
  return scope.getStore() ?? null
}

export class OmnidFenceLostError extends Error {
  constructor() {
    super(
      "This run's activation fence was taken over by another run, so it stopped before changing the host."
    )
    this.name = 'OmnidFenceLostError'
  }
}

export function posixOmnidFenceOwnedTest(fence: OmnidFence): string {
  const owner = quotePosixShell(
    `${fence.lockDir.replace(/\/+$/u, '')}/${OMNID_FENCE_OWNER_FILENAME}`
  )
  return `[ "$(cat ${owner} 2>/dev/null)" = ${quotePosixShell(fence.token)} ]`
}

export function posixOmnidFenceGuard(fence: OmnidFence): string {
  return `${posixOmnidFenceOwnedTest(fence)} || { echo ${OMNID_FENCE_LOST_MARKER}; exit ${OMNID_FENCE_LOST_EXIT}; };`
}

/** Use exit status and stdout; error messages quote commands containing the marker even when no guard failed. */
export function isOmnidFenceLost(error: unknown): boolean {
  if (!isSshCommandExitError(error)) {
    return false
  }
  // `powershell -Command` reports any nonzero native exit as 1.
  const exited = error.exitCode === OMNID_FENCE_LOST_EXIT || error.exitCode === 1
  return exited && error.stdout.trim().split(/\r?\n/u).at(-1) === OMNID_FENCE_LOST_MARKER
}
