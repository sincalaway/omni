import { describe, expect, it } from 'vitest'
import type { OmniProfileCloudSummary } from '../../../../shared/omni-profiles/omni-profiles'
import { appRailAccount } from './AppRailAccountMenu'

const CLOUD: OmniProfileCloudSummary = {
  cloudProfileId: 'c1',
  userId: 'u1',
  email: 'alex@example.com',
  displayName: 'Alex Chen',
  linkedAt: 1
}

describe('appRailAccount', () => {
  it('prefers the display name, then the email, then the fallback', () => {
    expect(appRailAccount(CLOUD, 'Omni account')).toEqual({
      name: 'Alex Chen',
      email: 'alex@example.com',
      initial: 'A'
    })
    expect(appRailAccount({ ...CLOUD, displayName: '  ' }, 'Omni account').name).toBe(
      'alex@example.com'
    )
    expect(appRailAccount(undefined, 'Omni account')).toEqual({
      name: 'Omni account',
      email: undefined,
      initial: 'O'
    })
  })
})
