import { ipcMain } from 'electron'
import type {
  OmnidManagedConversionResult,
  OmnidManagedPendingMigrationRow
} from '../../../../shared/remote-runtime/omnid-lifecycle/omnid-managed-runtime'
import { listPendingManagedOmnidMigrations } from '../../../managed-server/lifecycle/omnid-managed-migration-status'
import { convertSshTargetToManagedOmnid } from '../../../managed-server/lifecycle/omnid-runtime-conversion'
import { conversionCollaborators } from '../../../managed-server/lifecycle/omnid-runtime-conversion-wiring'
import { requiredString } from './omnid-runtime-lifecycle-handlers'

export function registerOmnidRuntimeConversionHandlers(getUserDataPath: () => string): void {
  ipcMain.handle(
    'runtimeEnvironments:convertSshHostToManagedOmnid',
    (
      _event,
      args: { sshTargetId: string; name: string }
    ): Promise<OmnidManagedConversionResult> => {
      return convertSshTargetToManagedOmnid(getUserDataPath(), {
        sshTargetId: requiredString(args?.sshTargetId, 'SSH target'),
        name: requiredString(args?.name, 'Server name'),
        ...conversionCollaborators()
      })
    }
  )
  ipcMain.handle(
    'runtimeEnvironments:listPendingOmnidMigrations',
    (): OmnidManagedPendingMigrationRow[] => listPendingManagedOmnidMigrations(getUserDataPath())
  )
}
