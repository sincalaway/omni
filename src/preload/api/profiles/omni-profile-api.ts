import type {
  OmniCloudSignInProgress,
  ConnectCurrentOmniProfileResult,
  CreateCloudLinkedOmniProfileArgs,
  CreateCloudLinkedOmniProfileResult,
  CreateLocalOmniProfileArgs,
  CreateLocalOmniProfileResult,
  FindOmniProfileProjectsByPathArgs,
  FindOmniProfileProjectsByPathResult,
  OmniProfileAuthStatus,
  OmniProfileListResult,
  OmniProfileOrgInviteRevokeArgs,
  OmniProfileOrgMemberChangeRoleArgs,
  OmniProfileOrgMemberInviteArgs,
  OmniProfileOrgMemberMutationResult,
  OmniProfileOrgMemberRemoveArgs,
  OmniProfileOrgMembersListArgs,
  OmniProfileOrgMembersListResult,
  RefreshCurrentOmniProfileAuthResult,
  SelectOmniProfileOrgArgs,
  SelectOmniProfileOrgResult,
  SignOutCurrentOmniProfileResult,
  SwitchOmniProfileArgs,
  SwitchOmniProfileResult,
  TransferOmniProfileProjectArgs,
  TransferOmniProfileProjectResult
} from '../../../shared/omni-profiles/omni-profiles'
import type {
  OmniCloudConsoleOpenArgs,
  OmniCloudConsoleOpenResult
} from '../../../shared/omni-cloud-console'

export type OmniProfileApi = {
  list: () => Promise<OmniProfileListResult>
  authStatus: () => Promise<OmniProfileAuthStatus>
  /** Fires when main changed the stored auth status on its own (e.g. a revoked session). */
  onAuthStatusChanged: (callback: () => void) => () => void
  createLocal: (args?: CreateLocalOmniProfileArgs) => Promise<CreateLocalOmniProfileResult>
  createCloudLinked: (
    args?: CreateCloudLinkedOmniProfileArgs
  ) => Promise<CreateCloudLinkedOmniProfileResult>
  switchProfile: (args: SwitchOmniProfileArgs) => Promise<SwitchOmniProfileResult>
  transferProject: (
    args: TransferOmniProfileProjectArgs
  ) => Promise<TransferOmniProfileProjectResult>
  findProjectProfiles: (
    args: FindOmniProfileProjectsByPathArgs
  ) => Promise<FindOmniProfileProjectsByPathResult>
  connectCurrent: () => Promise<ConnectCurrentOmniProfileResult>
  signInProgress: () => Promise<OmniCloudSignInProgress | null>
  onSignInProgressChanged: (
    callback: (progress: OmniCloudSignInProgress | null) => void
  ) => () => void
  cancelSignIn: () => Promise<void>
  refreshAuth: () => Promise<RefreshCurrentOmniProfileAuthResult>
  signOutCurrent: () => Promise<SignOutCurrentOmniProfileResult>
  selectOrg: (args: SelectOmniProfileOrgArgs) => Promise<SelectOmniProfileOrgResult>
  orgMembersList: (args: OmniProfileOrgMembersListArgs) => Promise<OmniProfileOrgMembersListResult>
  orgMemberInvite: (
    args: OmniProfileOrgMemberInviteArgs
  ) => Promise<OmniProfileOrgMemberMutationResult>
  orgInviteRevoke: (
    args: OmniProfileOrgInviteRevokeArgs
  ) => Promise<OmniProfileOrgMemberMutationResult>
  orgMemberChangeRole: (
    args: OmniProfileOrgMemberChangeRoleArgs
  ) => Promise<OmniProfileOrgMemberMutationResult>
  orgMemberRemove: (
    args: OmniProfileOrgMemberRemoveArgs
  ) => Promise<OmniProfileOrgMemberMutationResult>
  /** Opens a web console page in the system browser, signed in when auth issues a ticket. */
  openCloudConsole: (args: OmniCloudConsoleOpenArgs) => Promise<OmniCloudConsoleOpenResult>
}
