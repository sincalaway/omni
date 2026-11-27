import { OMNI_AGENT_SESSION_ID_ENV } from '../../../../shared/agent-session/lifecycle/launch/agent-session-caller-env'
import { CLAUDE_HOOK_PLUGIN_DIR_ENV } from '../../../../shared/agent-hook-listener/providers/claude/claude-hook-plugin'
import { OMNI_STRUCTURED_SESSION_ENV } from '../../../../shared/agent-launch/environment/structured-session-marker'
import {
  OMNI_SCRUB_SAFE_LAUNCH_ENV,
  OMNI_SCRUB_SAFE_PANE_ENV
} from '../../../../shared/agent-hook-listener/transport/agent-hook-scrub-safe-env'

export const AGENT_HOOK_RUNTIME_ENV_KEYS = [
  'OMNI_AGENT_HOOK_PORT',
  'OMNI_AGENT_HOOK_TOKEN',
  'OMNI_AGENT_HOOK_ENV',
  'OMNI_AGENT_HOOK_VERSION',
  'OMNI_AGENT_HOOK_TRANSPORT',
  'OMNI_AGENT_HOOK_ENDPOINT',
  CLAUDE_HOOK_PLUGIN_DIR_ENV,
  // Remove the reverted inherited path still present in older PTYs (#2778).
  'OMNI_CLAUDE_AGENT_STATUS_SETTINGS'
] as const

export const AGENT_PANE_HOOK_ENV_KEYS = [
  'OMNI_PANE_KEY',
  'OMNI_TAB_ID',
  'OMNI_WORKTREE_ID',
  'OMNI_AGENT_LAUNCH_TOKEN',
  OMNI_SCRUB_SAFE_PANE_ENV,
  OMNI_SCRUB_SAFE_LAUNCH_ENV,
  ...AGENT_HOOK_RUNTIME_ENV_KEYS
] as const

// Inherited structured-session IDs would make every pane claim the parent orchestration caller.
export const OMNI_AGENT_SESSION_CALLER_ENV_KEYS = [
  OMNI_AGENT_SESSION_ID_ENV,
  OMNI_STRUCTURED_SESSION_ENV
] as const
