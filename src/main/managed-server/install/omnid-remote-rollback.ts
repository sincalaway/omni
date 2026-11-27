// Rollback restores a pre-activation snapshot: older builds may not understand newer state.
// Stop, rescue, restore, then launch; the rescue and fenced journal allow recovery of interrupted steps.
import { logOmnidActivationOutcome } from '../activation/omnid-activation-outcome-log'
import type { OmnidHostTransport } from './omnid-host-transport'
import type { OmnidActivationRecord } from '../activation/omnid-activation-record'
import type { OmnidTerminalCensus } from '../../../shared/remote-runtime/omnid-lifecycle/omnid-terminal-census'
import type { OmnidActivationVerdict } from '../activation/omnid-activation-gate'
import type { OmnidDaemonProtocolFacts } from '../activation/omnid-daemon-protocol-crossing'
import { readOmnidActivationRecord } from '../activation/omnid-activation-record-store'
import { sameOmnidActivationRecord } from '../activation/omnid-activation-transaction'
import type { RemoteHostPlatform } from '../../ssh/remote-host/ssh-remote-platform'
import {
  resolveOmnidActivationReadinessTimeout,
  withOmnidActivationLock
} from '../activation/omnid-activation-lock'
import { omnidActivationFenceRefusal } from '../activation/omnid-activation-fence-hold'
import { OMNID_STARTUP_READINESS_TIMEOUT_MS } from '../../../shared/remote-runtime/omnid-distribution/omnid-profile-preflight'
import { rollbackOmnidLocked } from '../lifecycle/omnid-rollback-transition'

export type OmnidRollbackOptions = {
  conn: OmnidHostTransport
  host: RemoteHostPlatform
  remoteHome: string
  record: OmnidActivationRecord
  nodePath: string
  userDataDir: string
  bindHost: string
  port: number
  census: OmnidTerminalCensus
  /** Close terminal admission, then recount under the host lock; any failure is unverifiable. */
  recountCensus: () => Promise<OmnidTerminalCensus>
  /** Reopen admission if rollback leaves the incumbent serving. */
  releaseIncumbentAdmission: () => Promise<void>
  /** Expected hash from the client's copy of the rollback target. */
  targetBuildHash: string
  /** Protocol facts from the same target bytes. */
  targetDaemonProtocol: OmnidDaemonProtocolFacts
  readinessTimeoutMs?: number
  now?: () => Date
  sleep?: (ms: number) => Promise<void>
  signal?: AbortSignal
}

export type OmnidRollbackResult =
  | { outcome: 'rolled-back'; target: string; discarded: string[]; verdict: OmnidActivationVerdict }
  | { outcome: 'refused'; code: string; reason: string }
  | { outcome: 'failed'; code: string; reason: string }

export async function rollbackOmnid(input: OmnidRollbackOptions): Promise<OmnidRollbackResult> {
  const options = {
    ...input,
    readinessTimeoutMs: resolveOmnidActivationReadinessTimeout(
      input.readinessTimeoutMs,
      OMNID_STARTUP_READINESS_TIMEOUT_MS
    )
  }
  return logOmnidActivationOutcome(
    `rollback to ${options.record.previous ?? 'none'}`,
    () =>
      withOmnidActivationLock(
        options,
        async (lock) => {
          if (
            !sameOmnidActivationRecord(await readOmnidActivationRecord(options), options.record)
          ) {
            return {
              outcome: 'refused',
              code: 'omnid_rollback_record_changed',
              reason:
                'The host activation record changed while this rollback was waiting. Refresh the ' +
                'host state and review the new rollback target before trying again.'
            }
          }
          return rollbackOmnidLocked(options, lock)
        },
        async () => {
          const { code, reason } = await omnidActivationFenceRefusal(options, 'rollback')
          return { outcome: 'refused', code, reason }
        }
      ),
    ['rolled-back']
  )
}
