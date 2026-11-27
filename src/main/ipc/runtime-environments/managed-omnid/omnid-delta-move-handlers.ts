/** IPC for a host an older build changed after conversion: move its newer projects, or keep the server's. */
import { ipcMain } from 'electron'
import type {
  OmnidDeltaMovePreview,
  OmnidDeltaMoveResult
} from '../../../../shared/remote-runtime/omnid-lifecycle/omnid-managed-runtime'
import { listEnvironments } from '../../../../shared/remote-runtime/host-store/runtime-environment-store'
import { requireManagedOmnidInfrastructure } from '../../../managed-server/lifecycle/omnid-managed-runtime-context'
import { ensureOmnidManagedTunnel } from '../../../managed-server/lifecycle/omnid-managed-tunnel'
import {
  keepOmnidServerVersion,
  runOmnidDeltaMove
} from '../../../managed-server/migration/cutover/omnid-migration-delta-move'
import { planOmnidDeltaMove } from '../../../managed-server/migration/cutover/omnid-migration-delta-plan'
import { censusHostRelayTerminalsFor } from '../../../ssh/legacy-relay/endpoints/ssh-host-relay-census-for-target'
import {
  omnidMigrationDestinationFor,
  omnidServerAutomationEnablerFor
} from '../../../managed-server/lifecycle/omnid-runtime-conversion-wiring'
import { enableMovedOmnidAutomationsForTarget } from '../../../persistence/migrating-omnid-catalog/retained-source/omnid-migration-moved-automations'
import { requiredString } from './omnid-runtime-lifecycle-handlers'
import { publishResolvedChangedHostStatus } from './runtime-environment-managed-tunnel'
import { runTargetLifecycle } from '../../ssh/ssh-target-lifecycle-queue'

export function registerOmnidDeltaMoveHandlers(getUserDataPath: () => string): void {
  ipcMain.handle(
    'runtimeEnvironments:previewOmnidDeltaMove',
    (_event, args: { sshTargetId: string }): OmnidDeltaMovePreview => {
      const { store, target } = requireChangedHost(args)
      const plan = planOmnidDeltaMove(getUserDataPath(), store, target)
      const { sshTargetId, environmentId, added, notReflected, blockers } = plan
      return { sshTargetId, environmentId, added, notReflected, blockers }
    }
  )
  ipcMain.handle(
    'runtimeEnvironments:moveOmnidDelta',
    async (_event, args: { sshTargetId: string }): Promise<OmnidDeltaMoveResult> => {
      const userDataPath = getUserDataPath()
      const { store, claims, target } = requireChangedHost(args)
      const environment = (await listEnvironments(userDataPath)).find(
        (entry) => entry.id === target.omnidFence?.environmentId
      )
      if (!environment) {
        throw new Error('This host’s Omni server is no longer registered.')
      }
      const result = await runOmnidDeltaMove({
        userDataPath,
        store,
        claims,
        target,
        environment,
        connectDestination: async () =>
          omnidMigrationDestinationFor(
            await ensureOmnidManagedTunnel(userDataPath, environment.id)
          ),
        censusHost: censusHostRelayTerminalsFor(target),
        runTargetLifecycle
      })
      if (result.outcome === 'moved') {
        // Tunnel repair may have re-paired the server; read its current credentials.
        const paired = (await listEnvironments(userDataPath)).find(
          (entry) => entry.id === environment.id
        )
        const automationsLeftDisabled = await enableMovedOmnidAutomationsForTarget(
          userDataPath,
          target.id,
          omnidServerAutomationEnablerFor(paired ?? environment)
        ).catch((error: unknown) => {
          console.warn('[ssh] Could not re-enable moved automations:', error)
          return 0
        })
        publishResolvedChangedHostStatus(target, environment.id, automationsLeftDisabled)
      }
      return result
    }
  )
  ipcMain.handle(
    'runtimeEnvironments:keepOmnidServerVersion',
    async (_event, args: { sshTargetId: string }): Promise<void> => {
      const { store, claims, target, environmentId } = requireChangedHost(args)
      await runTargetLifecycle(target.id, () =>
        keepOmnidServerVersion({ userDataPath: getUserDataPath(), store, claims, target })
      )
      publishResolvedChangedHostStatus(target, environmentId)
    }
  )
}

function requireChangedHost(args: { sshTargetId: string } | undefined) {
  const sshTargetId = requiredString(args?.sshTargetId, 'SSH target')
  const { targetStore, claims } = requireManagedOmnidInfrastructure()
  const store = targetStore.getOmnidMigrationSource()
  const target = store.getSshTarget(sshTargetId)
  if (!target?.omnidFence?.sourceChangedAt) {
    throw new Error('This SSH host has no changes from an older Omni to resolve.')
  }
  return { store, claims, target, environmentId: target.omnidFence.environmentId }
}
