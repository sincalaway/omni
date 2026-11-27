// Journal instance-bound stop under the activation fence; refuse live/unknown terminal census and deactivate only after proven exit.
import { randomUUID } from 'node:crypto'
import type { OmnidActivationRecord } from '../activation/omnid-activation-record'
import {
  readOmnidActivationRecord,
  writeOmnidActivationRecord
} from '../activation/omnid-activation-record-store'
import { sameOmnidActivationRecord } from '../activation/omnid-activation-transaction'
import { writeOmnidActivationTransaction } from '../activation/omnid-activation-transaction-store'
import { withOmnidActivationLock } from '../activation/omnid-activation-lock'
import { omnidActivationFenceRefusal } from '../activation/omnid-activation-fence-hold'
import {
  committedOmnidDecommissionRecord,
  createOmnidDecommissionTransaction,
  withOmnidDecommissionProcessExited,
  withOmnidDecommissionStopDispatched
} from '../lifecycle/omnid-decommission-transaction'
import { readRemoteOmnidManagedStopTarget } from '../lifecycle/omnid-managed-remote-stop'
import { settleOmnidDecommissionStop } from '../lifecycle/omnid-decommission-stop'
import type { OmnidSlotOptions } from '../activation/omnid-recovery-slot'
import type { OmnidDecommissionResult } from '../../../shared/remote-runtime/omnid-lifecycle/omnid-decommission'
import type { OmnidTerminalCensus } from '../../../shared/remote-runtime/omnid-lifecycle/omnid-terminal-census'

type OmnidDecommissionOptions = OmnidSlotOptions & {
  /** Refuse if the host record changed since caller review. */
  record: OmnidActivationRecord
  /** Fresh census must prove no live or uncounted terminals. */
  census: OmnidTerminalCensus
  now?: () => Date
}

type Refusal = Extract<OmnidDecommissionResult, { outcome: 'refused' }>

function refuse(verdict: Refusal['verdict'], code: string, reason: string): Refusal {
  return { outcome: 'refused', verdict, code, reason }
}

function censusRefusal(census: OmnidTerminalCensus): Refusal | null {
  if (census.liveSessions === null) {
    return refuse(
      'unverifiable',
      'omnid_decommission_census_unavailable',
      'The terminal daemon did not answer a session count, so decommissioning could end ' +
        'running work. Retry when the host answers.'
    )
  }
  if (census.liveSessions > 0) {
    return refuse(
      'live',
      'omnid_decommission_terminals_running',
      `${census.liveSessions} terminal${census.liveSessions === 1 ? ' is' : 's are'} still ` +
        'running on this host. Close them before decommissioning the server.'
    )
  }
  return null
}

export async function decommissionRemoteOmnid(
  options: OmnidDecommissionOptions
): Promise<OmnidDecommissionResult> {
  const now = options.now ?? ((): Date => new Date())
  return withOmnidActivationLock(
    options,
    async (lock) => {
      const record = await readOmnidActivationRecord(options)
      if (!sameOmnidActivationRecord(record, options.record)) {
        return refuse(
          'unverifiable',
          'omnid_decommission_record_changed',
          'The host activation record changed since it was reviewed. Refresh and try again.'
        )
      }
      const activeVersion = record.active
      if (!activeVersion) {
        return refuse(
          'unverifiable',
          'omnid_decommission_nothing_active',
          'No omnid version is active on this host, so there is nothing to decommission.'
        )
      }
      const census = censusRefusal(options.census)
      if (census) {
        return census
      }
      const target = await readRemoteOmnidManagedStopTarget(options, activeVersion)
      if (target.state === 'refused') {
        return refuse(target.verdict, target.code, target.reason)
      }

      let transaction = createOmnidDecommissionTransaction({
        transactionId: randomUUID(),
        recordBefore: { ...record, active: activeVersion },
        now: now()
      })
      await writeOmnidActivationTransaction(options, transaction)
      lock.retainOnError()
      const request = {
        schemaVersion: 1 as const,
        transactionId: transaction.transactionId,
        ...target.context,
        // Idle daemon retirement is best-effort; busy daemons retain their terminals.
        retireIdleDaemon: true as const
      }
      // Journal exact stop intent before dispatch so recovery can settle the same request.
      transaction = withOmnidDecommissionStopDispatched(transaction, request, now())
      await writeOmnidActivationTransaction(options, transaction)

      const settlement = await settleOmnidDecommissionStop(options, request)
      if (settlement.state === 'withdrawn') {
        return refuse(settlement.verdict, 'omnid_decommission_stop_withdrawn', settlement.reason)
      }
      if (settlement.state === 'unsettled') {
        lock.retain()
        return refuse(settlement.verdict, 'omnid_decommission_stop_unsettled', settlement.reason)
      }
      transaction = withOmnidDecommissionProcessExited(transaction, now())
      await writeOmnidActivationTransaction(options, transaction)
      await writeOmnidActivationRecord(options, committedOmnidDecommissionRecord(transaction))
      return {
        outcome: 'decommissioned',
        version: activeVersion,
        retirement: settlement.retirement
      }
    },
    async () => {
      const refusal = await omnidActivationFenceRefusal(options, 'stop')
      return refuse('unverifiable', refusal.code, refusal.reason)
    }
  )
}
