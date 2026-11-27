import type { ManagedOmnidPreloadApi } from '../../../../../preload/api/runtime/managed-omnid-api'
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'

/** Web fallback stubs cannot manage SSH hosts. */
export function getManagedOmnidApi(): ManagedOmnidPreloadApi | undefined {
  return isWebClientLocation() ? undefined : window.api.runtimeEnvironments.managedOmnid
}
