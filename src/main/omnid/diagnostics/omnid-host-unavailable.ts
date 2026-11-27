// Remember repeatable deployment refusals per app version; host-fixable settings must be reprobed.

export class OmnidHostUnsupportedError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'OmnidHostUnsupportedError'
  }
}

export class OmnidArtifactsUnavailableError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'OmnidArtifactsUnavailableError'
  }
}

export class OmnidStdioBridgeUnavailableError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'OmnidStdioBridgeUnavailableError'
  }
}

export const OMNID_TUNNEL_UNAVAILABLE_REASON = 'ssh_tunnel_unavailable'
export const OMNID_WINDOWS_LAUNCH_REFUSED_CODE = 'omnid_windows_launch_refused'
export const OMNID_WINDOWS_COMMAND_LINE_UNSAFE_CODE = 'omnid_windows_command_line_unsafe'

export type OmnidHostUnavailableReason =
  | 'unsupported_host'
  | 'artifacts_unavailable'
  | 'libc_unidentified'
  | 'runtime_self_test'
  | 'runtime_noexec'
  | 'windows_build_unsupported'
  | 'windows_no_extractor'
  | 'security_software'
  | 'native_preflight'
  | typeof OMNID_TUNNEL_UNAVAILABLE_REASON

const UNAVAILABLE_BY_ERROR_NAME: Record<string, OmnidHostUnavailableReason> = {
  OmnidHostUnsupportedError: 'unsupported_host',
  OmnidArtifactsUnavailableError: 'artifacts_unavailable',
  OmnidRemoteLaunchUnsupportedError: 'unsupported_host',
  UnidentifiedHostLibcError: 'libc_unidentified',
  RemoteNodeRuntimeSelfTestError: 'runtime_self_test',
  RemoteNodeRuntimeNoexecError: 'runtime_noexec',
  RemoteWindowsBuildUnsupportedError: 'windows_build_unsupported',
  RemoteNodeRuntimeNoExtractorError: 'windows_no_extractor',
  RemoteNodeRuntimeSecurityModifiedError: 'security_software',
  OmnidStdioBridgeUnavailableError: OMNID_TUNNEL_UNAVAILABLE_REASON,
  OmnidWindowsLaunchRefusedError: 'unsupported_host',
  OmnidWindowsCommandLineError: 'unsupported_host'
}

// Native preflight, PTY self-test and permanent Windows refusals repeat; transient races do not.
const UNAVAILABLE_BY_DEFERRAL_CODE: Record<string, OmnidHostUnavailableReason> = {
  omnid_candidate_preflight_failed: 'native_preflight',
  omnid_activation_pty_self_test_failed: 'native_preflight',
  [OMNID_WINDOWS_LAUNCH_REFUSED_CODE]: 'unsupported_host',
  [OMNID_WINDOWS_COMMAND_LINE_UNSAFE_CODE]: 'unsupported_host'
}

// Reprobed on every connect, so fixing or upgrading the host needs no new Omni version.
const FIXABLE_ON_HOST: ReadonlySet<string> = new Set<OmnidHostUnavailableReason>([
  'runtime_noexec',
  'windows_build_unsupported',
  'windows_no_extractor'
])

export function isOmnidHostUnavailableFixableOnHost(reason: string): boolean {
  return FIXABLE_ON_HOST.has(reason)
}

export function omnidCandidateLaunchFailureCode(error: unknown): string {
  const code = error instanceof Error && 'code' in error ? error.code : undefined
  return code === OMNID_WINDOWS_LAUNCH_REFUSED_CODE ||
    code === OMNID_WINDOWS_COMMAND_LINE_UNSAFE_CODE
    ? code
    : 'omnid_candidate_launch_failed'
}

export function classifyOmnidHostUnavailable(failure: unknown): OmnidHostUnavailableReason | null {
  if (failure instanceof Error) {
    return UNAVAILABLE_BY_ERROR_NAME[failure.name] ?? null
  }
  if (failure && typeof failure === 'object' && 'code' in failure) {
    const code = failure.code
    return typeof code === 'string' ? (UNAVAILABLE_BY_DEFERRAL_CODE[code] ?? null) : null
  }
  return null
}
