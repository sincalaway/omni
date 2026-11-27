import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import process from 'node:process'
import { OMNID_CLI_PACKAGE_FILENAME } from '../../../shared/remote-runtime/omnid-distribution/omnid-artifacts'
import {
  setAppEnvironment,
  type AppEnvironment
} from '../../../shared/app-lifecycle/app-environment'
import { createNodeServiceEnvironment } from '../../backend/node-service-environment'
import { setSecretStore } from '../../../shared/secure-storage/secret-store'
import { resolveOmnidInstallRoot, resolveOmnidPath } from './omnid-app-paths'
import { getOmnidCliLauncherPath } from '../serve-startup/omnid-cli-launcher'
import { createOmnidSecretStore, type OmnidSecretStore } from '../credentials/omnid-secret-store'
import { setSpeechServiceFactories } from '../../speech/speech-runtime-service'
import { omnidSpeechServiceFactories } from './omnid-speech-services'

let quitRegisteredHandlers = (): void => {}

export function runOmnidQuitHandlers(): void {
  quitRegisteredHandlers()
}

function createNodeAppEnvironment(): AppEnvironment {
  const host = createNodeServiceEnvironment({
    getPath: resolveOmnidPath,
    getAppPath: () => resolveOmnidInstallRoot(),
    getVersion: () => process.env.OMNI_VERSION ?? '0.0.0-omnid',
    isPackaged: () => true,
    getCliLauncherPath: getOmnidCliLauncherPath
  })
  quitRegisteredHandlers = host.runQuitHandlers
  return host.environment
}

let omnidSecretStore: OmnidSecretStore | null = null

export async function prepareOmnidSecretStore(
  keyDir: string,
  userDataPath: string
): Promise<boolean> {
  if (!omnidSecretStore) {
    throw new Error('omnid_secret_store_not_installed — call installOmnidHostAdapters() first')
  }
  return omnidSecretStore.prepare({ keyDir, userDataPath })
}

/** Stamp the bundle’s own release so inherited desktop versions cannot misidentify this server. */
export function stampOmnidAppVersion(installRoot: () => string = resolveOmnidInstallRoot): void {
  let version: unknown
  try {
    const path = join(installRoot(), ...OMNID_CLI_PACKAGE_FILENAME.split('/'))
    const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'))
    version = parsed && typeof parsed === 'object' && 'version' in parsed ? parsed.version : null
  } catch {
    return
  }
  if (typeof version === 'string' && version.length > 0) {
    process.env.OMNI_APP_VERSION = version
  }
}

export function installOmnidHostAdapters(): void {
  stampOmnidAppVersion()
  setAppEnvironment(createNodeAppEnvironment())
  omnidSecretStore = createOmnidSecretStore()
  setSecretStore(omnidSecretStore)
  setSpeechServiceFactories(omnidSpeechServiceFactories)
}
