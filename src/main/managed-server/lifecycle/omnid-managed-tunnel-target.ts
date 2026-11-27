import {
  getPreferredPairingOffer,
  getRuntimeSshAccess,
  type KnownRuntimeEnvironment
} from '../../../shared/remote-runtime/host-catalog/runtime-environments'
import {
  readManagedOmnidPublishedKey,
  readManagedOmnidPublishedPort,
  resolveManagedOmnidTunnelPort,
  type OmnidTunnelPortInput
} from './omnid-managed-bound-port'
import {
  OmnidManagedIdentityError,
  omnidIdentityRefusal,
  verifyManagedOmnidTunnelIdentity,
  type OmnidTunnelIdentity
} from './omnid-managed-tunnel-identity'
import { managedOmnidSlot } from './omnid-managed-runtime-context'
import { OmnidCrashLoopError, wakeManagedOmnidUnlessCrashLooping } from './omnid-managed-crash-loop'
import { resolveOmnidRemoteContext } from '../install/omnid-remote-context'
import type { SshConnection } from '../../ssh/connection/ssh-connection'
import type { PortForwardEntry } from '../../../shared/remote-runtime/ssh/ssh-types'
import type { SshPortForwardManager } from '../../ssh/port-forwarding/ssh-port-forward'

export type OmnidManagedTunnelTargeting = {
  resolveRemotePort: (input: OmnidTunnelPortInput) => Promise<number>
  verifyIdentity: (environment: KnownRuntimeEnvironment) => Promise<OmnidTunnelIdentity>
  /** Wake only proven-stopped slots before rereading ports after foreign answers. */
  wakeStoppedServer?: (input: OmnidTunnelPortInput) => Promise<void>
  readPublishedPort?: (input: OmnidTunnelPortInput) => Promise<number | null>
  /** The server key this host's own slot publishes; null when unreadable. */
  readPublishedKey?: (input: OmnidTunnelPortInput) => Promise<string | null>
}

/** `replaced`: the host's own slot answers SSH with a server key other than the pinned one. */
export type OmnidForwardIdentity =
  | OmnidTunnelIdentity
  | { verdict: 'replaced'; detail: string; environment: { id: string; name: string } }

export const MANAGED_OMNID_TUNNEL_TARGETING: OmnidManagedTunnelTargeting = {
  resolveRemotePort: resolveManagedOmnidTunnelPort,
  verifyIdentity: verifyManagedOmnidTunnelIdentity,
  wakeStoppedServer: wakeStoppedManagedOmnidForTunnel,
  readPublishedPort: readManagedOmnidPublishedPort,
  readPublishedKey: readManagedOmnidPublishedKey
}

// Stopped slots may have lost their port; waking publishes a new free port for the reread.
async function wakeStoppedManagedOmnidForTunnel(input: OmnidTunnelPortInput): Promise<void> {
  const access = getRuntimeSshAccess(input.environment)
  if (!access) {
    return
  }
  let wake: Awaited<ReturnType<typeof wakeManagedOmnidUnlessCrashLooping>>
  try {
    const context = await resolveOmnidRemoteContext(input.target, input.connection)
    wake = await wakeManagedOmnidUnlessCrashLooping(
      input.environment.id,
      input.target.label,
      managedOmnidSlot(context, access.remotePort)
    )
  } catch (error) {
    // Failed wake does not settle identity; reread and validate the resulting forward.
    console.warn('[ssh] Could not start the managed Omni server behind a foreign answer:', error)
    return
  }
  // The crash-loop reason beats the foreign-port mismatch the reread would report.
  if (wake.outcome === 'crash-loop') {
    throw new OmnidCrashLoopError(wake.detail)
  }
}

/** Tests may trust persisted ports without an identity round trip. */
export const PERSISTED_PORT_TARGETING: OmnidManagedTunnelTargeting = {
  resolveRemotePort: async ({ environment }) => getRuntimeSshAccess(environment)?.remotePort ?? 0,
  verifyIdentity: async () => ({ verdict: 'verified' })
}

type VerifiedOmnidForwardArgs = {
  targetId: string
  connection: SshConnection
  forwards: SshPortForwardManager
  localPort: number
  label: string
  remotePort: number
  /** Without a reread, foreign answers fail immediately. */
  rereadRemotePort?: () => Promise<number>
  /** Omit when the caller validates identity itself. */
  verify?: (localPort: number) => Promise<OmnidForwardIdentity>
  stillCurrent: () => boolean | Promise<() => boolean>
}

