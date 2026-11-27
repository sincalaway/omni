import { makePaneKey } from '../../../../shared/workspace-layout/stable-pane-id'
import type { IsAgentLaunchPaneLive } from '../../../agent-launch/agent-launch-pane-attachment'
import type { Store } from '../../../persistence/loading-store/store'
import type { OmniRuntimeService } from '../../../runtime/omni-runtime'
import { resolveStablePaneOwner } from './stable-owner'

/** Live or restored agent bindings hold launch panes; failed evidence reads leave the spawn unchanged. */
export function agentLaunchPaneLiveness(
  deps: { runtime?: OmniRuntimeService; store?: Store },
  pane: { worktreeId: string; tabId: string; leafId: string; connectionId?: string | null }
): IsAgentLaunchPaneLive {
  const { runtime, store } = deps
  const paneKey = makePaneKey(pane.tabId, pane.leafId)
  return () => {
    try {
      return (
        (runtime?.hasLiveTerminalForPaneKey(paneKey) ?? false) ||
        resolveStablePaneOwner(runtime, store, paneKey, pane.worktreeId, pane.connectionId) !== null
      )
    } catch {
      return false
    }
  }
}
