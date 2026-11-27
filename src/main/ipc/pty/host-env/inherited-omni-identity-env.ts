// Who an Omni child is: its terminal, pane, chat session, launch, hook channel, bot, agent team, host
// stamp and remote target. Each child gets these from the Omni that starts it. A host process (the
// desktop app, Electron serve, omnid, the terminal daemon) is never such a child itself, so any copy it
// inherited names a terminal or agent of whichever Omni launched it, and a child holding it could pass
// as that owner terminal.
import {
  BOT_TOOLS_TOKEN_ENV,
  MCP_TOKEN_ENV,
  OMNI_AGENT_SESSION_SPAWN_TOKEN_ENV,
  OMNI_AGENT_SESSION_TOOL_TOKEN_ENV
} from '../../../../shared/agent-session/lifecycle/launch/agent-session-caller-env'
import {
  ORCHESTRATION_COMPATIBILITY_ATTACHMENT_ENV,
  ORCHESTRATION_COMPATIBILITY_HOST_ID_ENV,
  ORCHESTRATION_COMPATIBILITY_HOST_INCARNATION_ENV,
  ORCHESTRATION_COMPATIBILITY_HOST_KIND_ENV
} from '../../../../shared/orchestration/orchestration-compatibility-evidence'
import { AGENT_PANE_HOOK_ENV_KEYS, OMNI_AGENT_SESSION_CALLER_ENV_KEYS } from './spawn-env-keys'

/** Which runtime the `omni` CLI targets; an inherited one points a child's CLI at another Omni. */
export const REMOTE_RUNTIME_SELECTOR_ENV_KEYS = [
  'OMNI_ENVIRONMENT',
  'OMNI_PAIRING_CODE',
  'OMNI_REMOTE_PAIRING'
] as const

/** Set on an agent-teams leader pane (claude-agent-teams-service.ts). */
export const AGENT_TEAMS_TEAM_ID_ENV = 'OMNI_AGENT_TEAMS_TEAM_ID'

export const INHERITED_OMNI_IDENTITY_ENV_KEYS = [
  'OMNI_TERMINAL_HANDLE',
  ...AGENT_PANE_HOOK_ENV_KEYS,
  ...OMNI_AGENT_SESSION_CALLER_ENV_KEYS,
  OMNI_AGENT_SESSION_SPAWN_TOKEN_ENV,
  OMNI_AGENT_SESSION_TOOL_TOKEN_ENV,
  // A pane's workspace scope (terminal-workspace-scope.ts).
  'OMNI_WORKSPACE_ID',
  'OMNI_PROJECT_GROUP_ID',
  'OMNI_WORKSPACE_ROOT',
  BOT_TOOLS_TOKEN_ENV,
  MCP_TOKEN_ENV,
  ...REMOTE_RUNTIME_SELECTOR_ENV_KEYS,
  AGENT_TEAMS_TEAM_ID_ENV,
  'OMNI_AGENT_TEAMS_TOKEN',
  'OMNI_AGENT_TEAMS_LEADER_PANE',
  'OMNI_AGENT_TEAMS_SHIM_DIR',
  // A WSL pane's host stamp (wsl-omni-env.ts).
  ORCHESTRATION_COMPATIBILITY_HOST_KIND_ENV,
  ORCHESTRATION_COMPATIBILITY_HOST_ID_ENV,
  ORCHESTRATION_COMPATIBILITY_HOST_INCARNATION_ENV,
  ORCHESTRATION_COMPATIBILITY_ATTACHMENT_ENV
] as const

/** Also a user's own override (claude-agent-teams-shim-env.ts), so dropped only beside a team's id. */
export const INHERITED_OMNI_TEAM_ENV_KEYS = ['OMNI_AGENT_TEAMS_SHIM_BIN'] as const

/** Run by each host process before it starts any child, so every spawn path starts from a clean env.
 *  The built Electron main runs the same drop from its banner (config/build-plugins). */
export function dropInheritedOmniIdentityEnv(env: NodeJS.ProcessEnv = process.env): void {
  if (env[AGENT_TEAMS_TEAM_ID_ENV]) {
    for (const key of INHERITED_OMNI_TEAM_ENV_KEYS) {
      delete env[key]
    }
  }
  for (const key of INHERITED_OMNI_IDENTITY_ENV_KEYS) {
    delete env[key]
  }
}
