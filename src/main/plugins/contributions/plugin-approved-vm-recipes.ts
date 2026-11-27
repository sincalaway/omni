import type { OmniVmRecipe } from '../../../shared/workspace-setup/omni-yaml-hook-types'
import type { PluginService } from '../plugin-service'

export async function getApprovedPluginVmRecipes(
  pluginService?: PluginService
): Promise<OmniVmRecipe[]> {
  if (!pluginService) {
    return []
  }
  await pluginService.whenReady()
  return pluginService.contentPacks.vmRecipes.list().map(({ recipe }) => recipe)
}
