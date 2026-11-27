/** How this copy of Omni was installed; decides the last step the user takes to delete the app. */
export type OmniUninstallInstallKind =
  | 'mac-app'
  | 'mac-homebrew'
  | 'windows-installer'
  | 'linux-appimage'
  | 'linux-package'
  | 'unknown'

/** One part of the cleanup, run in this order. */
export type OmniUninstallStep =
  | 'agent-hooks'
  | 'cli-command'
  | 'background-service'
  | 'hook-scripts'
  | 'ssh-hosts'
  | 'terminal-daemon'

export const OMNI_UNINSTALL_STEPS: readonly OmniUninstallStep[] = [
  'agent-hooks',
  'cli-command',
  'background-service',
  'hook-scripts',
  'ssh-hosts',
  // Last, so no other step depends on it; it ends the user's open terminals.
  'terminal-daemon'
]

/**
 * `kept-shared`: another Omni build still uses it, so it stays.
 * `needs-user`: Omni can't do it from here (an offline SSH host); the entry names what to run.
 */
export type OmniUninstallEntryState = 'present' | 'removed' | 'kept-shared' | 'needs-user' | 'error'

/** A file Omni changes; `omniData` is set when it sits in Omni's own data folder. */
export type OmniUninstallPath = {
  /** The full path, with the home folder shown as `~`. */
  path: string
  /** `relative` is the part after the account home or the data folder. */
  omniData: { kind: 'codex-account' | 'app-data'; relative: string } | null
}

export type OmniUninstallAgentEntry = {
  agent: string
  /** Every file Omni changes or deletes for this agent. */
  paths: OmniUninstallPath[]
  state: OmniUninstallEntryState
  /** One short line, e.g. "Permission denied". */
  detail: string | null
}

export type OmniUninstallHostEntry = {
  hostId: string
  label: string
  connected: boolean
  state: OmniUninstallEntryState
  detail: string | null
}

export type OmniUninstallSimpleEntry = {
  /** What the row shows on the right: a path, a command name, or a service label. */
  location: string
  state: OmniUninstallEntryState
  detail: string | null
}

/** What would change, and after a step runs, what did. Steps with nothing to do are null or empty. */
export type OmniUninstallPlan = {
  installKind: OmniUninstallInstallKind
  agents: OmniUninstallAgentEntry[]
  cliCommand: (OmniUninstallSimpleEntry & { commandName: string }) | null
  backgroundService: OmniUninstallSimpleEntry | null
  hookScripts: OmniUninstallSimpleEntry | null
  hosts: OmniUninstallHostEntry[]
  /** This machine's terminal daemon, present only while one is running; stopping it ends open terminals. */
  terminalDaemon: OmniUninstallSimpleEntry | null
  /** Set when another Omni build (stable, RC or dev) still uses the shared hooks. */
  otherOmniBuildName: string | null
  /** The app bundle, AppImage or install folder to reveal, when there is one. */
  appPath: string | null
  /** The command that deletes the app when the OS needs one (Homebrew, apt, dnf). */
  removeAppCommand: string | null
}

export type OmniUninstallRunStepArgs = {
  step: OmniUninstallStep
  /** Retry only these agents or hosts. */
  only?: string[]
}

export type OmniUninstallFinishAction = 'quit' | 'reveal-app' | 'open-windows-uninstaller'
