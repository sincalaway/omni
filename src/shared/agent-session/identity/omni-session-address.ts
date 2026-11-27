import { isAgentSessionId } from '../lifecycle/agent-session-record'
import { isTerminalHandle } from '../../terminal/terminal-handle-prefix'
import { OMNI_SESSION_ADDRESS_PREFIX } from './omni-session-address-prefix'

/** Omni-minted structured session identity (record id/OMNI_AGENT_SESSION_ID), never provider identity. Orchestration stores bare lineage-root ids after /clear,
 * not live replacement ids; derive mail spelling omni_session_id:<id> alongside run:/dispatch: addresses.
 * Resolve execution location from records. PTYs have no id today; never use pane keys because later agents inherit panes. */

declare const omniSessionIdBrand: unique symbol
declare const omniSessionAddressBrand: unique symbol

/** A bare Omni session id; only `isOmniSessionId` and `parseOmniSessionAddress` produce one. */
export type OmniSessionId = string & { readonly [omniSessionIdBrand]: true }
/** An `omni_session_id:<id>` mail address; only `formatOmniSessionAddress` produces one. */
export type OmniSessionAddress = string & { readonly [omniSessionAddressBrand]: true }

export function isOmniSessionId(id: string): id is OmniSessionId {
  return isAgentSessionId(id) && !isTerminalHandle(id)
}

/** A plain random UUID; the agent is on the record, never in the ID. */
export function createOmniSessionId(randomUuid: () => string): OmniSessionId {
  const id = randomUuid()
  // Always true for a UUID; the check brands the id without a type assertion.
  if (!isOmniSessionId(id)) {
    throw new Error(`Not an Omni session id: ${id}`)
  }
  return id
}

export function formatOmniSessionAddress(omniSessionId: OmniSessionId): OmniSessionAddress {
  const address = `${OMNI_SESSION_ADDRESS_PREFIX}${omniSessionId}`
  // Always true for a checked id; the check brands the address without a type assertion.
  if (!isOmniSessionAddress(address)) {
    throw new Error(`Not an Omni session id: ${omniSessionId}`)
  }
  return address
}

/** The bare Omni session id of an `omni_session_id:<id>` address; anything else reads as null. */
export function parseOmniSessionAddress(address: string | null | undefined): OmniSessionId | null {
  if (!address?.startsWith(OMNI_SESSION_ADDRESS_PREFIX)) {
    return null
  }
  const id = address.slice(OMNI_SESSION_ADDRESS_PREFIX.length)
  return isOmniSessionId(id) ? id : null
}

function isOmniSessionAddress(address: string): address is OmniSessionAddress {
  return parseOmniSessionAddress(address) !== null
}
