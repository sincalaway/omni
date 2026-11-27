import type {
  OmniProfileOrgInviteRevokeArgs,
  OmniProfileOrgMemberChangeRoleArgs,
  OmniProfileOrgMemberInviteArgs,
  OmniProfileOrgMemberMutationResult,
  OmniProfileOrgMemberRemoveArgs,
  OmniProfileOrgMembersListResult
} from '../../../shared/omni-profiles/omni-profiles'
import type { ActiveOmniProfileState } from '../profile-index-store'
import { ensureActiveOmniProfile } from '../profile-index-store'
import type { OmniCloudAuthConfig } from '../cloud-auth/profile-cloud-auth-config'
import {
  getOmniCloudAuthConfig,
  isOmniCloudDevAuthEnabled
} from '../cloud-auth/profile-cloud-auth-config'
import type { OmniCloudSession } from '../cloud-session/profile-cloud-session-store'
import { OmniCloudRequestError } from '../cloud-auth/profile-cloud-client'
import { runWithFreshOmniCloudSession } from '../cloud-session/profile-cloud-session-refresh'
import {
  changeOmniCloudOrgMemberRole,
  inviteOmniCloudOrgMember,
  listOmniCloudOrgMembers,
  removeOmniCloudOrgMember,
  revokeOmniCloudOrgInvite
} from './profile-cloud-org-members-client'
import {
  changeDevOmniCloudOrgMemberRole,
  inviteDevOmniCloudOrgMember,
  listDevOmniCloudOrgMembers,
  removeDevOmniCloudOrgMember,
  revokeDevOmniCloudOrgInvite
} from './profile-cloud-dev-org-members'

type OrgCallResult<T> =
  | { status: 'ok'; value: T }
  | { status: 'reconnect-required' }
  | { status: 'request-error'; error: OmniCloudRequestError }
  | { status: 'failed'; error: string }

// Only 401 should trigger session refresh; return business/permission failures as values.
async function runOrgMemberCall<T>(
  config: OmniCloudAuthConfig,
  active: ActiveOmniProfileState,
  userDataPath: string,
  call: (session: OmniCloudSession) => Promise<T>
): Promise<OrgCallResult<T>> {
  try {
    const operation = await runWithFreshOmniCloudSession(
      config,
      active,
      userDataPath,
      async (session) => {
        try {
          return { ok: true as const, value: await call(session) }
        } catch (error) {
          if (error instanceof OmniCloudRequestError && error.statusCode !== 401) {
            return { ok: false as const, error }
          }
          throw error
        }
      }
    )
    if (operation.status !== 'ok') {
      return { status: 'reconnect-required' }
    }
    const outcome = operation.value
    return outcome.ok
      ? { status: 'ok', value: outcome.value }
      : { status: 'request-error', error: outcome.error }
  } catch (error) {
    return { status: 'failed', error: error instanceof Error ? error.message : String(error) }
  }
}

function mapMutationRequestError(error: OmniCloudRequestError): OmniProfileOrgMemberMutationResult {
  switch (error.statusCode) {
    case 403:
      return { status: 'forbidden' }
    case 404:
      return { status: 'not-found' }
    case 409:
      return {
        status: 'conflict',
        reason: error.errorCode === 'already_member' ? 'already_member' : 'already_invited'
      }
    case 400:
      return {
        status: 'invalid',
        reason:
          error.errorCode === 'cannot_remove_self' ? 'cannot_remove_self' : 'cannot_change_own_role'
      }
    default:
      return { status: 'failed', error: error.message }
  }
}

function mapMutationResult(result: OrgCallResult<void>): OmniProfileOrgMemberMutationResult {
  switch (result.status) {
    case 'ok':
      return { status: 'ok' }
    case 'reconnect-required':
      return { status: 'reconnect-required' }
    case 'request-error':
      return mapMutationRequestError(result.error)
    case 'failed':
      return { status: 'failed', error: result.error }
  }
}

export async function listOmniProfileOrgMembers(
  userDataPath: string,
  orgId: string
): Promise<OmniProfileOrgMembersListResult> {
  const active = ensureActiveOmniProfile(userDataPath)
  if (isOmniCloudDevAuthEnabled()) {
    return { status: 'ok', roster: listDevOmniCloudOrgMembers(orgId) }
  }
  const configState = getOmniCloudAuthConfig()
  if (!configState.configured) {
    return { status: 'unconfigured' }
  }
  const result = await runOrgMemberCall(configState.config, active, userDataPath, (session) =>
    listOmniCloudOrgMembers(configState.config, session, orgId)
  )
  switch (result.status) {
    case 'ok':
      return { status: 'ok', roster: result.value }
    case 'reconnect-required':
      return { status: 'reconnect-required' }
    case 'request-error':
      return { status: 'failed', error: result.error.message }
    case 'failed':
      return { status: 'failed', error: result.error }
  }
}

export async function inviteOmniProfileOrgMember(
  userDataPath: string,
  args: OmniProfileOrgMemberInviteArgs
): Promise<OmniProfileOrgMemberMutationResult> {
  const active = ensureActiveOmniProfile(userDataPath)
  if (isOmniCloudDevAuthEnabled()) {
    return inviteDevOmniCloudOrgMember(args)
  }
  const configState = getOmniCloudAuthConfig()
  if (!configState.configured) {
    return { status: 'unconfigured' }
  }
  return mapMutationResult(
    await runOrgMemberCall(configState.config, active, userDataPath, (session) =>
      inviteOmniCloudOrgMember(configState.config, session, args)
    )
  )
}

export async function revokeOmniProfileOrgInvite(
  userDataPath: string,
  args: OmniProfileOrgInviteRevokeArgs
): Promise<OmniProfileOrgMemberMutationResult> {
  const active = ensureActiveOmniProfile(userDataPath)
  if (isOmniCloudDevAuthEnabled()) {
    return revokeDevOmniCloudOrgInvite(args)
  }
  const configState = getOmniCloudAuthConfig()
  if (!configState.configured) {
    return { status: 'unconfigured' }
  }
  return mapMutationResult(
    await runOrgMemberCall(configState.config, active, userDataPath, (session) =>
      revokeOmniCloudOrgInvite(configState.config, session, args)
    )
  )
}

export async function changeOmniProfileOrgMemberRole(
  userDataPath: string,
  args: OmniProfileOrgMemberChangeRoleArgs
): Promise<OmniProfileOrgMemberMutationResult> {
  const active = ensureActiveOmniProfile(userDataPath)
  if (isOmniCloudDevAuthEnabled()) {
    return changeDevOmniCloudOrgMemberRole(args)
  }
  const configState = getOmniCloudAuthConfig()
  if (!configState.configured) {
    return { status: 'unconfigured' }
  }
  return mapMutationResult(
    await runOrgMemberCall(configState.config, active, userDataPath, (session) =>
      changeOmniCloudOrgMemberRole(configState.config, session, args)
    )
  )
}

export async function removeOmniProfileOrgMember(
  userDataPath: string,
  args: OmniProfileOrgMemberRemoveArgs
): Promise<OmniProfileOrgMemberMutationResult> {
  const active = ensureActiveOmniProfile(userDataPath)
  if (isOmniCloudDevAuthEnabled()) {
    return removeDevOmniCloudOrgMember(args)
  }
  const configState = getOmniCloudAuthConfig()
  if (!configState.configured) {
    return { status: 'unconfigured' }
  }
  return mapMutationResult(
    await runOrgMemberCall(configState.config, active, userDataPath, (session) =>
      removeOmniCloudOrgMember(configState.config, session, args)
    )
  )
}
