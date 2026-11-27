/** C7 supplies visible demand; these production probes serve the WSL liveness supervisor. */
import {
  probeThenWatchWslOmnidBridges,
  type WslOmnidBridgeActivity
} from './wsl-omnid-bridge-activity'
import { pairedRuntimeConnectionFromOffer } from '../../../shared/remote-runtime/pairing/paired-runtime-connection'
import { parsePairingCode } from '../../../shared/remote-runtime/pairing/pairing'
import {
  type OmnidTerminalCensus,
  UNVERIFIABLE_OMNID_TERMINAL_CENSUS
} from '../../../shared/remote-runtime/omnid-lifecycle/omnid-terminal-census'
import { requestOmnidTerminalCensus } from '../../managed-server/lifecycle/omnid-terminal-census-client'
import { subscribeSystemPowerLifecycle } from '../../power/system-power-lifecycle'
import {
  deferUntilWslDistroRunning,
  readSettledConfirmedRunningWslDistros
} from '../discovery/wsl-background-distro-gate'
import type { WslDistroHolder } from '../discovery/wsl-distro-holder-types'
import { readWslGuestIdentity } from '../execution/wsl-guest-process-identity'
import type { WslOmnidConnection } from './wsl-omnid-connection-types'
import type { WslOmnidConnectionManager } from './wsl-omnid-connection'
import { defaultWslOmnidEnvironmentId } from './wsl-omnid-deploy'
import { EXIT_SETTLE_MS } from './wsl-omnid-liveness-evidence'
import { requireConfirmedRunning } from './wsl-omnid-connection-errors'
import { WslOmnidLivenessSupervisor } from './wsl-omnid-liveness-supervisor'
import { createWslOmnidHostTransport } from './wsl-omnid-host-transport'
import { openWslOmnidWatch } from './wsl-omnid-watch'
import { isWslHostIdleStopped } from '../host-lifecycle/wsl-host-idle-stop'

function transportFor(distro: string, environmentId = defaultWslOmnidEnvironmentId(distro)) {
  return createWslOmnidHostTransport({
    target: { kind: 'wsl', id: environmentId, distro, label: distro }
  })
}

/** Every session counts (activation time 0): liveness asks how many survived, not how new. */
function collectWslOmnidCensus(connection: WslOmnidConnection): Promise<OmnidTerminalCensus> {
  const offer = parsePairingCode(connection.pairingOffer)
  return offer
    ? requestOmnidTerminalCensus(pairedRuntimeConnectionFromOffer(offer), 0)
    : Promise.resolve(UNVERIFIABLE_OMNID_TERMINAL_CENSUS)
}

export function createWslOmnidLivenessSupervisor(options: {
  manager: WslOmnidConnectionManager
  bridgeActivity: WslOmnidBridgeActivity
  holder: WslDistroHolder
  hasUserVisibleWork: (distro: string) => boolean | Promise<boolean>
}): WslOmnidLivenessSupervisor {
  return new WslOmnidLivenessSupervisor({
    manager: options.manager,
    readRunning: ({ distro, exitedAt, probedAfter }) => {
      const settled =
        exitedAt === null || exitedAt === undefined ? undefined : exitedAt + EXIT_SETTLE_MS
      return readSettledConfirmedRunningWslDistros(
        distro,
        probedAfter === undefined ? settled : Math.max(settled ?? -Infinity, probedAfter)
      )
    },
    readIdentity: (distro, omnidPid) => readWslGuestIdentity(transportFor(distro), omnidPid),
    openWatch: (connection) =>
      probeThenWatchWslOmnidBridges(
        () =>
          openWslOmnidWatch(
            transportFor(connection.distro, connection.environmentId),
            connection.remotePort
          ),
        options.bridgeActivity,
        connection.environmentId
      ),
    collectCensus: collectWslOmnidCensus,
    hasUserVisibleWork: options.hasUserVisibleWork,
    // Registered hosts use the default id; the idle-stop close lands before the exit's settle ends.
    wasIdleStopped: (distro) => isWslHostIdleStopped(defaultWslOmnidEnvironmentId(distro)),
    deferUntilRunning: deferUntilWslDistroRunning,
    requireRunning: async (distro) =>
      requireConfirmedRunning(await readSettledConfirmedRunningWslDistros(distro), distro),
    // Liveness is background work: the holder may re-spawn only into a distro that runs (E9).
    ensureHolder: (distro) =>
      options.holder.ensureHeld(distro, {
        requireRunning: async () =>
          requireConfirmedRunning(await readSettledConfirmedRunningWslDistros(distro), distro)
      }),
    subscribePower: subscribeSystemPowerLifecycle
  })
}
