import { createProfileStateStoreForStartup } from '../../persistence/profile-state/startup/profile-state-startup-authority'
import type { ProfileStateStoreFactoryResult } from '../../persistence/profile-state/startup/profile-state-store-factory'
import { ensureActiveOmniProfile } from '../../omni-profiles/profile-index-store'
import { initializeTeamCapabilities } from '../../omni-profiles/cloud-auth/initialize-team-capabilities'
import { initOmniProfilePaths } from '../../omni-profiles/profile-storage-paths'
import { initSshHostKeyStoreFile } from '../../ssh/host-keys/ssh-host-key-store'
import { initOmnidHeldFenceTokenFile } from '../../managed-server/activation/omnid-held-fence-tokens'
import { emitOmnidProfileStateAuthoritySelected } from './omnid-profile-state-telemetry'
import { isWslHostOmnidProcess } from '../../wsl/filesystem/wsl-guest-windows-drive-path'
import { recordOmnidServedProfile } from '../omnid-served-profile'

/** WSL hosts are held to a per-distro memory budget; the idle writer thread costs ~13-15 MB. */
export const WSL_HOST_PROFILE_WRITER_IDLE_STOP_MS = 60_000

/** SSH hosts and the desktop keep their writer thread running. */
export function omnidProfileWriterIdleStopMs(
  isWslHost: () => boolean = isWslHostOmnidProcess
): number | undefined {
  return isWslHost() ? WSL_HOST_PROFILE_WRITER_IDLE_STOP_MS : undefined
}

type OmnidProfileStateStartup = {
  store: ProfileStateStoreFactoryResult['store']
  authority: {
    backend: ProfileStateStoreFactoryResult['backend']
    classification: ProfileStateStoreFactoryResult['classification']
    authority_mode: 'sqlite-established'
    runtime: 'omnid'
    migrated: boolean
  }
}

export async function createOmnidProfileStateStartup(
  userDataPath: string
): Promise<OmnidProfileStateStartup> {
  initOmniProfilePaths()
  const profile = ensureActiveOmniProfile(userDataPath)
  await initializeTeamCapabilities(userDataPath, profile.profile)
  // Real persistence avoids falsely empty RPCs; headless authority keeps automations owned by this host.
  const result = await createProfileStateStoreForStartup({
    userDataPath,
    dataFile: profile.dataFile,
    databaseFile: profile.stateDatabaseFile,
    profileId: profile.profile.id,
    runtime: 'omnid',
    storageAuthority: 'runtime',
    writerIdleStopMs: omnidProfileWriterIdleStopMs()
  })
  const authority = {
    backend: result.backend,
    classification: result.classification,
    authority_mode: 'sqlite-established' as const,
    runtime: 'omnid' as const,
    migrated: result.migrated
  }
  try {
    initSshHostKeyStoreFile(profile.dataFile)
    initOmnidHeldFenceTokenFile(profile.dataFile)
    emitOmnidProfileStateAuthoritySelected(authority)
    recordOmnidServedProfile(profile.profile.id)
    return { store: result.store, authority }
  } catch (error) {
    try {
      await result.store.freezeWritesAsync()
    } catch (closeError) {
      console.error(
        '[persistence] Failed to close profile persistence after startup failure:',
        closeError
      )
    }
    throw error
  }
}
