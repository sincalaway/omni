import type { OmnidMigrationManifest } from '../../../../../shared/omnid-migration/omnid-migration-manifest'
import type { PersistedState } from '../../../../../shared/omni-profiles/persisted-state-types'
import { subtractOmnidSourceWorktreeMetadata } from '../worktrees/omnid-source-worktree-metadata'
import { subtractOmnidMigrationSourceAutomationState } from '../automations/omnid-source-automation-subtraction'
import { subtractOmnidMigrationSourceWorkspaceSession } from '../sessions/omnid-source-workspace-session-subtraction'
import { subtractOmnidMigrationClientState } from '../clients/omnid-source-client-subtraction'

/** Mutate a delta-view copy only. */
export function subtractOmnidMigrationSourceDormantState(
  state: PersistedState,
  manifest: OmnidMigrationManifest
): void {
  // Include state a downgraded build added even when the manifest had none.
  subtractOmnidSourceWorktreeMetadata(state, manifest)
  subtractOmnidMigrationSourceAutomationState(state, manifest)
  const dormant = manifest.payload.dormantState
  if (!dormant) {
    return
  }
  dormant.worktreeLineage.forEach((entry) => delete state.worktreeLineageById[entry.sourceKey])
  dormant.workspaceLineage.forEach(
    (entry) => delete state.workspaceLineageByChildKey[entry.sourceKey]
  )
  for (const preset of dormant.sparsePresets) {
    const remaining = (state.sparsePresetsByRepo[preset.repoId] ?? []).filter(
      (entry) => entry.id !== preset.id
    )
    if (remaining.length > 0) {
      state.sparsePresetsByRepo[preset.repoId] = remaining
    } else {
      delete state.sparsePresetsByRepo[preset.repoId]
    }
  }
  for (const entry of dormant.retiredWorktreeNames) {
    delete state.retiredWorktreeNamesByRepo?.[entry.repoId]
  }
  subtractOmnidMigrationSourceWorkspaceSession(state, manifest)
  subtractOmnidMigrationClientState(state, manifest)
  // Retain snapshot files: the prior durable profile and rollback evidence can still reference them.
}
