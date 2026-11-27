import type { ServeReadiness } from '../../server/serve-readiness'
import type { OmniRuntimeRpcServer } from '../../runtime/rpc/server/runtime-rpc'
import { buildServePairingReadiness } from '../../server/serve-pairing-readiness'
import type { OmnidHealth } from '../diagnostics/omnid-health'
import type { OmnidOptions } from './omnid-start-contract'

export async function buildOmnidServeReadiness(input: {
  options: OmnidOptions
  runtimeId: string
  rpc: Pick<OmniRuntimeRpcServer, 'getWebSocketEndpoint' | 'createPairingOffer'>
  collectHealth: () => Promise<OmnidHealth>
}): Promise<ServeReadiness> {
  return {
    runtimeId: input.runtimeId,
    ...(await buildServePairingReadiness(input.options, input.rpc)),
    // WSL CLI reconciliation runs only in desktop launch, so no repair is pending here.
    managedWslCliReconciliation: 'settled',
    // Deployers inspect readiness health to reject hosts whose terminal daemon is unavailable.
    health: await input.collectHealth()
  }
}
