import type { NativeChatOmniStopSay } from '../../../../../../src/shared/native-chat/transcript/continuation/native-chat-omni-stop-words'
import type { Translate } from '../../../../i18n/mobile-i18n'

export function nativeChatOmniStopSay(t: Translate): NativeChatOmniStopSay {
  return (id, machine) => {
    const copy = {
      update: () =>
        t(
          'chat.omniStop.update',
          'Omni on {{machine}} restarted for an update while this response was in progress.',
          { machine }
        ),
      quit: () =>
        t(
          'chat.omniStop.quit',
          'Omni on {{machine}} was closed while this response was in progress.',
          { machine }
        ),
      crash: () =>
        t(
          'chat.omniStop.crash',
          'Omni on {{machine}} stopped unexpectedly while this response was in progress.',
          { machine }
        ),
      remote: () =>
        t(
          'chat.omniStop.remote',
          'Omni on {{machine}} stopped while this response was in progress.',
          { machine }
        ),
      canContinue: () => t('chat.omniStop.canContinue', 'You can continue in this conversation.'),
      unnamedServer: () => t('chat.omniStop.unnamedServer', 'the remote server')
    }
    return copy[id]()
  }
}
