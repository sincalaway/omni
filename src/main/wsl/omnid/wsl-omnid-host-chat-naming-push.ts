/** Chat naming runs on the host, so a WSL host follows this desktop's "Name chats automatically" switch. */
import { HOST_CHAT_AUTO_NAME_SETTING_RUNTIME_CAPABILITY } from '../../../shared/remote-runtime/protocol/omnid-runtime-capabilities'
import type { WslOmnidHostAccountPush } from './wsl-omnid-host-account-push'
import {
  createWslOmnidHostPushQueue,
  pushToWslOmnidHostWithRetry,
  WSL_HOST_PUSH_RETRY_DELAYS_MS
} from './wsl-omnid-host-push-retry'

const queue = createWslOmnidHostPushQueue()

/** Reads the switch when sent, so quick toggles end on the latest value. */
export function pushWslOmnidHostChatAutoName(
  push: Pick<WslOmnidHostAccountPush, 'environmentId' | 'hostSupports' | 'call'>,
  readAutoName: () => boolean,
  retryDelaysMs: readonly number[] = WSL_HOST_PUSH_RETRY_DELAYS_MS
): Promise<void> {
  return pushToWslOmnidHostWithRetry(
    queue,
    push.environmentId,
    async () => {
      const verdict = await push.hostSupports(HOST_CHAT_AUTO_NAME_SETTING_RUNTIME_CAPABILITY)
      if (verdict === 'unknown') {
        // Unknown capabilities are not proof of an old host; fail so the push retries.
        throw new Error('The host did not report its capabilities.')
      }
      // An older host refuses the key (settings.update is strict).
      if (verdict === 'unsupported') {
        return
      }
      const response = await push.call('settings.update', { nativeChatAutoName: readAutoName() })
      if (!response.ok) {
        throw new Error(response.error.message)
      }
    },
    (error) => {
      console.warn(`[wsl-hosts] Could not copy chat naming to ${push.environmentId}:`, error)
    },
    retryDelaysMs
  )
}
