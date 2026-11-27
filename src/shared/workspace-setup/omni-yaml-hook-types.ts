export type SetupRunPolicy = 'ask' | 'run-by-default' | 'skip-by-default'
export type SetupAgentStartupPolicy = 'start-immediately' | 'wait-for-setup'
export type HookCommandSourcePolicy = 'shared-only' | 'local-only' | 'run-both'

export type OmniHooks = {
  scripts: {
    setup?: string // Runs after worktree is created
    archive?: string // Runs before worktree is archived
  }
  setupAgentStartupPolicy?: SetupAgentStartupPolicy
  issueCommand?: string // Shared default command for linked GitHub issues
  defaultTabs?: OmniDefaultTabTemplate[] // Terminal tabs to create once for a new worktree
  environmentRecipes?: OmniVmRecipe[] // Project-scoped per-workspace environment recipes
  environmentRecipeDiagnostics?: OmniVmRecipeDiagnostic[] // Non-fatal validation issues from environmentRecipes
  worktree?: OmniWorktreeDefaults // Project-scoped defaults applied when a worktree is created
}

export type OmniWorktreeDefaults = {
  // Share large rebuildable directories such as node_modules across worktrees instead of copying installs.
  sharedDirectories?: string[]
}

export type OmniDefaultTabTemplate = {
  title?: string
  color?: string
  command?: string
}

export type EphemeralVmCheckoutMode = 'omni-worktree' | 'provisioned-root'

export type OmniVmRecipe = {
  id: string
  name: string
  create: string
  checkoutMode?: EphemeralVmCheckoutMode
  description?: string
  suspend?: string
  resume?: string
  destroy?: string
  destroyDisabled?: boolean
  // Per-mode wall-clock limits; omni.yaml accepts one number for every mode or a per-mode map.
  timeoutSeconds?: OmniVmRecipeTimeoutSeconds
  // Opt-in allowlist of Omni's environment variables the scripts receive (plus a safe base set).
  // Omitted means scripts inherit the full environment.
  passEnv?: string[]
}

export type OmniVmRecipeLifecycleMode = 'create' | 'suspend' | 'resume' | 'destroy'

export type OmniVmRecipeTimeoutSeconds = Partial<Record<OmniVmRecipeLifecycleMode, number>>

export type OmniVmRecipeDiagnostic = {
  index: number
  field?: string
  message: string
}

export type RepoHookSettings = {
  // Retain the old hook-UI mode so persisted state reads without migration.
  mode: 'auto' | 'override'
  setupRunPolicy?: SetupRunPolicy
  setupAgentStartupPolicy?: SetupAgentStartupPolicy
  commandSourcePolicy?: HookCommandSourcePolicy
  scripts: {
    setup: string
    archive: string
  }
}

export type PersistedTrustedOmniHookEntry = {
  contentHash: string
  approvedAt: number
  /** Earlier approvals, newest first, so switching between branches' scripts doesn't re-prompt. */
  previousContentHashes?: string[]
}

export type PersistedTrustedOmniHookRepo = {
  all?: {
    approvedAt: number
  }
  setup?: PersistedTrustedOmniHookEntry
  archive?: PersistedTrustedOmniHookEntry
  issueCommand?: PersistedTrustedOmniHookEntry
  vmRecipe?: PersistedTrustedOmniHookEntry
}

export type PersistedTrustedOmniHooks = Record<string, PersistedTrustedOmniHookRepo>
