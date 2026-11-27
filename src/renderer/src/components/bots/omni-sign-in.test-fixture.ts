// This window's Omni account, signed in or out, for tests and screenshots of what waits on sign-in.
import { useAppStore } from '@/store'
import type { AppState } from '@/store/types'
import type { OmniProfileAuthStatus } from '../../../../shared/omni-profiles/omni-profiles'
import type { NativeChatBotKickoffView } from '../native-chat/native-chat-bot-kickoff-view'

export const OMNI_CONNECTED: OmniProfileAuthStatus = {
  activeProfileId: 'p1',
  configured: true,
  state: 'connected',
  persistence: 'encrypted'
}
export const OMNI_SIGNED_OUT: OmniProfileAuthStatus = { ...OMNI_CONNECTED, state: 'local' }

/** Sign in as the browser would finish it: `before` runs, then the window is signed in. */
export function omniSignIn(before?: () => unknown): AppState['connectCurrentOmniProfile'] {
  return async () => {
    await before?.()
    useAppStore.setState({ omniProfileAuthStatus: OMNI_CONNECTED })
    return { status: 'connected', auth: OMNI_CONNECTED, activeProfileId: 'p1', profiles: [] }
  }
}

/** A bot chat that takes every send. */
export function chatTakingSends(
  send: (text: string) => Promise<boolean>
): NativeChatBotKickoffView {
  return {
    live: false,
    send,
    sendBlockedReason: () => undefined,
    bot: null,
    sessionId: 'chat-1',
    firstScreen: null,
    firstKickoffId: null
  }
}
