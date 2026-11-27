// Preferred ports may belong to other runtimes; tunnel to the active slot's published bound port.
import {
  getRuntimeSshAccess,
  type KnownRuntimeEnvironment
} from '../../../shared/remote-runtime/host-catalog/runtime-environments'
import type { SshTarget } from '../../../shared/remote-runtime/ssh/ssh-types'
import type { ServeReadiness } from '../../server/serve-readiness'
import { managedOmnidInstallDir } from './omnid-managed-runtime-context'
import { resolveOmnidRemoteContext } from '../install/omnid-remote-context'
import {
  parseOmnidReadinessWaitOutput,
  readOmnidReadinessNowCommand
} from '../install/omnid-remote-readiness-wait'
import {
  execOmnidRemote,
  type OmnidRemoteExecTarget
} from '../install/omnid-remote-runtime-control'
import type { OmnidHostTarget, OmnidHostTransport } from '../install/omnid-host-transport'
import { parsePairingCode } from '../../../shared/remote-runtime/pairing/pairing'

export type OmnidTunnelPortInput = {
  environment: KnownRuntimeEnvironment
  target: SshTarget
  connection: OmnidHostTransport
}

export function omnidBoundPort(readiness: Pick<ServeReadiness, 'boundEndpoint'>): number | null {
  if (!readiness.boundEndpoint) {
    return null
  }
  try {
    const port = Number(new URL(readiness.boundEndpoint).port)
    return Number.isInteger(port) && port > 0 && port <= 65_535 ? port : null
  } catch {
    return null
  }
}

async function readManagedOmnidSlotReadiness(
  target: OmnidRemoteExecTarget & { remoteInstallDir: string }
): Promise<ServeReadiness | null> {
  const parsed = parseOmnidReadinessWaitOutput(
    target.host,
    await execOmnidRemote(
      target,
      readOmnidReadinessNowCommand(target.host, target.remoteInstallDir)
    )
  )
  return parsed.state === 'ready' ? parsed.readiness : null
}

export async function readActiveManagedOmnidReadiness(input: {
  target: OmnidHostTarget
  connection: OmnidHostTransport
}): Promise<ServeReadiness | null> {
  const context = await resolveOmnidRemoteContext(input.target, input.connection)
  const active = context.activationRecord.active
  if (!active) {
    return null
  }
  return readManagedOmnidSlotReadiness({
    conn: context.connection,
    host: context.host,
    remoteHome: context.remoteHome,
    remoteInstallDir: managedOmnidInstallDir(context, active)
  })
}

async function readActiveSlotBoundPort(input: OmnidTunnelPortInput): Promise<number | null> {
  if (!input.environment.omnidDeployment) {
    return null
  }
  const readiness = await readActiveManagedOmnidReadiness(input)
  return readiness ? omnidBoundPort(readiness) : null
}

export async function resolveManagedOmnidTunnelPort(input: OmnidTunnelPortInput): Promise<number> {
  const access = getRuntimeSshAccess(input.environment)
  if (!access) {
    throw new Error('Managed omnid environment is missing its SSH tunnel dependency.')
  }
  try {
    return (await readActiveSlotBoundPort(input)) ?? access.remotePort
  } catch (error) {
    // Post-forward identity validation still detects a wrong server when falling back.
    console.warn(
      '[ssh] Could not read the managed Omni server port; trying the preferred one:',
      error
    )
    return access.remotePort
  }
}

/** Missing or unreadable published ports never justify moving an existing tunnel. */
export async function readManagedOmnidPublishedPort(
  input: OmnidTunnelPortInput
): Promise<number | null> {
  try {
    return await readActiveSlotBoundPort(input)
  } catch {
    return null
  }
}

/** The server key the active slot offers to new pairings; null when unpublished or unreadable. */
export async function readManagedOmnidPublishedKey(
  input: OmnidTunnelPortInput
): Promise<string | null> {
  if (!input.environment.omnidDeployment) {
    return null
  }
  try {
    const readiness = await readActiveManagedOmnidReadiness(input)
    return readiness?.pairing.available
      ? (parsePairingCode(readiness.pairing.url)?.publicKeyB64 ?? null)
      : null
  } catch {
    return null
  }
}
