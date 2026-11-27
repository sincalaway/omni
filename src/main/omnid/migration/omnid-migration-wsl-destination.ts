// In-place WSL moves require the desktop-launched omnid in the source distro to own the unchanged paths.
import type { OmnidMigrationManifestSource } from '../../../shared/omnid-migration/omnid-migration-manifest'
import { isOmnidMigrationLocalWslSource } from '../../../shared/omnid-migration/omnid-migration-source-kind'
import { isWslHostOmnidProcess } from '../../wsl/filesystem/wsl-guest-windows-drive-path'
import { OMNID_WSL_DISTRO_GUID_ENV } from '../../../shared/remote-runtime/serve-supervisor/omnid-server-launch-env'

export const OMNID_MIGRATION_SOURCE_NOT_THIS_HOST = 'omnid_migration_source_not_this_host'

export function servesLocalWslMigrationSource(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform
): boolean {
  return isWslHostOmnidProcess(env, platform)
}

// E2E hosts stand in for a WSL host's omnid; a real one is identified by isWslHostOmnidProcess.
export const OMNI_E2E_WSL_MOVE_DESTINATION_ENV = 'OMNI_E2E_WSL_MOVE_DESTINATION'

/**
 * Whether this host is a WSL move's destination: it installs moved panes' terminal history and
 * serves their stored scrollback. Every other host keeps that wire surface off.
 */
export function servesWslMovedPaneHistory(env: NodeJS.ProcessEnv = process.env): boolean {
  return isWslHostOmnidProcess(env) || env[OMNI_E2E_WSL_MOVE_DESTINATION_ENV] === '1'
}

export function assertOmnidMigrationSourceServedHere(
  source: OmnidMigrationManifestSource,
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform
): void {
  if (!isOmnidMigrationLocalWslSource(source)) {
    return
  }
  // WSL distro names and their UNC forms are case-insensitive.
  const distro = env.WSL_DISTRO_NAME?.trim().toLowerCase()
  if (!servesLocalWslMigrationSource(env, platform) || distro !== source.distro.toLowerCase()) {
    throw new Error(OMNID_MIGRATION_SOURCE_NOT_THIS_HOST)
  }
  // Re-registering a distro reuses its name, not its files; require its registry ID when supplied.
  const guid = env[OMNID_WSL_DISTRO_GUID_ENV]?.trim().toLowerCase()
  if (source.distroGuid !== undefined && guid !== source.distroGuid.toLowerCase()) {
    throw new Error(OMNID_MIGRATION_SOURCE_NOT_THIS_HOST)
  }
}
