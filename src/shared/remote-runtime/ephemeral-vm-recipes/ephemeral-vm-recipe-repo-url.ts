import { stripCredentialsFromMessage } from '../../git/remotes/git-remote-error'
import type { OmniVmRecipe } from '../../workspace-setup/omni-yaml-hook-types'

export function getProvisionedRootRecipeRepoUrl(
  checkoutMode: OmniVmRecipe['checkoutMode'],
  remoteUrl: string | undefined
): string | undefined {
  if (checkoutMode !== 'provisioned-root' || !remoteUrl) {
    return undefined
  }
  return stripCredentialsFromMessage(remoteUrl)
}
