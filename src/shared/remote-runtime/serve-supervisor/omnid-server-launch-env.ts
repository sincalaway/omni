import { OMNID_IDLE_TIMEOUT_ENV } from '../omnid-lifecycle/omnid-idle-exit'
import { OMNID_MANAGED_ACTIVATION_ROOT_ENV } from './omnid-managed-launch-env'

/** WSL-host launch marker; SSH guests and WSLg retain their original PATH. */
export const OMNID_WSL_HOST_ENV = 'OMNI_WSL_OMNID_HOST'

/** Desktop-provided registry ID; guests cannot read it themselves. */
export const OMNID_WSL_DISTRO_GUID_ENV = 'OMNI_WSL_DISTRO_GUID'

/** The AppImage file `omni serve` runs from: omnid's slot has no Electron, so its browser helper launches this. */
export const OMNI_SERVE_APPIMAGE_ENV = 'OMNI_SERVE_APPIMAGE'

/**
 * What a client puts in a server's launch env. A user's own `omnid` started from one of the
 * server's shells is not that server, so every pane scrubs these.
 */
export const OMNID_SERVER_LAUNCH_ENV_KEYS = [
  // Not client-managed.
  OMNID_MANAGED_ACTIVATION_ROOT_ENV,
  // Keeps the default idle window.
  OMNID_IDLE_TIMEOUT_ENV,
  // Not a WSL host: no migration capabilities, no /mnt/c refusal, no account-push wait.
  OMNID_WSL_HOST_ENV,
  OMNID_WSL_DISTRO_GUID_ENV,
  // A user's own omnid must look up its own installed app.
  OMNI_SERVE_APPIMAGE_ENV
] as const