export type OmnidTunnelStartChecks = Pick<
  VerifiedOmnidForwardArgs,
  'rereadRemotePort' | 'verify'
> & {
  /** Persisted preferred port when the server bound elsewhere. */
  preferredPort?: number
}

export async function environmentForwardChecks(
  targeting: OmnidManagedTunnelTargeting,
  input: OmnidTunnelPortInput
): Promise<Required<Pick<VerifiedOmnidForwardArgs, 'remotePort' | 'rereadRemotePort' | 'verify'>>> {
  return {
    remotePort: await targeting.resolveRemotePort(input),
    rereadRemotePort: async () => {
      await targeting.wakeStoppedServer?.(input)
      return targeting.resolveRemotePort(input)
    },
    verify: async () => {
      const identity = await targeting.verifyIdentity(input.environment)
      if (identity.verdict !== 'foreign' || !targeting.readPublishedKey) {
        return identity
      }
      // A refusal from the slot's own new server is a replaced pairing, not a port another Omni took.
      const publishedKey = await targeting.readPublishedKey(input)
      return publishedKey &&
        publishedKey !== getPreferredPairingOffer(input.environment).publicKeyB64
        ? { verdict: 'replaced', detail: identity.detail, environment: input.environment }
        : identity
    }
  }
}

/** Remove superseded forwards; retry foreign ports once. Pinned-server token refusals fail immediately. */
export async function forwardToVerifiedOmnid(
  args: VerifiedOmnidForwardArgs
): Promise<PortForwardEntry | null> {
  let remotePort = args.remotePort
  for (let attempt = 0; ; attempt++) {
    const forward = await addCurrentForward(args, remotePort)
    if (!forward) {
      return null
    }
    const identity = args.verify
      ? await args.verify(forward.localPort)
      : ({ verdict: 'verified' } as const)
    if (!(await prepareCurrentTunnelCheck(args.stillCurrent))()) {
      await args.forwards.removeForwardAndWait(forward.id)
      return null
    }
    if (identity.verdict === 'verified' || identity.verdict === 'unreachable') {
      if (identity.verdict === 'unreachable') {
        // Unreachable servers may be down or starting; this is not proof of a foreign server.
        console.warn(
          `[ssh] Managed Omni server did not answer through its tunnel: ${identity.detail}`
        )
      }
      return forward
    }
    await args.forwards.removeForwardAndWait(forward.id)
    // Token refusal from our pinned server is not a moved port; waking cannot repair pairing.
    if (identity.verdict === 'unpaired') {
      throw omnidIdentityRefusal(remotePort, identity)
    }
    // Rereading the port cannot reach the pinned server once the slot itself serves another key.
    if (identity.verdict === 'replaced') {
      throw OmnidManagedIdentityError.replacedServer(identity.environment, identity.detail)
    }
    const reread =
      attempt === 0 && args.rereadRemotePort ? await args.rereadRemotePort() : remotePort
    if (reread === remotePort || !(await prepareCurrentTunnelCheck(args.stillCurrent))()) {
      throw omnidIdentityRefusal(remotePort, identity)
    }
    remotePort = reread
  }
}

async function addCurrentForward(
  args: VerifiedOmnidForwardArgs,
  remotePort: number
): Promise<PortForwardEntry | null> {
  const forward = await args.forwards.addForward(
    args.targetId,
    args.connection,
    args.localPort,
    '127.0.0.1',
    remotePort,
    args.label
  )
  if (args.localPort !== 0 && forward.localPort !== args.localPort) {
    await args.forwards.removeForwardAndWait(forward.id)
    throw new Error('Managed Omni tunnel bound an unexpected local port.')
  }
  if (!(await prepareCurrentTunnelCheck(args.stillCurrent))()) {
    await args.forwards.removeForwardAndWait(forward.id)
    return null
  }
  return forward
}

async function prepareCurrentTunnelCheck(
  check: VerifiedOmnidForwardArgs['stillCurrent']
): Promise<() => boolean> {
  const current = await check()
  return typeof current === 'function' ? current : () => current
}
