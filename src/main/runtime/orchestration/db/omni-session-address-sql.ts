import { OMNI_SESSION_ADDRESS_PREFIX } from '../../../../shared/agent-session/identity/omni-session-address-prefix'

/** Format bare ids as session addresses (NULL stays NULL); never strip addresses and risk matching handles or Runs. */
export function omniSessionAddressSql(omniSessionIdSql: string): string {
  return `('${OMNI_SESSION_ADDRESS_PREFIX}' || ${omniSessionIdSql})`
}

/** The bare id a session address names, NULL for anything else; comparing ids lets the id index serve. */
export function omniSessionIdOfAddressSql(addressSql: string): string {
  return `(CASE WHEN substr(${addressSql}, 1, ${OMNI_SESSION_ADDRESS_PREFIX.length}) = '${OMNI_SESSION_ADDRESS_PREFIX}'
    THEN substr(${addressSql}, ${OMNI_SESSION_ADDRESS_PREFIX.length + 1}) END)`
}
