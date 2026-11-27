import { join } from 'node:path'
import { prepareOmnidSecretStore } from '../host-runtime/omnid-host-adapters'

export async function prepareOmnidSecretStoreAndMigrate(userDataPath: string): Promise<void> {
  const { getSecretStore } = await import('../../../shared/secure-storage/secret-store')
  const { reportSecretProtectionGap } = await import('../../host/secret-protection-report')
  const { migratePlaintextCredentials, omnidCredentialRoot } =
    await import('./omnid-plaintext-credential-migration')
  // Keep sealing keys outside disposable OMNI_USER_DATA roots.
  if (await prepareOmnidSecretStore(omnidCredentialRoot(), userDataPath)) {
    await migratePlaintextCredentials(getSecretStore())
  }
  reportSecretProtectionGap({ dataFile: join(userDataPath, 'omni-data.json') })
}
