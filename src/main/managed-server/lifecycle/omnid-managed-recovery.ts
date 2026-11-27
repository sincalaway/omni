import { redactRuntimeEnvironment } from '../../../shared/remote-runtime/host-catalog/runtime-environments'
import type { OmnidManagedRecoveryResult } from '../../../shared/remote-runtime/omnid-lifecycle/omnid-managed-runtime'
import { recoverInterruptedOmnidActivation } from '../activation/omnid-activation-recovery'
import { managedOmnidSlot, resolveLinkedOmnidContext } from './omnid-managed-runtime-context'

import { refreshMaintainedOmnidPairing } from './omnid-maintenance-pairing-refresh'
import type { LifecycleArgs } from './omnid-managed-lifecycle'
import { withManagedOmnidLifecycle, followLaunchedServerPort } from './omnid-managed-lifecycle'

export async function recoverManagedOmnidEnvironment(
  userDataPath: string,
  args: LifecycleArgs & { acceptChangedState?: boolean }
): Promise<OmnidManagedRecoveryResult> {
  return await withManagedOmnidLifecycle(
    userDataPath,
    args.selector,
    async ({ environment, deployment }) => {
      const context = await resolveLinkedOmnidContext(environment, deployment, args.signal)
      const result = await recoverInterruptedOmnidActivation({
        ...managedOmnidSlot(context, deployment.remotePort, args.signal),
        acceptChangedState: args.acceptChangedState === true
      })
      if (result.outcome !== 'recovered') {
        return result
      }
      const updated = result.readiness
        ? await refreshMaintainedOmnidPairing(userDataPath, environment.id, result.readiness)
        : environment
      if (result.activeVersion) {
        await followLaunchedServerPort(userDataPath, environment.id)
      }
      return {
        outcome: 'recovered',
        resolution: result.resolution,
        activeVersion: result.activeVersion,
        environment: redactRuntimeEnvironment(updated)
      }
    }
  )
}
