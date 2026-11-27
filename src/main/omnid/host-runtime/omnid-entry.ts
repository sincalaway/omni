import process from 'node:process'
import { startBackendCore } from '../../backend/core-runtime'
import { resolveUserDataPath } from './omnid-app-paths'
import { prepareOmnidCliLauncher } from '../serve-startup/omnid-cli-launcher'
import { installOmnidHostAdapters, runOmnidQuitHandlers } from './omnid-host-adapters'
import { prepareOmnidSecretStoreAndMigrate } from '../credentials/omnid-secret-store-startup'
import type { OmnidHandle, OmnidOptions } from '../serve-startup/omnid-start-contract'
import { stampRuntimeSourceEnv } from '../../../shared/remote-runtime/host-catalog/runtime-source-env'
import { OMNI_SERVE_SUPERVISED_ENV } from '../../../shared/remote-runtime/serve-supervisor/serve-supervised-terminal-durability'

/** Resolve after transport readiness publishes the desktop-compatible serve payload. */
export async function startOmnid(options: OmnidOptions = {}): Promise<OmnidHandle> {
  installOmnidHostAdapters()
  // Inherited terminal identity must not fence omnid’s CLI children to the launching desktop.
  stampRuntimeSourceEnv(process.env, null)
  const userDataPath = resolveUserDataPath()
  // Override inherited data roots so CLI-shared Codex homes resolve on this host.
  process.env.OMNI_USER_DATA_PATH = userDataPath
  return startBackendCore({
    userDataPath,
    supervised: process.env[OMNI_SERVE_SUPERVISED_ENV] === '1',
    options,
    prepareCliLauncher: prepareOmnidCliLauncher,
    prepareSecrets: prepareOmnidSecretStoreAndMigrate,
    runQuitHandlers: runOmnidQuitHandlers
  })
}
