import { translate } from '@/i18n/i18n'
import {
  NATIVE_CHAT_OMNI_STOP_COPY as COPY,
  type NativeChatOmniStopCopyId,
  type NativeChatOmniStopSay
} from '../../../../../../shared/native-chat/transcript/continuation/native-chat-omni-stop-words'

const PIECES: Record<NativeChatOmniStopCopyId, (machine: string | undefined) => string> = {
  update: (machine) =>
    translate('components.native-chat.notices.omniStopUpdate', COPY.update, { machine }),
  quit: (machine) =>
    translate('components.native-chat.notices.omniStopQuit', COPY.quit, { machine }),
  crash: (machine) =>
    translate('components.native-chat.notices.omniStopCrash', COPY.crash, { machine }),
  remote: (machine) =>
    translate('components.native-chat.notices.omniStopRemote', COPY.remote, { machine }),
  canContinue: () =>
    translate('components.native-chat.notices.omniStopCanContinue', COPY.canContinue),
  unnamedServer: () =>
    translate('components.native-chat.notices.omniStopUnnamedServer', COPY.unnamedServer)
}

export const sayNativeChatOmniStopTranslated: NativeChatOmniStopSay = (id, machine) =>
  PIECES[id](machine)
