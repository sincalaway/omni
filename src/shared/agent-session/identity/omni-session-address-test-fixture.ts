import { isOmniSessionId, type OmniSessionId } from './omni-session-address'

/** A literal Omni session id for a test, checked by the same predicate production uses. */
export function testOmniSessionId(id: string): OmniSessionId {
  if (!isOmniSessionId(id)) {
    throw new Error(`Not an Omni session id: ${id}`)
  }
  return id
}
