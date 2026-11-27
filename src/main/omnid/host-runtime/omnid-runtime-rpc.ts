import { OmniRuntimeRpcServer } from '../../runtime/rpc/server/runtime-rpc'
import type { OmniRuntimeService } from '../../runtime/omni-runtime'
import type { OmnidOptions } from '../serve-startup/omnid-start-contract'
import { resolveOmnidWebClientRoot } from '../serve-startup/omnid-command-arguments'
import {
  clearDesktopRuntimeFallbackPort,
  omnidWsPortOptions
} from '../serve-startup/omnid-ws-port-policy'

export function createOmnidRuntimeRpcServer(
  runtime: OmniRuntimeService,
  userDataPath: string,
  options: OmnidOptions,
  bindHost: string
): OmniRuntimeRpcServer {
  clearDesktopRuntimeFallbackPort(userDataPath)
  return new OmniRuntimeRpcServer({
    runtime,
    userDataPath,
    enableWebSocket: true,
    // Pin operator exposure across restarts; pairing must not silently widen a loopback bind.
    pinnedBindHost: bindHost,
    serveNetworkSources: {
      allowPublic: options.allowPublic === true,
      refusePublic: options.refusePublic === true,
      pairingAddress: options.pairingAddress ?? null
    },
    webClientRoot: resolveOmnidWebClientRoot(options.webClientRoot),
    ...omnidWsPortOptions(options.port)
  })
}
