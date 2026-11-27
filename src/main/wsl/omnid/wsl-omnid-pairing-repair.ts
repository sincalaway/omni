/** Use the managed SSH repair gate for refused WSL enrollment: serialize, cap attempts and require the pinned host key. Read new offers inside the local distro. */
import { resolveEnvironment } from '../../../shared/remote-runtime/host-store/runtime-environment-store'
import {
  findWslHostDeployment,
  refreshWslHostPairing
} from '../../../shared/remote-runtime/host-store/runtime-environment-wsl-host-store'
import type { KnownRuntimeEnvironment } from '../../../shared/remote-runtime/host-catalog/runtime-environments'
import { readActiveManagedOmnidReadiness } from '../../managed-server/lifecycle/omnid-managed-bound-port'
import {
  ManagedOmnidPairingRepairs,
  type ManagedOmnidPairingRepairDeps
} from '../../managed-server/lifecycle/omnid-managed-pairing-repair'

import { OmnidManagedPairingRepairFailedError } from '../../managed-server/lifecycle/omnid-managed-pairing-repair-failure'
import { notifyManagedOmnidPairingRepaired } from '../../managed-server/lifecycle/omnid-managed-pairing-repaired-listener'
import type { WslOmnidHostTarget } from './wsl-omnid-host-target'
import { type WslOmnidHostTransport, createWslOmnidHostTransport } from './wsl-omnid-host-transport'
import type { WslOmnidPairingRecovery } from './wsl-omnid-pairing-identity'

type WslOmnidHostAccess = { target: WslOmnidHostTarget; connection: WslOmnidHostTransport }

export function liveWslOmnidPairingRepairDeps(
  userDataPath: string
): ManagedOmnidPairingRepairDeps<WslOmnidHostAccess> {
  const record = async (environmentId: string) => {
    const found = await findWslHostDeployment(userDataPath, environmentId)
    if (!found) {
      throw new OmnidManagedPairingRepairFailedError('this server is not a WSL host')
    }
    return found
  }
  return {
    resolve: async (environmentId) => await resolveEnvironment(userDataPath, environmentId),
    connect: async (environment: KnownRuntimeEnvironment) => {
      const target: WslOmnidHostTarget = {
        kind: 'wsl',
        id: environment.id,
        distro: (await record(environment.id)).distro,
        label: environment.name
      }
      return { target, connection: createWslOmnidHostTransport({ target }) }
    },
    readReadiness: async (access) => {
      try {
        return await readActiveManagedOmnidReadiness(access)
      } finally {
        access.connection.dispose()
      }
    },
    ports: async (environment) => {
      const found = await findWslHostDeployment(userDataPath, environment.id)
      return found ? { localPort: found.localPort, remotePort: found.remotePort } : null
    },
    refresh: async (environmentId, pairingCode) => {
      const { localPort, remotePort } = await record(environmentId)
      return (
        await refreshWslHostPairing(userDataPath, environmentId, {
          pairingCode,
          localPort,
          remotePort
        })
      ).environment
    },
    repaired: notifyManagedOmnidPairingRepaired,
    now: Date.now
  }
}

/** One gate per desktop, so the cap and a standing failure hold across every WSL connect. */
export function createWslOmnidPairingRecovery(
  userDataPath: string,
  deps: ManagedOmnidPairingRepairDeps<WslOmnidHostAccess> = liveWslOmnidPairingRepairDeps(
    userDataPath
  )
): Omit<WslOmnidPairingRecovery, 'environmentId'> {
  return { repairs: new ManagedOmnidPairingRepairs(deps), resolve: deps.resolve }
}
