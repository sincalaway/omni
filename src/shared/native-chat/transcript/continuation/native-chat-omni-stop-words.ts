import type { AgentSessionOmniStopCause } from '../../../agent-session/lifecycle/stopping/agent-session-omni-stop'
import { joinSentences } from '../../../text/sentence-joining'

/** English pieces; desktop translates each with the same fallback, the phone keeps English. */
export const NATIVE_CHAT_OMNI_STOP_COPY = {
  update: 'Omni on {{machine}} restarted for an update while this response was in progress.',
  quit: 'Omni on {{machine}} was closed while this response was in progress.',
  crash: 'Omni on {{machine}} stopped unexpectedly while this response was in progress.',
  // A remote graceful stop is a server stop or a shared desktop's quit; "stopped" is true of both.
  remote: 'Omni on {{machine}} stopped while this response was in progress.',
  canContinue: 'You can continue in this conversation.',
  unnamedServer: 'the remote server'
} as const

export type NativeChatOmniStopCopyId = keyof typeof NATIVE_CHAT_OMNI_STOP_COPY
export type NativeChatOmniStopSay = (id: NativeChatOmniStopCopyId, machine?: string) => string

export const sayNativeChatOmniStopEnglish: NativeChatOmniStopSay = (id, machine) =>
  machine === undefined
    ? NATIVE_CHAT_OMNI_STOP_COPY[id]
    : NATIVE_CHAT_OMNI_STOP_COPY[id].replace('{{machine}}', () => machine)

/** Base wording on host continuation support so the sentence stays stable as the button changes. */
export function nativeChatOmniStopRowText(
  cause: AgentSessionOmniStopCause,
  machine: string,
  options: { continueAvailable: boolean; remoteHost: boolean },
  say: NativeChatOmniStopSay = sayNativeChatOmniStopEnglish
): string {
  const stopped = say(cause === 'quit' && options.remoteHost ? 'remote' : cause, machine)
  return options.continueAvailable ? stopped : joinSentences([stopped, say('canContinue')])
}
