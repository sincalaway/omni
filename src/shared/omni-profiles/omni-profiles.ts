import './constants'
import { OMNI_BROWSER_PARTITION } from '../browser/browser-session-partition'
import type { ExecutionHostId } from '../execution-host/execution-host'
import type { OmniCloudCapabilities } from './omni-cloud-capabilities'

export const OMNI_PROFILE_INDEX_SCHEMA_VERSION = 1
export const DEFAULT_LOCAL_OMNI_PROFILE_ID = 'local-default'
export const DEFAULT_LOCAL_OMNI_PROFILE_NAME = 'Personal'
/** Main -> renderer push when the stored auth status changed without the renderer asking. */
export const OMNI_PROFILE_AUTH_STATUS_CHANGED_CHANNEL = 'omniProfiles:authStatusChanged'
export const OMNI_PROFILE_SIGN_IN_PROGRESS_CHANGED_CHANNEL = 'omniProfiles:signInProgressChanged'
const LEGACY_OMNI_BROWSER_SESSION_PARTITION_PREFIX = 'persist:omni-browser-session-'

export type OmniProfileAvatar = {
  kind: 'initials'
  initials: string
  color: 'neutral'
}

export type OmniProfileKind = 'local' | 'cloud-linked'

export type OmniProfileCloudSummary = {
  cloudProfileId: string
  userId: string
  email: string
  displayName?: string
  activeOrgId?: string
  activeOrgName?: string
  linkedAt: number
}

export type OmniCloudOrgSummary = {
  orgId: string
  name: string
  role?: string
}

export type { OmniCloudCapabilities, OmniCloudCapabilityFlags } from './omni-cloud-capabilities'

export type OmniCloudSessionPersistence = 'none' | 'encrypted' | 'memory-only' | 'dev-plaintext'

export type OmniProfileAuthState = 'local' | 'unconfigured' | 'connected' | 'reconnect-required'

export type OmniProfileAuthStatus = {
  activeProfileId: string
  configured: boolean
  state: OmniProfileAuthState
  persistence: OmniCloudSessionPersistence
  cloud?: OmniProfileCloudSummary
  organizations?: OmniCloudOrgSummary[]
  capabilities?: OmniCloudCapabilities
  credentialError?: string
  setupMessage?: string
}

export type OmniProfileSummary = {
  id: string
  name: string
  avatar: OmniProfileAvatar
  kind: OmniProfileKind
  createdAt: number
  updatedAt: number
  lastOpenedAt: number
  cloud?: OmniProfileCloudSummary
}

export type OmniProfileIndex = {
  schemaVersion: number
  activeProfileId: string
  profiles: OmniProfileSummary[]
}

export type OmniProfileListState = {
  activeProfileId: string
  profiles: OmniProfileSummary[]
}

export type OmniProfileListResult = OmniProfileListState & {
  // Gate the multi-profile switcher; default builds use one-profile account menus.
  multiProfileUi: boolean
}

export type CreateLocalOmniProfileArgs = {
  name?: string
}

export type CreateLocalOmniProfileResult = OmniProfileListState & {
  profile: OmniProfileSummary
}

export type CreateCloudLinkedOmniProfileArgs = {
  orgId?: string
  name?: string
}

export type SwitchOmniProfileArgs = {
  profileId: string
}

export type SwitchOmniProfileResult = {
  status: 'already-active' | 'relaunching'
}

export type TransferOmniProfileProjectMode = 'move' | 'copy'

export type TransferOmniProfileProjectArgs = {
  sourceProfileId: string
  targetProfileId: string
  repoId: string
  mode: TransferOmniProfileProjectMode
}

export type FindOmniProfileProjectsByPathArgs = {
  path: string
  connectionId?: string | null
  executionHostId?: ExecutionHostId | null
  excludeProfileId?: string | null
}

export type OmniProfileProjectPresence = {
  profileId: string
  profileName: string
  profileKind: OmniProfileKind
  repoId: string
  repoName: string
}

export type FindOmniProfileProjectsByPathResult = {
  projects: OmniProfileProjectPresence[]
}

export type TransferOmniProfileProjectResult =
  | {
      status: 'transferred'
      mode: TransferOmniProfileProjectMode
      sourceProfileId: string
      targetProfileId: string
      sourceRepoId: string
      targetRepoId: string
      targetProjectId: string | null
      willRelaunch?: boolean
    }
  | {
      status: 'duplicate-target'
      sourceProfileId: string
      targetProfileId: string
      sourceRepoId: string
      duplicateRepoId: string
    }

/** A sign-in in flight; `link` is set only while the browser has not answered yet. */
export type OmniCloudSignInProgress = { link: string | null }

export type ConnectCurrentOmniProfileResult =
  | {
      status: 'connected'
      auth: OmniProfileAuthStatus
      activeProfileId: string
      profiles: OmniProfileSummary[]
    }
  | {
      status: 'unconfigured'
      auth: OmniProfileAuthStatus
    }
  | {
      status: 'cancelled'
      auth: OmniProfileAuthStatus
    }
  | {
      status: 'timed-out'
      auth: OmniProfileAuthStatus
    }
  | {
      status: 'failed'
      auth: OmniProfileAuthStatus
      error: string
    }

