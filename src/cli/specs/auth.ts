import type { CommandSpec } from '../discovery/command-spec'
import { CLI_GLOBAL_FLAGS as GLOBAL_FLAGS } from '../../shared/cli/cli-argument-boundary'

// Separate from `omni account` (agent accounts): this is the host's own Omni account.
export const AUTH_COMMAND_SPECS: CommandSpec[] = [
  {
    path: ['auth', 'login'],
    summary: "Sign this host's Omni in to your Omni account",
    usage: 'omni auth login [--org <id|name>] [--switch] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'org', 'switch'],
    notes: [
      'Prints a link to open in any browser, and a code. Sign in there, check the page shows the same code, and approve; nothing is pasted back.',
      'The running Omni on this host keeps the sign-in; this command never writes it. Start Omni on this host first.',
      '--switch replaces an account that is already signed in. --org picks the organization when you belong to more than one.'
    ],
    examples: ['omni auth login', 'omni auth login --org Acme', 'omni auth login --switch']
  },
  {
    path: ['auth', 'status'],
    summary: "Show which Omni account this host's Omni is signed in to",
    usage: 'omni auth status [--json]',
    allowedFlags: [...GLOBAL_FLAGS],
    notes: ['Exits 0 when signed in and 1 otherwise.'],
    examples: ['omni auth status']
  },
  {
    path: ['auth', 'logout'],
    summary: "Sign this host's Omni out of its Omni account",
    usage: 'omni auth logout [--json]',
    allowedFlags: [...GLOBAL_FLAGS],
    examples: ['omni auth logout']
  }
]
