import type {
  OmniUninstallFinishAction,
  OmniUninstallPlan,
  OmniUninstallRunStepArgs
} from '../../../shared/uninstall/omni-uninstall-types'

export type OmniUninstallApi = {
  /** Read-only: what the cleanup would change on this machine. */
  getPlan: () => Promise<OmniUninstallPlan>
  /** Runs one step and returns the whole plan with that step's entries updated. */
  runStep: (args: OmniUninstallRunStepArgs) => Promise<OmniUninstallPlan>
  finish: (action: OmniUninstallFinishAction) => Promise<void>
}
