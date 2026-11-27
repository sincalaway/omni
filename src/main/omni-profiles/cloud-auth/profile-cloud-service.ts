import type {
  ConnectCurrentOmniProfileResult,
  CreateCloudLinkedOmniProfileArgs,
  CreateCloudLinkedOmniProfileResult,
  OmniProfileAuthStatus,
  SelectOmniProfileOrgResult,
  SignOutCurrentOmniProfileResult
} from '../../../shared/omni-profiles/omni-profiles'
import { ensureActiveOmniProfile } from '../profile-index-store'
import { getOmniCloudAuthConfig, isOmniCloudDevAuthEnabled } from './profile-cloud-auth-config'
import {
  invalidateCloudSessionChanges,
  readCloudSession,
  signInCloudSession,
  signOutCloudSession
} from '../cloud-session/profile-cloud-session-owner'
import {
  createOmniCloudProfile,
  exchangeOmniCloudAuthCode,
  revokeOmniCloudSession
} from './profile-cloud-client'
import { beginOmniCloudPkceFlow, type OmniCloudBrowserReturn } from './profile-cloud-pkce'
import { omniCloudCallbackOutcomeOf } from './profile-cloud-callback-page'
import {
  createCloudLinkedOmniProfileRecord,
  unlinkOmniProfileFromCloud
} from './profile-cloud-index'
import { runWithFreshOmniCloudSession } from '../cloud-session/profile-cloud-session-refresh'
import {
  connectDevOmniCloudProfile,
  createDevCloudLinkedOmniProfile,
  selectDevOmniCloudOrg
} from './profile-cloud-dev-service'
import { getOmniProfileAuthStatusFromProfile } from './profile-cloud-auth-status'
import { selectCloudOrg } from '../cloud-org/profile-cloud-org-selection'
import {
  endOmniCloudSignInProgress,
  setOmniCloudSignInLink,
  startOmniCloudSignInProgress
} from './profile-cloud-sign-in-progress'
import { clearRelayRegionPreferenceCache } from '../../runtime/mobile-cloud-relay/region-selection/relay-region-preference'

import './profile-cloud-capability-refresh'
import {
  commitExchangedCloudSession,
  type CloudSessionCommitGuards
} from '../cloud-session/profile-cloud-session-commit'
import * as connectAttempts from './profile-cloud-connect-attempts'

function invalidateOutstandingCloudConnectAttempts(): number {
  const epoch = connectAttempts.supersedeCloudConnectAttempts()
  endOmniCloudSignInProgress()
  return epoch
}

export function getCurrentOmniProfileAuthStatus(userDataPath: string): OmniProfileAuthStatus {
  return getOmniProfileAuthStatusFromProfile(ensureActiveOmniProfile(userDataPath), userDataPath)
}

