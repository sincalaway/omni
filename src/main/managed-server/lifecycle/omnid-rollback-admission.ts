import type { OmnidTerminalCensus } from '../../../shared/remote-runtime/omnid-lifecycle/omnid-terminal-census'
import type { OmnidRollbackResult } from '../install/omnid-remote-rollback'

export function rollbackRecountRefusal(census: OmnidTerminalCensus): OmnidRollbackResult | null {
  const live = census.liveSessions
  if (live === 0) {
    return null
  }
  return {
    outcome: 'refused',
    code: live === null ? 'omnid_rollback_census_unavailable' : 'omnid_rollback_terminals_running',
    reason:
      live === null
        ? 'The server did not answer how many terminals it runs. Retry when it answers.'
        : 'A terminal opened on this server before it could be stopped; close it, then retry.'
  }
}

export const ROLLBACK_STALE_COUNT: OmnidRollbackResult = {
  outcome: 'refused',
  code: 'omnid_rollback_census_unavailable',
  reason: 'The terminal count went stale before the server could be stopped. Retry the rollback.'
}
