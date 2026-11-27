/** Omni's Claude status hooks as a plugin folder, for a Claude whose config folder Omni never hooked. */
export const CLAUDE_HOOK_PLUGIN_DIR_ENV = 'OMNI_CLAUDE_HOOK_PLUGIN_DIR'

export const CLAUDE_HOOK_PLUGIN_NAME = 'omni-status-hooks'

// Base64 of the fixed `$ProgressPreference='SilentlyContinue'; ` lead every Omni -EncodedCommand hook starts with.
const OMNI_ENCODED_HOOK_LEAD =
  'JABQAHIAbwBnAHIAZQBzAHMAUAByAGUAZgBlAHIAZQBuAGMAZQA9ACcAUwBpAGwAZQBuAHQAbAB5AEMAbwBuAHQAaQBuAHUAZQAnADsA'

/** Matches any Omni-managed hook command in a settings file: script paths with either separator (JSON-escaped), the native .exe, encoded PowerShell. */
export const CLAUDE_MANAGED_HOOK_COMMAND_PATTERN = String.raw`\.omni.{1,2}agent-hooks|omni-agent-hook\.exe|-EncodedCommand ${OMNI_ENCODED_HOOK_LEAD}`
