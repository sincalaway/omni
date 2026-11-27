// Lost channels drop their sockets but keep the listener; tunnel reconnect logic owns recovery.
import { OmnidStdioBridgeUnavailableError } from '../../omnid/diagnostics/omnid-host-unavailable'
import type { OmnidHostTransport } from '../install/omnid-host-transport'
import {
  checkOmnidStdioBridge,
  openOmnidStdioBridgeChannel,
  resolveOmnidStdioBridge,
  type OmnidStdioBridge
} from './omnid-stdio-bridge'
import { listenOmnidStdioBridge } from './omnid-stdio-bridge-listener'

import type { RemoteCommandChannel } from '../install/remote-install-transport'
import type { SshConnection } from '../../ssh/connection/ssh-connection'
import type {
  PortForwardStartOptions,
  SshPortForwardProvider,
  StartedPortForward
} from '../../ssh/port-forwarding/ssh-port-forward-provider'

export type OmnidStdioBridgeDependencies = {
  resolveBridge: (conn: OmnidHostTransport, port: number) => Promise<OmnidStdioBridge>
  checkBridge: (conn: OmnidHostTransport, bridge: OmnidStdioBridge) => Promise<unknown>
  openChannel: (conn: OmnidHostTransport, bridge: OmnidStdioBridge) => Promise<RemoteCommandChannel>
}

export const OMNID_STDIO_BRIDGE_DEPENDENCIES: OmnidStdioBridgeDependencies = {
  resolveBridge: resolveOmnidStdioBridge,
  checkBridge: checkOmnidStdioBridge,
  openChannel: openOmnidStdioBridgeChannel
}

export class OmnidStdioBridgePortForwardProvider implements SshPortForwardProvider {
  constructor(
    private readonly dependencies: OmnidStdioBridgeDependencies = OMNID_STDIO_BRIDGE_DEPENDENCIES
  ) {}

  canHandle(conn: SshConnection): boolean {
    return conn.getClient() !== null || conn.usesSystemSshTransport()
  }

  start(conn: SshConnection, options: PortForwardStartOptions): Promise<StartedPortForward> {
    return startOmnidStdioBridge(conn, options, this.dependencies)
  }
}

export async function startOmnidStdioBridge(
  host: OmnidHostTransport,
  options: PortForwardStartOptions,
  deps: OmnidStdioBridgeDependencies,
  maxChannels?: number
): Promise<StartedPortForward> {
  let bridge: Promise<OmnidStdioBridge> | null = null
  // Retry failed bridge resolution on the next socket.
  const resolveBridge = (): Promise<OmnidStdioBridge> => {
    bridge ??= deps.resolveBridge(host, options.remotePort).catch((error: unknown) => {
      bridge = null
      throw error
    })
    return bridge
  }
  try {
    await deps.checkBridge(host, await resolveBridge())
  } catch (error) {
    if (error instanceof OmnidStdioBridgeUnavailableError) {
      throw error
    }
    // Lost contact does not prove bridge absence; let new sockets resolve it again.
    console.warn('[ssh] Omni stdio bridge check was unverifiable:', error)
  }
  return listenOmnidStdioBridge(
    options,
    async () => {
      const resolved = await resolveBridge()
      return { channel: await deps.openChannel(host, resolved), mode: resolved.mode }
    },
    maxChannels
  )
}