export async function connectCurrentOmniProfile(
  userDataPath: string,
  openBrowser: (url: string) => Promise<void>,
  mayCommit?: CloudSessionCommitGuards['mayCommit']
): Promise<ConnectCurrentOmniProfileResult> {
  const active = ensureActiveOmniProfile(userDataPath)
  if (isOmniCloudDevAuthEnabled()) {
    const list = connectDevOmniCloudProfile(active, userDataPath)
    return {
      status: 'connected',
      auth: getCurrentOmniProfileAuthStatus(userDataPath),
      activeProfileId: list.activeProfileId,
      profiles: list.profiles
    }
  }

  const configState = getOmniCloudAuthConfig()
  if (!configState.configured) {
    return {
      status: 'unconfigured',
      auth: getOmniProfileAuthStatusFromProfile(active, userDataPath)
    }
  }

  const attempt = connectAttempts.beginCloudConnectAttempt()
  const browserWait = new AbortController()
  startOmniCloudSignInProgress(attempt, () => browserWait.abort())
  let respondToBrowser: OmniCloudBrowserReturn['respond'] | undefined
  const finish = (result: ConnectCurrentOmniProfileResult): ConnectCurrentOmniProfileResult => {
    respondToBrowser?.(omniCloudCallbackOutcomeOf(result))
    return result
  }
  try {
    const code = await beginOmniCloudPkceFlow(configState.config, active.profile.id, {
      openBrowser,
      signal: browserWait.signal,
      onAuthorizeUrl: (link) => setOmniCloudSignInLink(attempt, link)
    })
    respondToBrowser = code.respond
    // The browser came back, so its link is spent.
    setOmniCloudSignInLink(attempt, null)
    if (connectAttempts.isCloudConnectAttemptSuperseded(attempt)) {
      return finish({ status: 'cancelled', auth: getCurrentOmniProfileAuthStatus(userDataPath) })
    }
    const exchange = await exchangeOmniCloudAuthCode(configState.config, {
      ...code,
      localProfileId: active.profile.id
    })
    const outcome = await commitExchangedCloudSession({
      config: configState.config,
      profileId: active.profile.id,
      userDataPath,
      attempt,
      exchange,
      guards: { mayCommit }
    })
    if (outcome.status === 'cancelled') {
      return finish({ status: 'cancelled', auth: getCurrentOmniProfileAuthStatus(userDataPath) })
    }
    if (outcome.status === 'refused') {
      return finish({
        status: 'failed',
        auth: getCurrentOmniProfileAuthStatus(userDataPath),
        error: outcome.error
      })
    }
    return finish({
      status: 'connected',
      auth: getCurrentOmniProfileAuthStatus(userDataPath),
      activeProfileId: outcome.list.activeProfileId,
      profiles: outcome.list.profiles
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (
      message === 'omni_cloud_auth_timeout' &&
      connectAttempts.isNewestCloudConnectAttempt(attempt)
    ) {
      return finish({ status: 'timed-out', auth: getCurrentOmniProfileAuthStatus(userDataPath) })
    }
    if (
      message === 'omni_cloud_auth_timeout' ||
      message === 'omni_cloud_auth_denied' ||
      message === 'omni_cloud_auth_cancelled'
    ) {
      return finish({ status: 'cancelled', auth: getCurrentOmniProfileAuthStatus(userDataPath) })
    }
    return finish({
      status: 'failed',
      auth: getCurrentOmniProfileAuthStatus(userDataPath),
      error: message
    })
  } finally {
    endOmniCloudSignInProgress(attempt)
  }
}

export async function signOutCurrentOmniProfile(
  userDataPath: string
): Promise<SignOutCurrentOmniProfileResult> {
  // Pending browser sign-ins must not relink after explicit sign-out.
  const signOutEpoch = invalidateOutstandingCloudConnectAttempts()
  const active = ensureActiveOmniProfile(userDataPath)
  const configState = getOmniCloudAuthConfig()
  const session = readCloudSession(active.profile.id, userDataPath)
  // Fence before network I/O so in-flight refreshes cannot save after sign-out.
  invalidateCloudSessionChanges(active.profile.id, userDataPath)
  if (!isOmniCloudDevAuthEnabled() && configState.configured && session.status === 'found') {
    await revokeOmniCloudSession(configState.config, session.session).catch(() => undefined)
  }
  if (connectAttempts.cloudConnectLinkEpoch() > signOutEpoch) {
    const current = ensureActiveOmniProfile(userDataPath)
    return {
      status: 'signed-out',
      auth: getCurrentOmniProfileAuthStatus(userDataPath),
      activeProfileId: current.index.activeProfileId,
      profiles: current.index.profiles
    }
  }
  signOutCloudSession(active.profile.id, userDataPath)
  const list = unlinkOmniProfileFromCloud(active.profile.id, userDataPath)
  try {
    clearRelayRegionPreferenceCache(userDataPath)
  } catch {
    // A leftover latency cache must not fail the sign-out itself.
  }
  return {
    status: 'signed-out',
    auth: getCurrentOmniProfileAuthStatus(userDataPath),
    activeProfileId: list.activeProfileId,
    profiles: list.profiles
  }
}

export async function createCloudLinkedOmniProfile(
  userDataPath: string,
  args: CreateCloudLinkedOmniProfileArgs
): Promise<CreateCloudLinkedOmniProfileResult> {
  const active = ensureActiveOmniProfile(userDataPath)
  if (isOmniCloudDevAuthEnabled()) {
    const result = createDevCloudLinkedOmniProfile(active, userDataPath, args)
    if (result.status !== 'created') {
      return {
        status: 'reconnect-required',
        auth: getOmniProfileAuthStatusFromProfile(active, userDataPath)
      }
    }
    return {
      status: 'created',
      auth: getCurrentOmniProfileAuthStatus(userDataPath),
      activeProfileId: result.list.activeProfileId,
      profiles: result.list.profiles,
      profile: result.list.profile
    }
  }

  const configState = getOmniCloudAuthConfig()
  if (!configState.configured) {
    return {
      status: 'unconfigured',
      auth: getOmniProfileAuthStatusFromProfile(active, userDataPath)
    }
  }
  try {
    const operation = await runWithFreshOmniCloudSession(
      configState.config,
      active,
      userDataPath,
      (session) => createOmniCloudProfile(configState.config, session, args)
    )
    if (operation.status !== 'ok') {
      return {
        status: 'reconnect-required',
        auth: getOmniProfileAuthStatusFromProfile(active, userDataPath)
      }
    }
    const created = operation.value
    const list = createCloudLinkedOmniProfileRecord(
      created.cloud,
      { name: args.name },
      userDataPath
    )
    signInCloudSession(list.profile.id, userDataPath, created)
    return {
      status: 'created',
      auth: getCurrentOmniProfileAuthStatus(userDataPath),
      activeProfileId: list.activeProfileId,
      profiles: list.profiles,
      profile: list.profile
    }
  } catch (error) {
    return {
      status: 'failed',
      auth: getCurrentOmniProfileAuthStatus(userDataPath),
      error: error instanceof Error ? error.message : String(error)
    }
  }
}

export async function selectCurrentOmniProfileOrg(
  userDataPath: string,
  orgId: string
): Promise<SelectOmniProfileOrgResult> {
  const active = ensureActiveOmniProfile(userDataPath)
  if (isOmniCloudDevAuthEnabled()) {
    const result = selectDevOmniCloudOrg(active, userDataPath, orgId)
    if (result.status !== 'updated') {
      return {
        status: 'reconnect-required',
        auth: getOmniProfileAuthStatusFromProfile(active, userDataPath)
      }
    }
    return {
      status: 'selected',
      auth: getCurrentOmniProfileAuthStatus(userDataPath),
      activeProfileId: result.list.activeProfileId,
      profiles: result.list.profiles
    }
  }

  const configState = getOmniCloudAuthConfig()
  if (!configState.configured) {
    return {
      status: 'unconfigured',
      auth: getOmniProfileAuthStatusFromProfile(active, userDataPath)
    }
  }
  try {
    const list = await selectCloudOrg({
      config: configState.config,
      active,
      userDataPath,
      orgId
    })
    if (!list) {
      return {
        status: 'reconnect-required',
        auth: getOmniProfileAuthStatusFromProfile(active, userDataPath)
      }
    }
    return {
      status: 'selected',
      auth: getCurrentOmniProfileAuthStatus(userDataPath),
      activeProfileId: list.activeProfileId,
      profiles: list.profiles
    }
  } catch (error) {
    return {
      status: 'failed',
      auth: getCurrentOmniProfileAuthStatus(userDataPath),
      error: error instanceof Error ? error.message : String(error)
    }
  }
}
