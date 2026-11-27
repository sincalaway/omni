import { hostMallocTunablesLaunchEnv } from '../../memory/host-malloc-tunables'
import type { OmnidHostTransport } from '../../managed-server/install/omnid-host-transport'

/** An older slot would leak GLIBC_TUNABLES to user shells, so only this build's own slot gets it. */
export function withOwnBuildLaunchEnv<T extends OmnidHostTransport>(
  conn: T,
  ownBuildVersion: () => string | null
): T {
  const omnidLaunchEnv: OmnidHostTransport['omnidLaunchEnv'] = async (launch) => [
    ...((await conn.omnidLaunchEnv?.(launch)) ?? []),
    ...(launch.fullVersion === ownBuildVersion() ? hostMallocTunablesLaunchEnv() : [])
  ]
  // Delegate rather than spread so prototype methods survive; #private fields would still need explicit forwarding.
  return Object.create(conn, { omnidLaunchEnv: { value: omnidLaunchEnv } })
}
