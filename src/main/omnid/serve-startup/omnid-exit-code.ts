import { OmnidBindAddressError } from '../../../shared/remote-runtime/omnid-lifecycle/omnid-bind-address'
import { OmnidBundledRuntimeError } from '../runtime-launch/omnid-bundled-runtime'
import { OmnidInstanceLockError } from '../instance-lock/omnid-data-root-privacy'
import { ProfileStateAccessError } from '../../persistence/profile-state/access/profile-state-access-error'
import { OMNID_EXIT_CONFIGURATION } from './omnid-configuration-exit'
import { SINGLE_INSTANCE_ALREADY_RUNNING_EXIT_CODE } from '../../../shared/app-lifecycle/launch/single-instance-exit-code'
import { OMNID_EXIT_TERMINALS_NOT_DURABLE } from '../../../shared/remote-runtime/serve-supervisor/serve-supervised-terminal-durability'
import { OmnidTerminalsNotDurableError } from './omnid-serve-supervision'

export const OMNID_EXIT_FAILED = 1

export function resolveOmnidExitCode(error: unknown): number {
  // Supervisors wait for an existing holder instead of abandoning the host.
  if (
    error instanceof OmnidInstanceLockError &&
    error.code === 'omnid_instance_lock_holder_unverifiable'
  ) {
    return SINGLE_INSTANCE_ALREADY_RUNNING_EXIT_CODE
  }
  if (error instanceof OmnidTerminalsNotDurableError) {
    return OMNID_EXIT_TERMINALS_NOT_DURABLE
  }
  return error instanceof OmnidInstanceLockError ||
    error instanceof OmnidBindAddressError ||
    error instanceof OmnidBundledRuntimeError ||
    error instanceof ProfileStateAccessError
    ? OMNID_EXIT_CONFIGURATION
    : OMNID_EXIT_FAILED
}
