import { basename } from 'node:path'
import { RuntimeClientError } from '../../runtime/connection/types'

export function resolveCompatibilityCliCommand(): 'omni' | 'omni-ide' | 'omni-dev' {
  const configured = process.env.OMNI_CLI_COMMAND
  if (configured === 'omni' || configured === 'omni-ide' || configured === 'omni-dev') {
    return configured
  }
  return process.platform === 'linux' ? 'omni-ide' : 'omni'
}

export function resolvePackagedWindowsCompatibilityCommand(): 'omni' | 'omni-ide' | undefined {
  if (process.env.OMNI_WINDOWS_PACKAGED_CLI_LAUNCHER !== '1') {
    return undefined
  }
  const command = process.env.OMNI_CLI_COMMAND
  if (command === 'omni' || command === 'omni-ide') {
    return command
  }
  throw new RuntimeClientError(
    'invalid_argument',
    'The packaged Omni launcher did not provide a valid resume command. No question was created.'
  )
}

export async function flushOrchestrationStdout(): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    process.stdout.write('', (error) => {
      if (error) {
        reject(error)
      } else {
        resolve()
      }
    })
  })
}

export function isDevCliInvocation(): boolean {
  return (
    process.env.OMNI_DEV_CLI_INVOCATION === '1' ||
    (process.env.OMNI_USER_DATA_PATH?.includes('omni-dev') ?? false)
  )
}

// Linux desktop installs the app CLI as `omni-ide` (GNOME's screen reader owns `omni`), while
// Omni terminals advertise their shim via OMNI_CLI_COMMAND, dev launchers are `omni-dev`, and
// SSH/headless Node CLIs stay `omni`.
export function resolveInvokedCliCommand(): string {
  if (process.platform !== 'linux') {
    return 'omni'
  }
  const configured = process.env.OMNI_CLI_COMMAND?.trim()
  if (configured) {
    return basename(configured)
  }
  if (isDevCliInvocation()) {
    return 'omni-dev'
  }
  return process.env.ELECTRON_RUN_AS_NODE === '1' ? 'omni-ide' : 'omni'
}
