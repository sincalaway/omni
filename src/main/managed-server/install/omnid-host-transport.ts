import type { SshTarget } from '../../../shared/remote-runtime/ssh/ssh-types'
import type { WslOmnidHostTarget } from '../../wsl/omnid/wsl-omnid-host-target'
import type { RemoteInstallTransport } from './remote-install-transport'
import type { OmnidLaunchDetach } from './omnid-remote-launch'

/** Only id/label have the same meaning across host kinds. */
export type OmnidHostTarget = SshTarget | WslOmnidHostTarget

export function isWslOmnidHostTarget(target: OmnidHostTarget): target is WslOmnidHostTarget {
  return 'kind' in target && target.kind === 'wsl'
}

export type OmnidHostTransport = RemoteInstallTransport & {
  getTarget(): OmnidHostTarget
  /** Absent on SSH, which detaches with nohup. */
  readonly omnidLaunchDetach?: OmnidLaunchDetach
  /** Pass client-only host facts at launch; SSH adds none. */
  readonly omnidLaunchEnv?: (
    launch: OmnidLaunchEnvRequest
  ) => Promise<readonly OmnidLaunchEnvEntry[]>
  /** WSL only: a transport whose every host command first runs the POSIX `fence` statement. */
  readonly withCommandFence?: (fence: string) => OmnidHostTransport
}

/** The slot being launched; entries only its own build understands must check the version. */
export type OmnidLaunchEnvRequest = { readonly fullVersion: string }

/** `keep-existing` applies the value only when the launching shell has none, so a user's own setting wins. */
export type OmnidLaunchEnvEntry = readonly [name: string, value: string, mode?: 'keep-existing']
