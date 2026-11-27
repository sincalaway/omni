import { ipcMain } from 'electron'
import type { OmnidManagedRuntimeStatus } from '../../../../shared/remote-runtime/omnid-lifecycle/omnid-managed-runtime'
import { createManagedOmnidEnvironment } from '../../../managed-server/lifecycle/omnid-runtime-deployment'
import { getManagedOmnidRuntimeStatus } from '../../../managed-server/lifecycle/omnid-runtime-status'

export function registerOmnidRuntimeLifecycleHandlers(options: {
  getUserDataPath: () => string
}): void {
  ipcMain.handle(
    'runtimeEnvironments:deployOmnid',
    async (_event, args: { name: string; sshTargetId: string; force?: boolean }) =>
      createManagedOmnidEnvironment(options.getUserDataPath(), {
        name: requiredString(args?.name, 'Server name'),
        sshTargetId: requiredString(args?.sshTargetId, 'SSH target'),
        force: args?.force === true
      })
  )
  ipcMain.handle(
    'runtimeEnvironments:getOmnidStatus',
    (_event, args: { selector: string }): Promise<OmnidManagedRuntimeStatus> =>
      getManagedOmnidRuntimeStatus(
        options.getUserDataPath(),
        requiredString(args?.selector, 'Server')
      )
  )
}

export function requiredString(value: unknown, label: string): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`${label} is required.`)
  }
  return value.trim()
}
