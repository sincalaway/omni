// The host records quit/update/crash on the cut-turn row for Continue. Unknown wire causes retain the row's words without a named cause.

export const AGENT_SESSION_OMNI_STOP_CAUSES = ['update', 'quit', 'crash'] as const
/** The row's presentation, so a client that re-words host rows it can't name passes it through. */
export const AGENT_SESSION_OMNI_STOP_PRESENTATION = 'omni-stop'
export type AgentSessionOmniStopCause = (typeof AGENT_SESSION_OMNI_STOP_CAUSES)[number]
export type AgentSessionOmniStop = { cause: AgentSessionOmniStopCause }

export function isAgentSessionOmniStopCause(value: unknown): value is AgentSessionOmniStopCause {
  return AGENT_SESSION_OMNI_STOP_CAUSES.some((cause) => cause === value)
}

/** The stop a row states, when this build knows its cause. */
export function readAgentSessionOmniStop(value: unknown): AgentSessionOmniStop | undefined {
  const cause =
    typeof value === 'object' && value !== null && 'cause' in value ? value.cause : undefined
  return isAgentSessionOmniStopCause(cause) ? { cause } : undefined
}
