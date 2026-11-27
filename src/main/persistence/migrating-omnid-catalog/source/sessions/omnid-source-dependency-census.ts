import type { OmnidMigrationManifest } from '../../../../../shared/omnid-migration/omnid-migration-manifest'
import {
  OMNID_MIGRATION_DEPENDENCY_KINDS,
  type OmnidMigrationDependencyKind
} from '../../../../../shared/omnid-migration/omnid-migration-preflight'
import type { PersistedState } from '../../../../../shared/omni-profiles/persisted-state-types'
import type { TerminalScrollbackSnapshotStorage } from '../../../../pty/scrollback/terminal-scrollback-snapshots'
import {
  inspectOmnidMigrationSourceSessions,
  type OmnidMigrationSourceSessionInspection
} from './omnid-source-session-dependencies'
import {
  collectOmnidMigrationSourceDormantState,
  omnidMigrationLeavesBehind
} from '../dormancy/omnid-source-dormant-state'
import {
  createOmnidMigrationSourceScope,
  omnidMigrationOwnerMatchesScope,
  omnidMigrationPartitionScope,
  type OmnidMigrationSourceScope
} from '../catalog/omnid-source-scope'
import { paneBelongsToTabs } from '../../../../../shared/workspace-session/workspace-session-pane-ownership'

export type OmnidMigrationSourceDependencyCensus = {
  totalCount: number
  counts: Record<OmnidMigrationDependencyKind, number>
  /** Blocker names and remedies where available. */
  names?: Partial<Record<OmnidMigrationDependencyKind, string[]>>
}

export function collectOmnidMigrationUntransferredDependencyCensus(
  state: PersistedState,
  manifest: OmnidMigrationManifest,
  storage?: TerminalScrollbackSnapshotStorage
): OmnidMigrationSourceDependencyCensus {
  const scope = createOmnidMigrationSourceScope({
    source: manifest.source,
    catalog: manifest.payload,
    repos: state.repos
  })
  const sessions = inspectOmnidMigrationSourceSessions(state, {
    hostId: scope.hostId,
    ownerMatches: (ownerKey, partitionHostId) =>
      omnidMigrationOwnerMatchesScope(
        ownerKey,
        omnidMigrationPartitionScope(scope, partitionHostId)
      )
  })
  const dormant = collectOmnidMigrationSourceDormantState(
    state,
    manifest.source,
    manifest.payload,
    storage,
    manifest.destinationEnvironmentId
  )
  const counts: Record<OmnidMigrationDependencyKind, number> = {
    ...dormant.blockedCounts,
    'terminal-lease': state.sshRemotePtyLeases.filter(
      (lease) => lease.targetId === scope.targetId && lease.state !== 'terminated'
    ).length,
    // Retained recoveries can stay behind; the terminal gate still requires exit.
    'terminal-recovery': omnidMigrationLeavesBehind(state, scope.targetId)
      ? 0
      : countTerminalRecoveryState(state, scope, sessions)
  }
  return {
    counts,
    totalCount: OMNID_MIGRATION_DEPENDENCY_KINDS.reduce((total, kind) => total + counts[kind], 0),
    names: {
      ...(dormant.blockedSessionItems.length > 0
        ? { 'workspace-session': dormant.blockedSessionItems }
        : {}),
      ...(dormant.runningAutomationItems.length > 0
        ? { 'automation-run': dormant.runningAutomationItems }
        : {})
    }
  }
}

// The terminal gate proves recovery leases exited; hook aliases add no independent terminal ownership.
function countTerminalRecoveryState(
  state: PersistedState,
  scope: OmnidMigrationSourceScope,
  sessions: OmnidMigrationSourceSessionInspection
): number {
  return state.migrationUnsupportedPtyEntries.filter(
    (entry) =>
      omnidMigrationOwnerMatchesScope(entry.worktreeId, scope) ||
      (entry.tabId ? sessions.tabIds.has(entry.tabId) : false) ||
      sessions.ptyIds.has(entry.ptyId) ||
      (entry.paneKey ? paneBelongsToTabs(entry.paneKey, sessions.tabIds) : false)
  ).length
}
