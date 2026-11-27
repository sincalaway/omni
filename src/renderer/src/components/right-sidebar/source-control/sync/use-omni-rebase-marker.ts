import { useEffect } from 'react'
import type { GitUpstreamStatus } from '../../../../../../shared/git/status/git-status-types'
import type { SourceControlWorktreeOperationState } from '../panel/use-worktree-operation-state'
import type { OmniRebaseMarker } from '../panel/worktree-operation-store'
import { omniRebaseMarkerIsRetired, omniRebaseMarkerMatches } from './omni-rebase-marker'

/** After Omni's own rebase, hide Pull/Sync/FF/Push while the branch still diverges from the same tip. */
export function useOmniRebaseMarker({
  branchName,
  operationStore,
  omniRebase,
  remoteStatus
}: {
  branchName: string
  operationStore: SourceControlWorktreeOperationState['operationStore']
  omniRebase: OmniRebaseMarker | null
  remoteStatus: GitUpstreamStatus | undefined
}): boolean {
  const applies =
    omniRebase !== null && omniRebaseMarkerMatches(omniRebase, branchName, remoteStatus)
  const retired =
    omniRebase !== null && omniRebaseMarkerIsRetired(omniRebase, branchName, remoteStatus)
  // Readings right after the rebase are still pre-rebase ones; only a seen match arms mismatch retirement.
  const promote = applies && omniRebase?.state === 'done'
  const matchedBehind = remoteStatus?.behind
  useEffect(() => {
    const current = operationStore.getState().omniRebase
    if (retired) {
      operationStore.setState({ omniRebase: null })
    } else if (promote && current) {
      operationStore.setState({
        omniRebase: { ...current, state: 'active', behind: matchedBehind }
      })
    }
  }, [matchedBehind, operationStore, promote, retired])
  return applies && !retired
}
