import {
  parseOmniSessionAddress,
  type OmniSessionId
} from '../../../../../shared/agent-session/identity/omni-session-address'
import { structuredWorkerOmniSessionIdForIncarnation } from '../../terminal-authority/structured-sessions/structured-worker-identity'
import { canonicalOmniSessionId } from './canonical-omni-session-id'

/** Resolve structured incarnations or chat addresses to bare session ids; PTYs have none. */
export function dispatchAssigneeOmniSessionId(assignee: {
  handle: string
  processIncarnation: string | null | undefined
}): OmniSessionId | null {
  const omniSessionId =
    structuredWorkerOmniSessionIdForIncarnation(assignee.processIncarnation) ??
    parseOmniSessionAddress(assignee.handle)
  return omniSessionId === null ? null : canonicalOmniSessionId(omniSessionId)
}
