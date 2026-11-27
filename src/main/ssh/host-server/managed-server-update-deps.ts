import { getAppEnvironment } from '../../../shared/app-lifecycle/app-environment'
import type { ManagedServerUpdateDeps } from './managed-server-update-check'
import { autoUpdateManagedOmnidEnvironment } from '../../managed-server/lifecycle/omnid-managed-auto-update'
import { requireManagedOmnidTargetStore } from '../../managed-server/lifecycle/omnid-managed-runtime-context'
import {
  omnidUpdateFailedThisLaunch,
  recordOmnidUpdateFailedThisLaunch
} from '../../managed-server/lifecycle/omnid-managed-update-failure-memory'

export function managedServerUpdateDeps(userDataPath: string): ManagedServerUpdateDeps {
  const registry = requireManagedOmnidTargetStore()
  const appVersion = getAppEnvironment().getVersion()
  return {
    autoUpdate: async (environmentId, options) =>
      await autoUpdateManagedOmnidEnvironment(userDataPath, {
        environmentId,
        appVersion,
        ...options
      }),
    // Re-read the store: caller snapshots may predate an overlapping check's failure.
    recordedUpdateFailure: (target) => {
      const failure = (registry.getTarget(target.id) ?? target).managedServerUpdateFailure
      return failure?.appVersion === appVersion ? failure.reason : null
    },
    // Only attempted failures suppress retry; keep launch-only state out of peer-published SshTarget.
    failedThisLaunch: (target) => omnidUpdateFailedThisLaunch({ kind: 'ssh', id: target.id }),
    recordUpdateFailure: (target, reason) => {
      recordOmnidUpdateFailedThisLaunch(
        { kind: 'ssh', id: target.id },
        { code: 'omnid_update_failed', reason }
      )
      registry.updateTarget(target.id, { managedServerUpdateFailure: { reason, appVersion } })
    },
    clearUpdateFailure: (target) => {
      registry.updateTarget(target.id, { managedServerUpdateFailure: undefined })
    }
  }
}
