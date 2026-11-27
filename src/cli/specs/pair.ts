import type { CommandSpec } from '../discovery/command-spec'
import { CLI_GLOBAL_FLAGS as GLOBAL_FLAGS } from '../../shared/cli/cli-argument-boundary'

export const PAIR_COMMAND_SPECS: CommandSpec[] = [
  {
    path: ['pair'],
    summary:
      'Pair a phone or another Omni with the Omni already running here, without restarting it',
    usage:
      'omni pair [--mobile [--relay]] [--address <host>] [--grant-desktop-control] [--rotate] [--json]',
    allowedFlags: [
      ...GLOBAL_FLAGS,
      'mobile',
      'relay',
      'address',
      'grant-desktop-control',
      'rotate'
    ],
    notes: [
      'Asks the Omni running for this profile (desktop app, `omni serve`, or its service) for a pairing offer. Nothing restarts and existing clients stay connected.',
      'Without --mobile it prints an access link for another Omni (Settings → Remote Omni Servers → Add Server). --mobile prints a QR code and link for Omni Mobile.',
      '--address is the host or IP the client should dial, such as a Tailscale address. Without it Omni picks this machine’s default LAN address.',
      'The first network pairing makes a loopback-only Omni listen on every interface, as pairing from the desktop app does.',
      'Mobile pairing is LAN-only (same network or tailnet) unless --relay is given; Relay needs this host’s Omni signed in (`omni auth login`).',
      'An unused offer is reused until --rotate replaces it. After Omni restarts it can’t be printed again, so a new one is made and the earlier link keeps working until --rotate. Clients that already paired keep their access.',
      "--grant-desktop-control lets Omni drive this machine's desktop (omni computer) for the paired Omni. Off, Omni won't do it for the client; anything with a terminal here can. It applies only to an access link, not to a phone.",
      'Paired clients and phones can’t create offers through Omni, but anything with a terminal here can. Revoking a paired client also revokes links made from terminals it opened.'
    ],
    examples: [
      'omni pair --mobile',
      'omni pair --mobile --address 100.64.1.20',
      'omni pair --address 100.64.1.20',
      'omni pair --mobile --rotate --json'
    ]
  }
]
