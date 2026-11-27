import type {
  OmniHooks,
  RepoHookSettings,
  SetupRunPolicy
} from '../../workspace-setup/omni-yaml-hook-types'
import type { SetupConfig } from '../../workspace-setup/hooks/omni-hook-setup-config'
export type GroupHookCheckResult = {
  status?: 'ok' | 'error'
  hasHooks: boolean
  hooks: OmniHooks | null
  mayNeedUpdate: boolean
  unavailable?: 'wsl-distro-stopped' | 'wsl-distro-unverifiable'
  hookSettings?: RepoHookSettings
  setupRunPolicy: SetupRunPolicy
  setupConfig: SetupConfig | null
}
