import { ipcMain } from 'electron'
import type {
  OmniOrgRole,
  OmniProfileOrgInviteRevokeArgs,
  OmniProfileOrgMemberChangeRoleArgs,
  OmniProfileOrgMemberInviteArgs,
  OmniProfileOrgMemberMutationResult,
  OmniProfileOrgMemberRemoveArgs,
  OmniProfileOrgMembersListArgs,
  OmniProfileOrgMembersListResult
} from '../../../shared/omni-profiles/omni-profiles'
import { getProfileUserDataPath } from '../../omni-profiles/profile-storage-paths'
import {
  changeOmniProfileOrgMemberRole,
  inviteOmniProfileOrgMember,
  listOmniProfileOrgMembers,
  removeOmniProfileOrgMember,
  revokeOmniProfileOrgInvite
} from '../../omni-profiles/cloud-org/profile-cloud-org-members-service'

function orgMembersScopedArgs(args: unknown): { orgId: string; record: Record<string, unknown> } {
  if (!args || typeof args !== 'object') {
    throw new Error('invalid_omni_profile_org_selection')
  }
  const record = args as Record<string, unknown>
  const orgId = typeof record.orgId === 'string' ? record.orgId.trim() : ''
  if (!orgId) {
    throw new Error('invalid_omni_profile_org_selection')
  }
  return { orgId, record }
}

function orgRoleFromUnknown(value: unknown): OmniOrgRole {
  if (value === 'owner' || value === 'admin' || value === 'member') {
    return value
  }
  throw new Error('invalid_omni_org_role')
}

function orgEmailFromUnknown(value: unknown): string {
  const email = typeof value === 'string' ? value.trim() : ''
  if (!email) {
    throw new Error('invalid_omni_org_member_email')
  }
  return email
}

function orgUserIdFromUnknown(value: unknown): string {
  const userId = typeof value === 'string' ? value.trim() : ''
  if (!userId) {
    throw new Error('invalid_omni_org_member_user')
  }
  return userId
}

function orgMemberInviteArgsFromUnknown(args: unknown): OmniProfileOrgMemberInviteArgs {
  const { orgId, record } = orgMembersScopedArgs(args)
  return { orgId, email: orgEmailFromUnknown(record.email), role: orgRoleFromUnknown(record.role) }
}

function orgInviteRevokeArgsFromUnknown(args: unknown): OmniProfileOrgInviteRevokeArgs {
  const { orgId, record } = orgMembersScopedArgs(args)
  return { orgId, email: orgEmailFromUnknown(record.email) }
}

function orgMemberChangeRoleArgsFromUnknown(args: unknown): OmniProfileOrgMemberChangeRoleArgs {
  const { orgId, record } = orgMembersScopedArgs(args)
  return {
    orgId,
    userId: orgUserIdFromUnknown(record.userId),
    role: orgRoleFromUnknown(record.role)
  }
}

function orgMemberRemoveArgsFromUnknown(args: unknown): OmniProfileOrgMemberRemoveArgs {
  const { orgId, record } = orgMembersScopedArgs(args)
  return { orgId, userId: orgUserIdFromUnknown(record.userId) }
}

export function registerOmniProfileOrgMemberHandlers(): void {
  ipcMain.handle(
    'omniProfiles:orgMembersList',
    async (
      _event,
      rawArgs: OmniProfileOrgMembersListArgs
    ): Promise<OmniProfileOrgMembersListResult> =>
      listOmniProfileOrgMembers(getProfileUserDataPath(), orgMembersScopedArgs(rawArgs).orgId)
  )

  ipcMain.handle(
    'omniProfiles:orgMemberInvite',
    async (
      _event,
      rawArgs: OmniProfileOrgMemberInviteArgs
    ): Promise<OmniProfileOrgMemberMutationResult> =>
      inviteOmniProfileOrgMember(getProfileUserDataPath(), orgMemberInviteArgsFromUnknown(rawArgs))
  )

  ipcMain.handle(
    'omniProfiles:orgInviteRevoke',
    async (
      _event,
      rawArgs: OmniProfileOrgInviteRevokeArgs
    ): Promise<OmniProfileOrgMemberMutationResult> =>
      revokeOmniProfileOrgInvite(getProfileUserDataPath(), orgInviteRevokeArgsFromUnknown(rawArgs))
  )

  ipcMain.handle(
    'omniProfiles:orgMemberChangeRole',
    async (
      _event,
      rawArgs: OmniProfileOrgMemberChangeRoleArgs
    ): Promise<OmniProfileOrgMemberMutationResult> =>
      changeOmniProfileOrgMemberRole(
        getProfileUserDataPath(),
        orgMemberChangeRoleArgsFromUnknown(rawArgs)
      )
  )

  ipcMain.handle(
    'omniProfiles:orgMemberRemove',
    async (
      _event,
      rawArgs: OmniProfileOrgMemberRemoveArgs
    ): Promise<OmniProfileOrgMemberMutationResult> =>
      removeOmniProfileOrgMember(getProfileUserDataPath(), orgMemberRemoveArgsFromUnknown(rawArgs))
  )
}
