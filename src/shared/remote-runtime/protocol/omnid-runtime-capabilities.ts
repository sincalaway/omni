// Older hosts lack terminalCensus; absent capability means unverifiable, never zero terminals.
export const OMNID_TERMINAL_CENSUS_RUNTIME_CAPABILITY = 'omnid.terminal-census.v1' as const

// Absent capability refuses migration operations instead of calling missing methods on older hosts.
export const OMNID_MIGRATION_CATALOG_RUNTIME_CAPABILITY = 'omnid.migration-catalog.v1' as const

// Abort by reference releases fences whose manifest cannot fit a request (before #30836). Older hosts lack this method.
export const OMNID_MIGRATION_CATALOG_ABORT_BY_REFERENCE_RUNTIME_CAPABILITY =
  'omnid.migration-catalog-abort-by-reference.v1' as const

// Gate each non-SSH source kind: older destinations strip source.kind and could misread WSL as SSH.
// Advertise local-wsl only once the destination parses that discriminator.
export const OMNID_MIGRATION_LOCAL_WSL_SOURCE_RUNTIME_CAPABILITY =
  'omnid.migration-source.local-wsl.v1' as const

// The blob channel also requires each installed kind’s omnid.migration-blob.<kind>.v1 capability.
export const OMNID_MIGRATION_BLOB_CHANNEL_RUNTIME_CAPABILITY = 'omnid.migration-blob.v1' as const

// Push desktop-owned host accounts (WSL) only to hosts supporting accounts.setHostLaunchEnv.
export const HOST_ACCOUNT_LAUNCH_ENV_RUNTIME_CAPABILITY = 'accounts.host-launch-env.v1' as const

// settings.update accepts nativeChatAutoName, so a WSL host's chat naming follows the desktop switch.
export const HOST_CHAT_AUTO_NAME_SETTING_RUNTIME_CAPABILITY =
  'settings.native-chat-auto-name.v1' as const

// Older omnids reject --reclaim-stale-lock; without this capability offer manual instructions.
export const OMNID_STALE_LOCK_RECLAIM_RUNTIME_CAPABILITY = 'omnid.stale-lock-reclaim.v1' as const

// A WSL host's Remove asks host.peerDesktops before ending a server other desktops may share.
export const OMNID_PEER_DESKTOPS_RUNTIME_CAPABILITY = 'omnid.peer-desktops.v1' as const

// A socket whose handshake carries the passive client capability only watches: idle exit ignores it.
// Advertised so a client can tell whether its passive socket will be ignored; sending it is always safe.
export const OMNID_IDLE_PASSIVE_CLIENTS_RUNTIME_CAPABILITY =
  'omnid.idle-passive-clients.v1' as const
export const IDLE_PASSIVE_CLIENT_CAPABILITY = 'client.idle-passive.v1' as const

// A desktop control socket that may stay open while its host idles: the socket alone doesn't hold
// idle exit, but its ordinary requests still count as use (probes, declarations, streams don't).
// Not the passive capability: older omnids would ignore every request on it.
export const OMNID_IDLE_PASSIVE_CONTROL_RUNTIME_CAPABILITY =
  'omnid.idle-passive-control.v1' as const
export const IDLE_PASSIVE_CONTROL_CLIENT_CAPABILITY = 'client.idle-passive-control.v1' as const

export const OMNID_RUNTIME_CAPABILITIES = [
  OMNID_STALE_LOCK_RECLAIM_RUNTIME_CAPABILITY,
  OMNID_TERMINAL_CENSUS_RUNTIME_CAPABILITY,
  OMNID_MIGRATION_CATALOG_RUNTIME_CAPABILITY,
  OMNID_MIGRATION_CATALOG_ABORT_BY_REFERENCE_RUNTIME_CAPABILITY,
  HOST_ACCOUNT_LAUNCH_ENV_RUNTIME_CAPABILITY,
  HOST_CHAT_AUTO_NAME_SETTING_RUNTIME_CAPABILITY,
  OMNID_PEER_DESKTOPS_RUNTIME_CAPABILITY,
  OMNID_IDLE_PASSIVE_CLIENTS_RUNTIME_CAPABILITY,
  OMNID_IDLE_PASSIVE_CONTROL_RUNTIME_CAPABILITY
] as const
