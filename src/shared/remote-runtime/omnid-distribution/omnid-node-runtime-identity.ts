import { NODE_RUNTIME_PIN } from '../../node-runtime/node-runtime-pin'
import type { OmnidPreflightRuntimeIdentity } from './omnid-profile-preflight'

/** What a Node slot's candidate must report: the pinned runtime, never a host Node. */
export const OMNID_NODE_RUNTIME_IDENTITY: OmnidPreflightRuntimeIdentity = {
  runtime: 'node',
  runtimeVersion: NODE_RUNTIME_PIN.version
}
