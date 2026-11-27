import type { CommandSpec } from '../discovery/command-spec'
import { LOCAL_COMMAND_FLAGS } from '../arguments/args'

export const AGENT_HOOK_COMMAND_SPECS: CommandSpec[] = [
  {
    path: ['agent', 'hooks', 'prepare-codex'],
    summary: "Prepare a WSL pane's Omni-managed Codex home before a shell launch",
    usage: 'omni agent hooks prepare-codex',
    allowedFlags: [...LOCAL_COMMAND_FLAGS]
  },
  {
    path: ['agent', 'hooks', 'status'],
    summary: 'Show whether Omni-managed agent status hooks are enabled',
    usage: 'omni agent hooks status [--json]',
    allowedFlags: [...LOCAL_COMMAND_FLAGS],
    examples: ['omni agent hooks status', 'omni agent hooks status --json']
  },
  {
    path: ['agent', 'hooks', 'off'],
    summary: 'Disable Omni-managed agent status hooks and remove local hook entries',
    usage: 'omni agent hooks off [--json]',
    allowedFlags: [...LOCAL_COMMAND_FLAGS],
    examples: ['omni agent hooks off']
  },
  {
    path: ['agent', 'hooks', 'on'],
    summary: 'Enable Omni-managed agent status hooks',
    usage: 'omni agent hooks on [--json]',
    allowedFlags: [...LOCAL_COMMAND_FLAGS],
    examples: ['omni agent hooks on']
  }
]
