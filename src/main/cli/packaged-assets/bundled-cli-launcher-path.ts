import { join } from 'node:path'

// Why `omni-ide` on Linux: GNOME Omni ships /usr/bin/omni, so the CLI never claims that name.
export const LINUX_CLI_COMMAND_NAME = 'omni-ide'

// Keep path-only callers independent of cli-installer's Electron dependency.
export function getBundledLauncherPath(
  platform: NodeJS.Platform,
  resourcesPath: string
): string | null {
  if (platform === 'darwin') {
    return join(resourcesPath, 'bin', 'omni')
  }
  if (platform === 'linux') {
    return join(resourcesPath, 'bin', LINUX_CLI_COMMAND_NAME)
  }
  if (platform === 'win32') {
    return join(resourcesPath, 'bin', 'omni.exe')
  }
  return null
}
