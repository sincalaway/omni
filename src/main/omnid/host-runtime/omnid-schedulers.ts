import type { Store } from '../../persistence/loading-store/store'
import type { OmniRuntimeService } from '../../runtime/omni-runtime'
import { startWorkspaceCleanupRunner } from '../../workspaces/cleanup/workspace-cleanup-runner-startup'
import { getWorkspaceCleanupRunner } from '../../workspaces/cleanup/workspace-cleanup-runner-registry'
import { omnidAutomationsKeepHostBusy, startOmnidAutomations } from './omnid-automations'
import type { OmnidUsageClients } from './omnid-usage-service'

/** The host's own background jobs: automation schedules and workspace cleanup rules. */
export function startOmnidSchedulers(
  runtime: OmniRuntimeService,
  store: Store,
  usage: OmnidUsageClients,
  registerCleanup: (cleanup: () => void) => void
): void {
  startOmnidAutomations(runtime, store, usage, registerCleanup)
  const cleanupRunner = startWorkspaceCleanupRunner(runtime, store)
  registerCleanup(() => cleanupRunner?.stop())
}

/** A cleanup run mid-removal must finish before idle exit, like a pending automation run. */
export function omnidSchedulersKeepHostBusy(runtime: OmniRuntimeService, store: Store): boolean {
  return (
    omnidAutomationsKeepHostBusy(store) || getWorkspaceCleanupRunner(runtime)?.isRunning() === true
  )
}
