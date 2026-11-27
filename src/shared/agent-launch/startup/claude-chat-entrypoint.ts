import { overlayEnvironmentVariables } from '../../shell/launch/environment-overlay'

export const CLAUDE_ENTRYPOINT_ENV = 'CLAUDE_CODE_ENTRYPOINT'
const OMNI_CLAUDE_CHAT_ENTRYPOINT = 'omni'

/** Only structured chats own this identity; other Claude processes retain their CLI default. */
export function withOmniClaudeChatEntrypoint(
  env: Readonly<Record<string, string>>,
  platform: NodeJS.Platform
): Record<string, string> {
  return overlayEnvironmentVariables(
    env,
    { [CLAUDE_ENTRYPOINT_ENV]: OMNI_CLAUDE_CHAT_ENTRYPOINT },
    platform
  )
}
