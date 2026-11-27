import { pairedRuntimeConnectionFromOffer } from '../../../shared/remote-runtime/pairing/paired-runtime-connection'
import { parsePairingCode } from '../../../shared/remote-runtime/pairing/pairing'
import type { PairingOffer } from '../../../shared/remote-runtime/pairing/mobile-relay-pairing-offer'
import type { ServeReadiness } from '../../server/serve-readiness'
import {
  omnidIdentityRefusal,
  verifyOmnidPairingIdentity,
  type OmnidTunnelIdentity
} from '../../managed-server/lifecycle/omnid-managed-tunnel-identity'
import { tunneledOmnidPairingCode } from '../../managed-server/lifecycle/omnid-tunneled-pairing'
import { getPreferredPairingOffer } from '../../../shared/remote-runtime/host-catalog/runtime-environments'
import {
  buildWithPairingRepair,
  type ManagedOmnidPairingRecovery
} from '../../managed-server/lifecycle/omnid-managed-tunnel-pairing-recovery'
import type { WslOmnidLaunch } from './wsl-omnid-launch-contract'

/** The managed repair gate a refused enrolled token goes through, for one WSL host. */
export type WslOmnidPairingRecovery = Omit<ManagedOmnidPairingRecovery, 'ensure'> & {
  environmentId: string
}

/** Reconnect with enrolled token/pinned host key. Repair refusal once through the gate and verify the replacement; startup offers are for enrollment only. */
export async function resolveWslOmnidPairing(
  launch: Extract<WslOmnidLaunch, { outcome: 'ready' }>,
  localPort: number,
  paired: PairingOffer | null,
  verifyIdentity = verifyWslOmnidIdentity,
  recovery?: WslOmnidPairingRecovery
): Promise<string> {
  const verified = (offer: PairingOffer | null) =>
    verifyWslOmnidPairing(launch, localPort, offer, verifyIdentity)
  // First-time pairing has no enrolled token to repair.
  if (!recovery || !paired) {
    return verified(paired)
  }
  let pairingOffer = ''
  await buildWithPairingRepair(
    {
      ...recovery,
      ensure: async (environment) => {
        pairingOffer = await verified(getPreferredPairingOffer(environment))
      }
    },
    recovery.environmentId,
    async () => {
      pairingOffer = await verified(paired)
    }
  )
  return pairingOffer
}

async function verifyWslOmnidPairing(
  launch: Extract<WslOmnidLaunch, { outcome: 'ready' }>,
  localPort: number,
  paired: PairingOffer | null,
  verifyIdentity: typeof verifyWslOmnidIdentity
): Promise<string> {
  const pairingOffer = tunneledOmnidPairingCode(launch.readiness, localPort, paired)
  const identity = await verifyIdentity(pairingOffer, launch.readiness)
  if (identity.verdict === 'foreign' || identity.verdict === 'unpaired') {
    throw omnidIdentityRefusal(launch.port, identity)
  }
  if (identity.verdict === 'unreachable') {
    console.warn(
      `[wsl] Omni server in ${launch.distro} did not answer its bridge: ${identity.detail}`
    )
  }
  return pairingOffer
}

/** Whether the server behind a WSL bridge is the omnid that published `readiness`. */
export async function verifyWslOmnidIdentity(
  pairingOffer: string,
  readiness: ServeReadiness
): Promise<OmnidTunnelIdentity> {
  const offer = parsePairingCode(pairingOffer)
  return offer
    ? verifyOmnidPairingIdentity(pairedRuntimeConnectionFromOffer(offer), {
        runtimeId: readiness.runtimeId || null
      })
    : { verdict: 'foreign', detail: 'The Omni server in WSL published an invalid pairing offer.' }
}
