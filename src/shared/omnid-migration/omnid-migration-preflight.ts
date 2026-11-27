import type { FolderWorkspace } from '../folder-workspaces/folder-workspace-types'
import type { Repo } from '../repository/repo-types'
import type { SavedPortForward, SshRemotePtyLease } from '../remote-runtime/ssh/ssh-types'

export const OMNID_MIGRATION_DEPENDENCY_KINDS = [
  'saved-port-forward',
  'terminal-lease',
  'terminal-recovery',
  'workspace-session',
  'worktree-metadata',
  'worktree-lineage',
  'workspace-lineage',
  'sparse-preset',
  'retired-worktree-name',
  'automation',
  'automation-run',
  'mobile-tab-selection',
  'ui-routing'
] as const

export type OmnidMigrationDependencyKind = (typeof OMNID_MIGRATION_DEPENDENCY_KINDS)[number]

export type OmnidMigrationDependency = {
  kind: OmnidMigrationDependencyKind
  count: number
  /** A bounded sample of what holds the reference, so the user can find and clear it. */
  names?: string[]
}

export type OmnidMigrationRepository = Pick<Repo, 'id' | 'path' | 'displayName' | 'kind'>
export type OmnidMigrationFolderWorkspace = Pick<FolderWorkspace, 'id' | 'name' | 'folderPath'>
export type OmnidMigrationTerminalLease = Pick<
  SshRemotePtyLease,
  'ptyId' | 'worktreeId' | 'tabId' | 'leafId' | 'state' | 'updatedAt'
>

export type OmnidMigrationBlocker =
  | {
      code: 'omnid_migration_target_not_found'
      category: 'registration'
    }
  | {
      code: 'omnid_migration_target_owned'
      category: 'exclusive-ownership'
      holder:
        | { kind: 'runtime'; runtimeId: string }
        | { kind: 'managed-server'; environmentId: string }
    }
  | {
      /** Owned by the asking environment, but no durable record of why. */
      code: 'omnid_migration_owner_unrecorded'
      category: 'exclusive-ownership'
    }
  | {
      code: 'omnid_migration_direct_ssh_repositories'
      category: 'drainable-static-state'
      repositories: OmnidMigrationRepository[]
    }
  | {
      code: 'omnid_migration_direct_ssh_folder_workspaces'
      category: 'drainable-static-state'
      folderWorkspaces: OmnidMigrationFolderWorkspace[]
    }
  | {
      code: 'omnid_migration_direct_ssh_terminal_leases'
      category: 'live-or-unverifiable'
      terminalLeases: OmnidMigrationTerminalLease[]
    }
  | {
      code: 'omnid_migration_saved_port_forwards'
      category: 'client-owned-state'
      portForwards: SavedPortForward[]
    }
  | {
      code: 'omnid_migration_dependent_state'
      category: 'client-owned-state'
      dependencies: OmnidMigrationDependency[]
    }
  | {
      code: 'omnid_migration_dependency_unverifiable'
      category: 'live-or-unverifiable'
      sources: OmnidMigrationDependencyKind[]
    }

export type OmnidMigrationPreflight = {
  targetId: string
  targetLabel: string | null
  claimable: boolean
  blockers: OmnidMigrationBlocker[]
}
