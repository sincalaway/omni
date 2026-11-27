import type { OmniRuntimeService } from '../../runtime/omni-runtime'
import type { WorkspaceCleanupRunner } from './workspace-cleanup-runner'

// Keyed by runtime: desktop main and omnid each own one runner for their own repos.
const runners = new WeakMap<OmniRuntimeService, WorkspaceCleanupRunner>()

export function setWorkspaceCleanupRunner(
  runtime: OmniRuntimeService,
  runner: WorkspaceCleanupRunner
): void {
  runners.set(runtime, runner)
}

export function getWorkspaceCleanupRunner(
  runtime: OmniRuntimeService
): WorkspaceCleanupRunner | undefined {
  return runners.get(runtime)
}

export function requireWorkspaceCleanupRunner(runtime: OmniRuntimeService): WorkspaceCleanupRunner {
  const runner = runners.get(runtime)
  if (!runner) {
    throw new Error('Workspace cleanup is not running on this host.')
  }
  return runner
}
