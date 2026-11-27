import { resolveEnvironment } from '../../../shared/remote-runtime/host-store/runtime-environment-store'
import type { OmnidManagedServing } from './omnid-managed-serving'
import { verifyManagedTunnelServing } from './omnid-managed-tunnel'

/** Return unverifiable on failures rather than throwing. */
export function verifyOmnidManagedServing(
  userDataPath: string,
  selector: string
): Promise<OmnidManagedServing> {
  return Promise.resolve()
    .then(async () => verifyManagedTunnelServing(await resolveEnvironment(userDataPath, selector)))
    .catch((error: unknown) => ({ state: 'unverifiable', detail: String(error) }))
}
