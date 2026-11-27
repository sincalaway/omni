import type { WslHostDeferredUpdate } from '../../../shared/remote-runtime/wsl-hosts/wsl-host-types'
import type { PairingOffer } from '../../../shared/remote-runtime/pairing/mobile-relay-pairing-offer'
import type { OmnidTunnelIdentity } from '../../managed-server/lifecycle/omnid-managed-tunnel-identity'
import type { ServeReadiness } from '../../server/serve-readiness'
import type { OmnidHostTransport } from '../../managed-server/install/omnid-host-transport'
import type { StartedPortForward } from '../../ssh/port-forwarding/ssh-port-forward-provider'
import type { WslDistroHolder } from '../discovery/wsl-distro-holder-types'
import type { WslOmnidConnectionStatus } from './wsl-omnid-connection-status'
import type { WslOmnidDeployOptions, WslOmnidLaunch } from './wsl-omnid-launch-contract'
import type { WslOmnidHostTarget } from './wsl-omnid-host-target'
import type { WslOmnidPairingRecovery } from './wsl-omnid-pairing-identity'
import type { WslOmnidStdioBridgeOptions } from './wsl-omnid-stdio-bridge'

/** One open bridge to a distro's omnid, as the connection manager publishes it. */
export type WslOmnidConnection = {
  distro: string
  environmentId: string
  /** The loopback port on this machine the pairing offer points at. */
  localPort: number
  /** omnid's port inside the distro. */
  remotePort: number
  fullVersion: string
  /** omnid's pid inside the distro, from its pid file; null when unreadable. */
  pid: number | null
  /** omnid's pairing code, with its endpoint rewritten to `ws://127.0.0.1:<localPort>`. */
  pairingOffer: string
  /** An app update the incumbent `fullVersion` is waiting to take (live terminals). */
  deferredUpdate: WslHostDeferredUpdate | null
  close(): Promise<void>
}

export type WslOmnidConnectionDependencies = {
  holder?: WslDistroHolder
  getPairingOffer?: (environmentId: string) => PairingOffer | null | Promise<PairingOffer | null>
  /** The bridge port the host's record saved: rebinding it keeps the pairing across app restarts. */
  recordedLocalPort?: (environmentId: string) => number | null | Promise<number | null>
  deployAndLaunch?: (distro: string, options: WslOmnidDeployOptions) => Promise<WslOmnidLaunch>
  createTransport?: (target: WslOmnidHostTarget) => OmnidHostTransport
  listen?: (
    transport: OmnidHostTransport,
    options: WslOmnidStdioBridgeOptions
  ) => Promise<StartedPortForward>
  verifyIdentity?: (pairingOffer: string, readiness: ServeReadiness) => Promise<OmnidTunnelIdentity>
  /** Re-pairs a refused enrolled token; without it a refusal fails the connect. */
  pairingRecovery?: Omit<WslOmnidPairingRecovery, 'environmentId'>
  /** A connection (re)opened, its offer changed, or its status moved; null once it closed. */
  onChange?: (
    distro: string,
    connection: WslOmnidConnection | null,
    status: WslOmnidConnectionStatus
  ) => void
}
