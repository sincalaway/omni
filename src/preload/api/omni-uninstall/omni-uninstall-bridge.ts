import { ipcRenderer } from 'electron'
import type {
  OmniUninstallFinishAction,
  OmniUninstallPlan,
  OmniUninstallRunStepArgs
} from '../../../shared/uninstall/omni-uninstall-types'
import type { PreloadApi } from '../../api-types'

export const omniUninstallApi = {
  getPlan: (): Promise<OmniUninstallPlan> => ipcRenderer.invoke('omniUninstall:getPlan'),
  runStep: (args: OmniUninstallRunStepArgs): Promise<OmniUninstallPlan> =>
    ipcRenderer.invoke('omniUninstall:runStep', args),
  finish: (action: OmniUninstallFinishAction): Promise<void> =>
    ipcRenderer.invoke('omniUninstall:finish', action)
} satisfies PreloadApi['omniUninstall']
