/** Desktop main publishes managed-server actions for runtime RPC; headless hosts without a registry advertise none. */
import type {
  OmnidManagedPastLiveTerminals,
  OmnidManagedCancelStopResult,
  OmnidManagedDeployResult,
  OmnidManagedForgetResult,
  OmnidManagedRecoveryResult,
  OmnidManagedRollbackResult,
  OmnidManagedRuntimeStatus,
  OmnidManagedStopResult
} from '../../../../shared/remote-runtime/omnid-lifecycle/omnid-managed-runtime'

export type ManagedServerActions = {
  status: (selector: string) => Promise<OmnidManagedRuntimeStatus>
  update: (
    selector: string,
    force: boolean,
    pastLiveTerminals?: OmnidManagedPastLiveTerminals,
    /** With force, accepts that terminals omnid runs itself end when the census cannot count them. */
    endInProcessTerminals?: boolean
  ) => Promise<OmnidManagedDeployResult>
  rollback: (selector: string) => Promise<OmnidManagedRollbackResult>
  /** `acceptChangedState` restores the snapshot over state a rejected build changed. */
  recover: (selector: string, acceptChangedState?: boolean) => Promise<OmnidManagedRecoveryResult>
  stop: (selector: string) => Promise<OmnidManagedStopResult>
  cancelStop: (selector: string) => Promise<OmnidManagedCancelStopResult>
  forget: (selector: string) => Promise<OmnidManagedForgetResult>
  /** Forget only while another saved entry still manages the same server. */
  forgetRedundant: (selector: string) => Promise<OmnidManagedForgetResult>
}

let registered: ManagedServerActions | null = null

export function registerManagedServerActions(actions: ManagedServerActions | null): void {
  registered = actions
}

export function getManagedServerActions(): ManagedServerActions | null {
  return registered
}
