import { isAbsolute } from 'node:path'
import { accessSync, constants } from 'node:fs'
import { RuntimeClientError } from '../connection/types'

const electron = process.env.OMNI_CLI_ELECTRON_EXECUTABLE
delete process.env.OMNI_CLI_ELECTRON_EXECUTABLE
const packagedElectron =
  process.platform === 'darwin' && electron && isAbsolute(electron) ? electron : null

export function getPackagedElectronExecutable(): string | null {
  return packagedElectron
}

/** App-owned operations retain the root app's update and process identity. */
export function reenterPackagedElectron(): void {
  if (!packagedElectron) {
    return
  }
  const execve = process.execve
  if (!execve) {
    throw new RuntimeClientError(
      'unsupported_runtime',
      'The installed Omni runtime is unavailable. Reinstall Omni and try again.'
    )
  }
  try {
    accessSync(packagedElectron, constants.X_OK)
    accessSync(process.argv[1], constants.R_OK)
  } catch {
    throw new RuntimeClientError(
      'app_not_found',
      'The installed Omni app is unavailable. Reinstall Omni and try again.'
    )
  }
  execve.call(process, packagedElectron, [packagedElectron, ...process.argv.slice(1)], {
    ...process.env,
    ELECTRON_RUN_AS_NODE: '1'
  })
}
