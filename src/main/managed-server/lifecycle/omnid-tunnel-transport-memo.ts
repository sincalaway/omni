export type OmnidTunnelTransport = 'tcp_forward' | 'stdio_bridge'

const transports = new Map<string, OmnidTunnelTransport>()

export function rememberOmnidTunnelTransport(
  targetId: string,
  transport: OmnidTunnelTransport
): void {
  transports.set(targetId, transport)
}

export function knownOmnidTunnelTransport(targetId: string): OmnidTunnelTransport | null {
  return transports.get(targetId) ?? null
}
