// Remember failures only for this session so restarting retries once.
export type OmnidUpdateFailureHost = { kind: 'ssh' | 'wsl'; id: string }

export type OmnidUpdateFailure = { code: string; reason: string }

const failedThisLaunch = new Map<string, OmnidUpdateFailure>()

function key(host: OmnidUpdateFailureHost): string {
  return `${host.kind}:${host.id}`
}

export function recordOmnidUpdateFailedThisLaunch(
  host: OmnidUpdateFailureHost,
  failure: OmnidUpdateFailure
): void {
  failedThisLaunch.set(key(host), failure)
}

export function omnidUpdateFailureThisLaunch(
  host: OmnidUpdateFailureHost
): OmnidUpdateFailure | null {
  return failedThisLaunch.get(key(host)) ?? null
}

export function omnidUpdateFailedThisLaunch(host: OmnidUpdateFailureHost): boolean {
  return failedThisLaunch.has(key(host))
}

export function clearOmnidUpdateFailedThisLaunch(host: OmnidUpdateFailureHost): void {
  failedThisLaunch.delete(key(host))
}
