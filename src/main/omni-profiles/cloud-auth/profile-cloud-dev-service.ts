import type {
  CreateCloudLinkedOmniProfileArgs,
  OmniProfileListState
} from '../../../shared/omni-profiles/omni-profiles'
import type { ActiveOmniProfileState } from '../profile-index-store'
import { createCloudLinkedOmniProfileRecord, linkOmniProfileToCloud } from './profile-cloud-index'
import { readCloudSession, signInCloudSession } from '../cloud-session/profile-cloud-session-owner'
import { createDevOmniCloudSession } from './profile-cloud-dev-auth'

type DevCreateProfileResult =
  | {
      status: 'created'
      list: ReturnType<typeof createCloudLinkedOmniProfileRecord>
    }
  | { status: 'reconnect-required' }

type DevMutationResult =
  | {
      status: 'updated'
      list: OmniProfileListState
    }
  | { status: 'reconnect-required' }

export function connectDevOmniCloudProfile(
  active: ActiveOmniProfileState,
  userDataPath: string
): OmniProfileListState {
  const session = createDevOmniCloudSession({ localProfileId: active.profile.id })
  signInCloudSession(active.profile.id, userDataPath, session)
  return linkOmniProfileToCloud(active.profile.id, session.cloud, userDataPath)
}

export function createDevCloudLinkedOmniProfile(
  active: ActiveOmniProfileState,
  userDataPath: string,
  args: CreateCloudLinkedOmniProfileArgs
): DevCreateProfileResult {
  if (readCloudSession(active.profile.id, userDataPath).status !== 'found') {
    return { status: 'reconnect-required' }
  }
  const session = createDevOmniCloudSession({ orgId: args.orgId })
  const list = createCloudLinkedOmniProfileRecord(session.cloud, { name: args.name }, userDataPath)
  signInCloudSession(list.profile.id, userDataPath, session)
  return { status: 'created', list }
}

export function refreshDevOmniCloudProfile(
  active: ActiveOmniProfileState,
  userDataPath: string
): DevMutationResult {
  if (
    !active.profile.cloud ||
    readCloudSession(active.profile.id, userDataPath).status !== 'found'
  ) {
    return { status: 'reconnect-required' }
  }
  const session = createDevOmniCloudSession({
    localProfileId: active.profile.id,
    cloudProfileId: active.profile.cloud.cloudProfileId,
    orgId: active.profile.cloud.activeOrgId
  })
  signInCloudSession(active.profile.id, userDataPath, session)
  return {
    status: 'updated',
    list: linkOmniProfileToCloud(active.profile.id, session.cloud, userDataPath)
  }
}

export function selectDevOmniCloudOrg(
  active: ActiveOmniProfileState,
  userDataPath: string,
  orgId: string
): DevMutationResult {
  if (
    !active.profile.cloud ||
    readCloudSession(active.profile.id, userDataPath).status !== 'found'
  ) {
    return { status: 'reconnect-required' }
  }
  const session = createDevOmniCloudSession({
    localProfileId: active.profile.id,
    cloudProfileId: active.profile.cloud.cloudProfileId,
    orgId
  })
  signInCloudSession(active.profile.id, userDataPath, session)
  return {
    status: 'updated',
    list: linkOmniProfileToCloud(active.profile.id, session.cloud, userDataPath)
  }
}
