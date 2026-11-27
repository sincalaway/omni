import type { ConnectCurrentOmniProfileResult } from '../../../shared/omni-profiles/omni-profiles'
import type { OmniCloudAuthConfig } from './profile-cloud-auth-config'
import { exchangeOmniCloudAuthCode } from './profile-cloud-client'
import { beginCloudConnectAttempt } from './profile-cloud-connect-attempts'
import type { OmniCloudAuthorizationCode } from './profile-cloud-pkce'
import { getCurrentOmniProfileAuthStatus } from './profile-cloud-service'
import {
  commitExchangedCloudSession,
  type CloudSessionCommitGuards
} from '../cloud-session/profile-cloud-session-commit'
import { ensureActiveOmniProfile } from '../profile-index-store'

/** Redeems a code whose browser leg ran on another device; the verifier never left this host. */
export async function signInCurrentOmniProfileWithCode(
  userDataPath: string,
  config: OmniCloudAuthConfig,
  code: OmniCloudAuthorizationCode,
  guards: CloudSessionCommitGuards = {}
): Promise<ConnectCurrentOmniProfileResult> {
  const active = ensureActiveOmniProfile(userDataPath)
  const attempt = beginCloudConnectAttempt()
  const auth = () => getCurrentOmniProfileAuthStatus(userDataPath)
  let exchange: Awaited<ReturnType<typeof exchangeOmniCloudAuthCode>>
  try {
    exchange = await exchangeOmniCloudAuthCode(config, {
      ...code,
      localProfileId: active.profile.id
    })
  } catch (error) {
    return {
      status: 'failed',
      auth: auth(),
      error: error instanceof Error ? error.message : String(error)
    }
  }
  const outcome = await commitExchangedCloudSession({
    config,
    profileId: active.profile.id,
    userDataPath,
    attempt,
    exchange,
    guards
  })
  if (outcome.status === 'cancelled') {
    return { status: 'cancelled', auth: auth() }
  }
  if (outcome.status === 'refused') {
    return { status: 'failed', auth: auth(), error: outcome.error }
  }
  return {
    status: 'connected',
    auth: auth(),
    activeProfileId: outcome.list.activeProfileId,
    profiles: outcome.list.profiles
  }
}