export type CreateCloudLinkedOmniProfileResult =
  | {
      status: 'created'
      auth: OmniProfileAuthStatus
      activeProfileId: string
      profiles: OmniProfileSummary[]
      profile: OmniProfileSummary
    }
  | {
      status: 'unconfigured' | 'reconnect-required'
      auth: OmniProfileAuthStatus
    }
  | {
      status: 'failed'
      auth: OmniProfileAuthStatus
      error: string
    }

export type SignOutCurrentOmniProfileResult = {
  status: 'signed-out'
  auth: OmniProfileAuthStatus
  activeProfileId: string
  profiles: OmniProfileSummary[]
}

export type SelectOmniProfileOrgArgs = {
  orgId: string
}

export type SelectOmniProfileOrgResult =
  | {
      status: 'selected'
      auth: OmniProfileAuthStatus
      activeProfileId: string
      profiles: OmniProfileSummary[]
    }
  | {
      status: 'unconfigured' | 'reconnect-required'
      auth: OmniProfileAuthStatus
    }
  | {
      status: 'failed'
      auth: OmniProfileAuthStatus
      error: string
    }

export type RefreshCurrentOmniProfileAuthResult =
  | {
      status: 'refreshed'
      auth: OmniProfileAuthStatus
      activeProfileId: string
      profiles: OmniProfileSummary[]
    }
  | {
      status: 'local' | 'unconfigured' | 'reconnect-required'
      auth: OmniProfileAuthStatus
    }
  | {
      status: 'failed'
      auth: OmniProfileAuthStatus
      error: string
    }

// Mirror the server’s fixed role enum so UI options cannot drift from accepted API values.
export type OmniOrgRole = 'owner' | 'admin' | 'member'

export type OmniOrgMember = {
  // Provisioned teammates without sign-in have no userId; disable mutations requiring that key.
  userId: string | null
  email: string
  displayName?: string
  role: OmniOrgRole
}

export type OmniOrgPendingInvite = {
  email: string
  role: OmniOrgRole
  createdAt: number
}

export type OmniOrgMembersRoster = {
  members: OmniOrgMember[]
  pendingInvites: OmniOrgPendingInvite[]
  viewerRole: OmniOrgRole
  canManageMembers: boolean
}

export type OmniProfileOrgMembersListArgs = {
  orgId: string
}

export type OmniProfileOrgMemberInviteArgs = {
  orgId: string
  email: string
  role: OmniOrgRole
}

export type OmniProfileOrgInviteRevokeArgs = {
  orgId: string
  email: string
}

export type OmniProfileOrgMemberChangeRoleArgs = {
  orgId: string
  userId: string
  role: OmniOrgRole
}

export type OmniProfileOrgMemberRemoveArgs = {
  orgId: string
  userId: string
}

export type OmniProfileOrgMembersListResult =
  | { status: 'ok'; roster: OmniOrgMembersRoster }
  | { status: 'unconfigured' | 'reconnect-required' }
  | { status: 'failed'; error: string }

export type OmniOrgInviteConflictReason = 'already_member' | 'already_invited'
export type OmniOrgMutationInvalidReason = 'cannot_change_own_role' | 'cannot_remove_self'

export type OmniProfileOrgMemberMutationResult =
  | { status: 'ok' }
  | { status: 'unconfigured' | 'reconnect-required' | 'forbidden' | 'not-found' }
  | { status: 'conflict'; reason: OmniOrgInviteConflictReason }
  | { status: 'invalid'; reason: OmniOrgMutationInvalidReason }
  | { status: 'failed'; error: string }

export function createDefaultLocalOmniProfile(now: number): OmniProfileSummary {
  return {
    id: DEFAULT_LOCAL_OMNI_PROFILE_ID,
    name: DEFAULT_LOCAL_OMNI_PROFILE_NAME,
    avatar: { kind: 'initials', initials: 'P', color: 'neutral' },
    kind: 'local',
    createdAt: now,
    updatedAt: now,
    lastOpenedAt: now
  }
}

function profilePartitionHash(value: string): string {
  let hash = 2166136261
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

export function getOmniProfileBrowserPartitionSegment(profileId: string): string {
  const safe = profileId.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 48) || 'profile'
  return `${safe}-${profilePartitionHash(profileId)}`
}

export function getOmniProfileBrowserDefaultPartition(profileId: string): string {
  if (profileId === DEFAULT_LOCAL_OMNI_PROFILE_ID) {
    return OMNI_BROWSER_PARTITION
  }
  return `persist:omni-profile-${getOmniProfileBrowserPartitionSegment(profileId)}-browser-default`
}

export function getOmniProfileBrowserSessionPartition(
  profileId: string,
  browserSessionProfileId: string
): string {
  if (profileId === DEFAULT_LOCAL_OMNI_PROFILE_ID) {
    return `${LEGACY_OMNI_BROWSER_SESSION_PARTITION_PREFIX}${browserSessionProfileId}`
  }
  return `persist:omni-profile-${getOmniProfileBrowserPartitionSegment(
    profileId
  )}-browser-session-${browserSessionProfileId}`
}
