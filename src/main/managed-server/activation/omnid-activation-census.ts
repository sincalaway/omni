/** Which census an activation may plan on, and when it asks the candidate which daemons are alive. */
import type { OmnidDeployOptions } from '../install/omnid-remote-deploy'
import type { OmnidActivationRecord } from './omnid-activation-record'
import { planOmnidUpdate, type OmnidUpdateForce } from './omnid-update-plan'
import {
  isAnsweredOmnidTerminalCensus,
  type OmnidTerminalCensus,
  UNVERIFIABLE_OMNID_TERMINAL_CENSUS
} from '../../../shared/remote-runtime/omnid-lifecycle/omnid-terminal-census'
import {
  censusNeedsHostDaemonProtocols,
  CURRENT_OMNID_DAEMON_PROTOCOL
} from './omnid-daemon-protocol-crossing'

export type OmnidUpdatePlan = ReturnType<typeof planOmnidUpdate>

export function countedLockedRecord(
  options: Pick<OmnidDeployOptions, 'censusRecord'>,
  record: OmnidActivationRecord
): boolean {
  const counted = options.censusRecord
  return (
    !counted || (counted.active === record.active && counted.activatedAt === record.activatedAt)
  )
}

/** A census of another incumbent cannot authorize stopping this one. */
export function censusForLockedRecord(
  options: Pick<OmnidDeployOptions, 'censusRecord' | 'census'>,
  record: OmnidActivationRecord
): OmnidTerminalCensus {
  return countedLockedRecord(options, record) ? options.census : UNVERIFIABLE_OMNID_TERMINAL_CENSUS
}

/** Old hosts cannot name mixed generations, nor a dead daemon count sessions; the candidate can. */
export function asksCandidateForLiveDaemons(
  census: OmnidTerminalCensus,
  force: OmnidUpdateForce | undefined
): boolean {
  // Only full force probes an uncounted census: a failed probe must not mark a deferred host incompatible.
  return (
    censusNeedsHostDaemonProtocols(census) ||
    (force === true && census.liveSessions === null && isAnsweredOmnidTerminalCensus(census))
  )
}

export function omnidUpdatePlanner(
  record: OmnidActivationRecord,
  candidateVersion: string,
  force: OmnidUpdateForce | undefined
): (census: OmnidTerminalCensus, hostDaemonProtocols?: readonly number[]) => OmnidUpdatePlan {
  return (census, hostDaemonProtocols) =>
    planOmnidUpdate({
      record,
      candidateVersion,
      census,
      candidateDaemonProtocol: CURRENT_OMNID_DAEMON_PROTOCOL,
      ...(hostDaemonProtocols ? { hostDaemonProtocols } : {}),
      ...(force !== undefined ? { force } : {})
    })
}
