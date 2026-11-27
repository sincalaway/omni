import { getAppEnvironment, hasAppEnvironment } from '../app-lifecycle/app-environment'

export function getOmniCliCommandNameForPlatform(platform: NodeJS.Platform): string {
  if (platform === 'linux') {
    return 'omni-ide'
  }
  if (platform === 'win32') {
    return 'omni.cmd'
  }
  return 'omni'
}

/** The GNOME-conflict `omni-ide` rename is desktop-only: SSH relays and headless Omni servers put plain `omni` on PATH. */
export function skipsLinuxOmniCliRename(isRemote: boolean | undefined): boolean {
  if (isRemote) {
    return true
  }
  // Only a headless server publishes its own launcher; Windows ones (WSL launches) keep the rename.
  const launcher = hasAppEnvironment() ? getAppEnvironment().getCliLauncherPath?.() : null
  return launcher?.endsWith('/omni') ?? false
}
