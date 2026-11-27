import type { CommandSpec } from '../discovery/command-spec'
import { CLI_GLOBAL_FLAGS as GLOBAL_FLAGS } from '../../shared/cli/cli-argument-boundary'

export const PORTS_COMMAND_SPECS: CommandSpec[] = [
  {
    path: ['ports'],
    summary: 'List the listening ports Omni detected for a workspace',
    usage: 'omni ports [--worktree <selector>] [--all] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'worktree', 'all'],
    notes: [
      'Defaults to the Omni workspace that contains the current directory.',
      'Scans the host the workspace runs on and lists the ports Omni tied to it, by process working directory (match=cwd) or command line (match=command).',
      '--all lists every listener found on that host, including other workspaces and processes Omni could not tie to one. A native folder workspace needs --all, because Omni does not tie ports to folders.',
      'url is the address the dev server printed in an Omni terminal; it is missing when Omni did not see one.'
    ],
    examples: [
      'omni ports',
      'omni ports --worktree branch:feature/login --json',
      'omni ports --all',
      "omni ports --json | jq -r '.result.ports[0].advertisedUrl'"
    ]
  }
]
