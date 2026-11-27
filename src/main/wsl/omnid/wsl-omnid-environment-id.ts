import { wslDistroHolderKey } from '../discovery/wsl-distro-holder-record'

const WSL_OMNID_ENVIRONMENT_ID_PREFIX = 'wsl:'

/** Every registered WSL host's environment id. */
export function defaultWslOmnidEnvironmentId(distro: string): string {
  return `${WSL_OMNID_ENVIRONMENT_ID_PREFIX}${wslDistroHolderKey(distro)}`
}

/** Synchronous, for callers that only hold an environment id. */
export function isWslOmnidEnvironmentId(environmentId: string): boolean {
  return environmentId.startsWith(WSL_OMNID_ENVIRONMENT_ID_PREFIX)
}
