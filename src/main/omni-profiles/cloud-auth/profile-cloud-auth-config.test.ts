import { afterEach, describe, expect, it } from 'vitest'
import { installFakeAppEnvironment } from '../../../../config/scripts/test-runtime/environment/vitest-host-ports-setup'
import { hasAppEnvironment } from '../../../shared/app-lifecycle/app-environment'
import {
  allowsPlaintextOmniCloudSession,
  getOmniCloudAuthConfig,
  getOmniPushGatewayUrl,
  isOmniCloudDevAuthEnabled
} from './profile-cloud-auth-config'

const DEV_OVERRIDES = {
  OMNI_CLOUD_API_URL: 'http://127.0.0.1:8787',
  OMNI_CLOUD_CLIENT_ID: 'local-client',
  OMNI_CLOUD_DEV_AUTH: '1',
  OMNI_CLOUD_ALLOW_PLAINTEXT_SESSION: '1'
}

describe('Omni cloud auth config read from the installed app environment', () => {
  afterEach(() => installFakeAppEnvironment())

  it('refuses dev auth, plaintext sessions and HTTP endpoints in a packaged host', () => {
    installFakeAppEnvironment({ isPackaged: () => true })

    expect(isOmniCloudDevAuthEnabled(DEV_OVERRIDES)).toBe(false)
    expect(allowsPlaintextOmniCloudSession(DEV_OVERRIDES)).toBe(false)
    expect(getOmniCloudAuthConfig(DEV_OVERRIDES)).toEqual({
      configured: false,
      setupMessage: 'Omni Cloud sign-in is not configured for this build.'
    })
    expect(getOmniPushGatewayUrl({ OMNI_PUSH_GATEWAY_URL: 'http://127.0.0.1:9000' })).toBe(
      'https://push.onomni.dev'
    )
    expect(getOmniCloudAuthConfig({})).toMatchObject({
      configured: true,
      config: { apiBaseUrl: 'https://login.onomni.dev', clientId: 'omni-desktop' }
    })
  })

  it('allows the dev overrides in an unpackaged host', () => {
    installFakeAppEnvironment({ isPackaged: () => false })

    expect(isOmniCloudDevAuthEnabled(DEV_OVERRIDES)).toBe(true)
    expect(allowsPlaintextOmniCloudSession(DEV_OVERRIDES)).toBe(true)
    expect(getOmniCloudAuthConfig(DEV_OVERRIDES)).toMatchObject({
      configured: true,
      config: { apiBaseUrl: 'http://127.0.0.1:8787', clientId: 'local-client' }
    })
    expect(getOmniCloudAuthConfig({})).toMatchObject({ configured: false })
  })

  it('reads as unpackaged when no app environment is installed, as a bare Node import did', () => {
    // Test setup installs a fake environment, and there is no uninstall API.
    Reflect.deleteProperty(globalThis, Symbol.for('omni.host.appEnvironment'))
    expect(hasAppEnvironment()).toBe(false)

    expect(isOmniCloudDevAuthEnabled(DEV_OVERRIDES)).toBe(true)
    expect(getOmniCloudAuthConfig({})).toMatchObject({ configured: false })
  })
})
